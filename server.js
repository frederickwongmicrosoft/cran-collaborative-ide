const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const next = require("next");
const { Server } = require("socket.io");
const Y = require("yjs");

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "localhost";
const port = Number(process.env.PORT || 3000);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

// roomId -> Map(socketId -> { socketId, username, role })
const rooms = new Map();
// roomId -> authoritative Yjs document used to synchronize late joiners.
const roomDocuments = new Map();
// roomId -> ChildProcess
const activeProcesses = new Map();
// roomId -> timestamp of last run
const lastRunTimestamps = new Map();

const SUPPORTED_LANGUAGES = [
  "python",
  "javascript",
  "c",
  "cpp",
  "java",
  "csharp",
  "go",
  "php",
];

const MAX_CODE_BYTES = 20000;
const RUN_COOLDOWN_MS = 1500;
const EXECUTION_TIMEOUT_MS = 25000;

function getRoomMembers(roomId) {
  const roomMap = rooms.get(roomId);
  if (!roomMap) return [];
  return Array.from(roomMap.values());
}

function broadcastRoomMembers(io, roomId) {
  io.to(roomId).emit("room-members", getRoomMembers(roomId));
}

function killRoomProcess(roomId) {
  const existing = activeProcesses.get(roomId);
  if (existing) {
    try {
      existing.kill("SIGKILL");
    } catch {
      // Ignore if process already exited
    }
    activeProcesses.delete(roomId);
  }
}

function getSandboxConfig(language, tempDir, code) {
  switch (language) {
    case "javascript": {
      fs.writeFileSync(path.join(tempDir, "main.js"), code, "utf8");
      return {
        label: "JavaScript (Node.js 20)",
        image: "node:20-slim",
        memory: "192m",
        tmpfsSize: "32m",
        cmd: ["node", "main.js"],
      };
    }
    case "c": {
      fs.writeFileSync(path.join(tempDir, "main.c"), code, "utf8");
      return {
        label: "C (GCC 13)",
        image: "gcc:13",
        memory: "256m",
        tmpfsSize: "64m",
        cmd: ["sh", "-c", "gcc -O2 main.c -o /tmp/a.out && /tmp/a.out"],
      };
    }
    case "cpp": {
      fs.writeFileSync(path.join(tempDir, "main.cpp"), code, "utf8");
      return {
        label: "C++ (GCC 13)",
        image: "gcc:13",
        memory: "256m",
        tmpfsSize: "64m",
        cmd: ["sh", "-c", "g++ -O2 -std=c++17 main.cpp -o /tmp/a.out && /tmp/a.out"],
      };
    }
    case "java": {
      fs.writeFileSync(path.join(tempDir, "Main.java"), code, "utf8");
      return {
        label: "Java (Temurin 21)",
        image: "eclipse-temurin:21-jdk",
        memory: "384m",
        tmpfsSize: "64m",
        cmd: ["sh", "-c", "javac Main.java -d /tmp && java -cp /tmp Main"],
      };
    }
    case "csharp": {
      fs.writeFileSync(path.join(tempDir, "Program.cs"), code, "utf8");
      return {
        label: "C# (.NET 8)",
        image: "mcr.microsoft.com/dotnet/sdk:8.0",
        memory: "512m",
        tmpfsSize: "128m",
        cmd: [
          "sh",
          "-c",
          "dotnet new console -n app --no-restore -o /tmp/app >/dev/null 2>&1 && cp Program.cs /tmp/app/Program.cs && dotnet run --project /tmp/app --no-restore",
        ],
      };
    }
    case "go": {
      fs.writeFileSync(path.join(tempDir, "main.go"), code, "utf8");
      return {
        label: "Go (1.22)",
        image: "golang:1.22-alpine",
        memory: "384m",
        tmpfsSize: "128m",
        cmd: [
          "sh",
          "-c",
          "GOMAXPROCS=2 GOCACHE=/tmp/gocache go build -p 2 -o /tmp/main main.go && /tmp/main",
        ],
      };
    }
    case "php": {
      fs.writeFileSync(path.join(tempDir, "main.php"), code, "utf8");
      return {
        label: "PHP (8.3 CLI)",
        image: "php:8.3-cli",
        memory: "192m",
        tmpfsSize: "32m",
        cmd: ["php", "-f", "main.php"],
      };
    }
    case "python":
    default: {
      fs.writeFileSync(path.join(tempDir, "main.py"), code, "utf8");
      return {
        label: "Python 3.12",
        image: "python:3.12-slim",
        memory: "192m",
        tmpfsSize: "32m",
        cmd: ["python", "-u", "main.py"],
      };
    }
  }
}

app.prepare().then(() => {
  const httpServer = http.createServer((req, res) => {
    handle(req, res);
  });

  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
  });

  io.on("connection", (socket) => {
    console.log(`A user connected: ${socket.id}`);

    let currentRoomId = null;

    socket.on("join-room", (payload) => {
      const roomId =
        typeof payload === "string"
          ? payload.trim()
          : typeof payload?.roomId === "string"
          ? payload.roomId.trim()
          : "";

      if (!roomId) return;

      if (currentRoomId && currentRoomId !== roomId) {
        socket.leave(currentRoomId);
        const prevRoom = rooms.get(currentRoomId);
        if (prevRoom) {
          prevRoom.delete(socket.id);
          if (prevRoom.size === 0) {
            rooms.delete(currentRoomId);
          } else {
            broadcastRoomMembers(io, currentRoomId);
          }
        }
      }

      currentRoomId = roomId;
      socket.join(roomId);

      if (!rooms.has(roomId)) {
        rooms.set(roomId, new Map());
      }
      if (!roomDocuments.has(roomId)) {
        roomDocuments.set(roomId, new Y.Doc());
      }
      const roomMap = rooms.get(roomId);

      const requestedName =
        typeof payload === "object"
          ? (payload?.username || payload?.name || "").toString().trim()
          : "";
      const resolvedUsername =
        requestedName || `User_${socket.id.slice(0, 4).toLowerCase()}`;

      const hasOwner = Array.from(roomMap.values()).some(
        (u) => u.role === "owner"
      );
      // The room creator is the only member who starts with edit access.
      // Everyone else must be explicitly approved by the owner.
      const assignedRole = !hasOwner ? "owner" : "viewer";

      const memberInfo = {
        socketId: socket.id,
        username: resolvedUsername,
        role: assignedRole,
      };
      roomMap.set(socket.id, memberInfo);

      socket.emit("role-assigned", {
        username: resolvedUsername,
        role: assignedRole,
      });
      broadcastRoomMembers(io, roomId);

      const currentDocument = roomDocuments.get(roomId);
      if (currentDocument) {
        const currentState = Y.encodeStateAsUpdate(currentDocument);
        if (currentState.byteLength > 2) {
          socket.emit("yjs-update", Array.from(currentState));
        }
      }

      socket.to(roomId).emit("yjs-sync-request");

      console.log(
        `User ${socket.id} (${resolvedUsername} as ${assignedRole}) joined room: ${roomId}`
      );
    });

    socket.on("change-role", ({ roomId, targetSocketId, newRole }) => {
      if (!roomId || !targetSocketId) return;
      // Ownership is assigned by room creation/handover only. The owner can
      // approve a member as editor or keep them read-only as viewer.
      if (!["editor", "viewer"].includes(newRole)) return;

      const roomMap = rooms.get(roomId);
      if (!roomMap) return;

      const requester = roomMap.get(socket.id);
      if (!requester || requester.role !== "owner") return;

      const target = roomMap.get(targetSocketId);
      if (!target) return;

      target.role = newRole;
      roomMap.set(targetSocketId, target);

      io.to(targetSocketId).emit("role-assigned", {
        username: target.username,
        role: newRole,
      });
      broadcastRoomMembers(io, roomId);
    });

    socket.on("language-change", ({ roomId, language }) => {
      if (!roomId || !SUPPORTED_LANGUAGES.includes(language)) return;
      const roomMap = rooms.get(roomId);
      const sender = roomMap?.get(socket.id);
      if (sender && sender.role === "viewer") return;

      socket.to(roomId).emit("language-change", { language });
    });

    socket.on("yjs-sync-request", ({ roomId } = {}) => {
      const targetRoom = roomId || currentRoomId;
      if (!targetRoom) return;
      socket.to(targetRoom).emit("yjs-sync-request");
    });

    socket.on("yjs-update", ({ roomId, update }) => {
      const targetRoom = roomId || currentRoomId;
      if (!targetRoom || !Array.isArray(update)) return;
      const sender = rooms.get(targetRoom)?.get(socket.id);
      if (!sender || sender.role === "viewer") return;
      if (!roomDocuments.has(targetRoom)) {
        roomDocuments.set(targetRoom, new Y.Doc());
      }
      Y.applyUpdate(
        roomDocuments.get(targetRoom),
        new Uint8Array(update),
        socket.id
      );
      socket.to(targetRoom).emit("yjs-update", update);
    });

    socket.on("yjs-awareness", ({ roomId, update }) => {
      const targetRoom = roomId || currentRoomId;
      if (!targetRoom || !Array.isArray(update)) return;
      socket.to(targetRoom).emit("yjs-awareness", update);
    });

    socket.on("run-code", ({ roomId, code, language = "python" }) => {
      if (!roomId || typeof code !== "string") return;

      const roomMap = rooms.get(roomId);
      const sender = roomMap?.get(socket.id);
      if (sender && sender.role === "viewer") {
        socket.emit(
          "terminal-output",
          "\n[Permission Denied: Viewers cannot run code]\n"
        );
        return;
      }

      if (Buffer.byteLength(code, "utf8") > MAX_CODE_BYTES) {
        socket.emit(
          "terminal-output",
          "\n[Error: Code exceeds 20 KB limit]\n"
        );
        return;
      }

      const now = Date.now();
      const lastRun = lastRunTimestamps.get(roomId) || 0;
      if (now - lastRun < RUN_COOLDOWN_MS) {
        socket.emit(
          "terminal-output",
          "\n[Rate Limit: Please wait a moment before running again]\n"
        );
        return;
      }
      lastRunTimestamps.set(roomId, now);

      killRoomProcess(roomId);

      const safeRoomId = String(roomId).replace(/[^a-zA-Z0-9_-]/g, "");
      const tempDir = fs.mkdtempSync(
        path.join(os.tmpdir(), `cran-sandbox-${safeRoomId || "room"}-`)
      );

      const sandbox = getSandboxConfig(language, tempDir, code);
      const executionMode =
        process.env.EXECUTION_MODE === "direct" ? "direct" : "docker";
      const command =
        executionMode === "direct" && language === "python"
          ? ["python3", "-u", "main.py"]
          : sandbox.cmd;

      io.to(roomId).emit("terminal-clear");
      io.to(roomId).emit(
        "terminal-output",
        executionMode === "direct"
          ? `Running ${sandbox.label} directly...\n`
          : `Running ${sandbox.label} inside Docker sandbox...\n`
      );

      const dockerArgs = [
        "run",
        "--rm",
        "-i",
        "--read-only",
        "--tmpfs",
        `/tmp:rw,exec,nosuid,size=${sandbox.tmpfsSize}`,
        "--network",
        "none",
        "--memory",
        sandbox.memory,
        "--cpus",
        "1",
        "--pids-limit",
        "256",
        "-v",
        `${tempDir}:/sandbox:rw`,
        "-w",
        "/sandbox",
        sandbox.image,
        ...sandbox.cmd,
      ];

      const child =
        executionMode === "direct"
          ? spawn(command[0], command.slice(1), {
              cwd: tempDir,
              stdio: ["pipe", "pipe", "pipe"],
            })
          : spawn("docker", dockerArgs, {
              stdio: ["pipe", "pipe", "pipe"],
            });
      activeProcesses.set(roomId, child);

      let isTimedOut = false;
      let isCleanedUp = false;
      let failedToStart = false;

      const timeoutId = setTimeout(() => {
        if (activeProcesses.get(roomId) === child) {
          isTimedOut = true;
          io.to(roomId).emit(
            "terminal-output",
            `\n[Error: Execution timed out after ${Math.round(
              EXECUTION_TIMEOUT_MS / 1000
            )}s]\n`
          );
          try {
            child.kill("SIGKILL");
          } catch {
            // Ignore if already stopped
          }
        }
      }, EXECUTION_TIMEOUT_MS);

      const cleanup = () => {
        if (isCleanedUp) return;
        isCleanedUp = true;
        clearTimeout(timeoutId);
        if (activeProcesses.get(roomId) === child) {
          activeProcesses.delete(roomId);
        }
        fs.rm(tempDir, { recursive: true, force: true }, () => {});
      };

      child.stdout.on("data", (chunk) => {
        io.to(roomId).emit("terminal-output", chunk.toString());
      });

      child.stderr.on("data", (chunk) => {
        io.to(roomId).emit("terminal-output", chunk.toString());
      });

      child.on("close", (exitCode) => {
        cleanup();
        if (!isTimedOut && !failedToStart) {
          io.to(roomId).emit(
            "terminal-output",
            `\n[Process finished with exit code ${exitCode ?? 0}]\n`
          );
        }
      });

      child.on("error", (err) => {
        cleanup();
        failedToStart = true;
        const errorMessage =
          err.code === "ENOENT" && executionMode === "docker"
            ? "Docker CLI was not found. Use EXECUTION_MODE=direct on the Render image or install Docker locally."
            : err.message;
        io.to(roomId).emit(
          "terminal-output",
          `\n[Execution Error: ${errorMessage}]\n`
        );
      });
    });

    socket.on("stop-code", (roomId) => {
      if (!roomId) return;
      const sender = rooms.get(roomId)?.get(socket.id);
      if (sender?.role === "viewer") return;
      killRoomProcess(roomId);
      io.to(roomId).emit("terminal-output", "\n[Process stopped]\n");
    });

    socket.on("terminal-input", ({ roomId, input }) => {
      if (!roomId || typeof input !== "string") return;
      const sender = rooms.get(roomId)?.get(socket.id);
      if (sender?.role === "viewer") return;
      const child = activeProcesses.get(roomId);
      if (child && child.stdin && !child.stdin.destroyed) {
        child.stdin.write(`${input}\n`);
      }
    });

    socket.on("disconnect", () => {
      console.log(`User disconnected: ${socket.id}`);
      if (!currentRoomId) return;

      const roomMap = rooms.get(currentRoomId);
      if (!roomMap) return;

      const leavingUser = roomMap.get(socket.id);
      roomMap.delete(socket.id);

      if (roomMap.size === 0) {
        rooms.delete(currentRoomId);
        roomDocuments.delete(currentRoomId);
        killRoomProcess(currentRoomId);
      } else {
        if (leavingUser?.role === "owner") {
          const nextUser = roomMap.values().next().value;
          if (nextUser) {
            nextUser.role = "owner";
            roomMap.set(nextUser.socketId, nextUser);
            io.to(nextUser.socketId).emit("role-assigned", {
              username: nextUser.username,
              role: "owner",
            });
          }
        }
        broadcastRoomMembers(io, currentRoomId);
      }
    });
  });

  httpServer.listen(port, () => {
    console.log(`> Ready on http://${hostname}:${port}`);
  });
});
