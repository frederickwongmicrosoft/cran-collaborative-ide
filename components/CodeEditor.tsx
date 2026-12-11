"use client";

import React, { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import * as Y from "yjs";
import * as awarenessProtocol from "y-protocols/awareness";
import { EditorView, basicSetup } from "codemirror";
import { EditorState, Compartment } from "@codemirror/state";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { cpp } from "@codemirror/lang-cpp";
import { java } from "@codemirror/lang-java";
import { go } from "@codemirror/lang-go";
import { php } from "@codemirror/lang-php";
import { yCollab } from "y-codemirror.next";
import { oneDark } from "@codemirror/theme-one-dark";
import { githubLight } from "@uiw/codemirror-theme-github";
import { monokai } from "@uiw/codemirror-theme-monokai";
import { dracula } from "@uiw/codemirror-theme-dracula";

export type Role = "owner" | "editor" | "viewer";
export type LayoutTheme = "dark" | "light";
export type SyntaxTheme = "one-dark" | "github-light" | "monokai" | "dracula";
export type Language =
  | "python"
  | "javascript"
  | "c"
  | "cpp"
  | "java"
  | "csharp"
  | "go"
  | "php";

interface Member {
  socketId: string;
  username: string;
  role: Role;
}

interface CodeEditorProps {
  roomId: string;
  username?: string;
  role?: Role;
  language?: Language;
  initialCode?: string;
  resetNonce?: number;
  resetTemplate?: string;
  layoutTheme?: LayoutTheme;
  syntaxTheme?: SyntaxTheme;
  onChange?: (code: string) => void;
  onRoleChange?: (role: Role) => void;
  onLanguageSync?: (language: Language) => void;
  onSocketReady?: (socket: Socket | null) => void;
  onGetCodeReady?: (getCodeFn: (() => string) | null) => void;
}

const CURSOR_COLORS = [
  "#ef4444",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
];

function deduplicateMembers(list: Member[]): Member[] {
  const uniqueMap = new Map<string, Member>();
  for (const item of list) {
    if (item?.socketId) {
      uniqueMap.set(item.socketId, item);
    }
  }
  return Array.from(uniqueMap.values());
}

function getSyntaxExtension(theme: SyntaxTheme) {
  switch (theme) {
    case "github-light":
      return githubLight;
    case "monokai":
      return monokai;
    case "dracula":
      return dracula;
    case "one-dark":
    default:
      return oneDark;
  }
}

function getLanguageExtension(lang: Language) {
  switch (lang) {
    case "javascript":
      return javascript();
    case "c":
    case "cpp":
      return cpp();
    case "java":
    case "csharp":
      return java();
    case "go":
      return go();
    case "php":
      return php();
    case "python":
    default:
      return python();
  }
}

export default function CodeEditor({
  roomId,
  username,
  role = "editor",
  language = "python",
  initialCode = `print("Heyy Crodex!, Welcome to Cran Collaborative IDE")\nprint("Enjoy your life by coding with your friends!")\n`,
  resetNonce = 0,
  resetTemplate = "",
  layoutTheme = "dark",
  syntaxTheme = "one-dark",
  onChange,
  onRoleChange,
  onLanguageSync,
  onSocketReady,
  onGetCodeReady,
}: CodeEditorProps) {
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const ydocRef = useRef<Y.Doc | null>(null);
  const ytextRef = useRef<Y.Text | null>(null);
  const readOnlyCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());
  const languageCompartmentRef = useRef(new Compartment());
  const appliedResetNonceRef = useRef(0);

  const [members, setMembers] = useState<Member[]>([]);
  const [mySocketId, setMySocketId] = useState<string>("");
  const [activeRole, setActiveRole] = useState<Role>(role);
  const [status, setStatus] = useState<
    "connecting" | "connected" | "disconnected"
  >("connecting");

  const isLight = layoutTheme === "light";

  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        getSyntaxExtension(syntaxTheme)
      ),
    });
  }, [syntaxTheme]);

  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: languageCompartmentRef.current.reconfigure(
        getLanguageExtension(language)
      ),
    });
  }, [language]);

  useEffect(() => {
    if (resetNonce <= 0) return;
    const ydoc = ydocRef.current;
    const ytext = ytextRef.current;
    if (!ydoc || !ytext) return;
    if (appliedResetNonceRef.current === resetNonce) return;
    appliedResetNonceRef.current = resetNonce;

    ydoc.transact(() => {
      if (ytext.length > 0) {
        ytext.delete(0, ytext.length);
      }
      ytext.insert(0, resetTemplate);
    }, "local-reset");

    onChange?.(ytext.toString());
  }, [resetNonce, resetTemplate, onChange]);

  useEffect(() => {
    const container = editorContainerRef.current;
    if (!container) return;

    container.innerHTML = "";
    setStatus("connecting");
    setMembers([]);

    const socket: Socket = io();
    socketRef.current = socket;
    onSocketReady?.(socket);

    const resolvedName =
      username?.trim() || `User_${Math.random().toString(36).substring(2, 6)}`;

    const ydoc = new Y.Doc();
    const ytext = ydoc.getText("codemirror");
    ydocRef.current = ydoc;
    ytextRef.current = ytext;

    const undoManager = new Y.UndoManager(ytext);
    const awareness = new awarenessProtocol.Awareness(ydoc);

    onGetCodeReady?.(() => viewRef.current?.state.doc.toString() ?? ytext.toString());

    const color =
      CURSOR_COLORS[Math.floor(Math.random() * CURSOR_COLORS.length)];

    let receivedRemoteUpdate = false;
    let seedTimeoutId: ReturnType<typeof setTimeout> | null = null;

    const setLocalUser = (currentRole: Role) => {
      awareness.setLocalStateField("user", {
        name: `${resolvedName} (${currentRole})`,
        color,
        colorLight: `${color}33`,
      });
    };

    setLocalUser(role);
    onRoleChange?.(role);

    const applyReadOnly = (targetRole: Role) => {
      if (!viewRef.current) return;
      viewRef.current.dispatch({
        effects: readOnlyCompartmentRef.current.reconfigure(
          EditorState.readOnly.of(targetRole === "viewer")
        ),
      });
    };

    const cursorStyle = EditorView.theme({
      "&": {
        fontSize: "14px",
        minHeight: "340px",
      },
      ".cm-scroller": {
        fontFamily:
          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        minHeight: "340px",
      },
      ".cm-ySelectionInfo": {
        fontSize: "11px",
        fontWeight: "600",
        padding: "1px 6px",
        borderRadius: "4px",
        color: "#ffffff",
        opacity: "1",
        zIndex: "20",
      },
      ".cm-yCursor": {
        borderLeftWidth: "2px",
        marginLeft: "-1px",
        zIndex: "15",
      },
    });

    const state = EditorState.create({
      doc: "",
      extensions: [
        basicSetup,
        languageCompartmentRef.current.of(getLanguageExtension(language)),
        cursorStyle,
        themeCompartmentRef.current.of(getSyntaxExtension(syntaxTheme)),
        readOnlyCompartmentRef.current.of(
          EditorState.readOnly.of(role === "viewer")
        ),
        yCollab(ytext, awareness, { undoManager }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChange) {
            onChange(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: container,
    });
    viewRef.current = view;

    const sendAwarenessState = (clientIds: number[]) => {
      if (!socket.connected || clientIds.length === 0) return;
      const encoded = awarenessProtocol.encodeAwarenessUpdate(
        awareness,
        clientIds
      );
      socket.emit("yjs-awareness", {
        roomId,
        update: Array.from(encoded),
      });
    };

    socket.on("connect", () => {
      setStatus("connected");
      setMySocketId(socket.id || "");
      socket.emit("join-room", {
        roomId,
        username: resolvedName,
        role,
      });

      socket.emit("yjs-sync-request", { roomId });

      const fullState = Y.encodeStateAsUpdate(ydoc);
      if (fullState.byteLength > 2) {
        socket.emit("yjs-update", {
          roomId,
          update: Array.from(fullState),
        });
      }

      if (seedTimeoutId) {
        clearTimeout(seedTimeoutId);
      }

      seedTimeoutId = setTimeout(() => {
        if (!receivedRemoteUpdate && ytext.length === 0 && initialCode) {
          ydoc.transact(() => {
            if (!receivedRemoteUpdate && ytext.length === 0) {
              ytext.insert(0, initialCode);
            }
          }, "init");
        }
        onChange?.(ytext.toString());
      }, 1200);

      const allClients = Array.from(awareness.getStates().keys());
      sendAwarenessState(allClients);
    });

    socket.on("yjs-sync-request", () => {
      if (!socket.connected || ytext.length === 0) return;
      const fullState = Y.encodeStateAsUpdate(ydoc);
      socket.emit("yjs-update", {
        roomId,
        update: Array.from(fullState),
      });
      const allClients = Array.from(awareness.getStates().keys());
      sendAwarenessState(allClients);
    });

    socket.on("disconnect", () => {
      setStatus("disconnected");
    });

    socket.on("role-assigned", (info: { username: string; role: Role }) => {
      setActiveRole(info.role);
      setLocalUser(info.role);
      applyReadOnly(info.role);
      onRoleChange?.(info.role);
    });

    socket.on("language-change", (payload: { language: Language }) => {
      if (payload?.language) {
        onLanguageSync?.(payload.language);
      }
    });

    socket.on("room-members", (list: Member[]) => {
      setMembers(deduplicateMembers(Array.isArray(list) ? list : []));
    });

    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === "remote" || !socket.connected) return;
      socket.emit("yjs-update", {
        roomId,
        update: Array.from(update),
      });
    };

    const handleAwarenessUpdate = (
      {
        added,
        updated,
        removed,
      }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      if (origin === "remote" || !socket.connected) return;
      const changedClients = added.concat(updated, removed);
      sendAwarenessState(changedClients);
    };

    ydoc.on("update", handleDocUpdate);
    awareness.on("update", handleAwarenessUpdate);

    socket.on("yjs-update", (updateArray: number[]) => {
      if (!Array.isArray(updateArray)) return;
      receivedRemoteUpdate = true;
      Y.applyUpdate(ydoc, new Uint8Array(updateArray), "remote");
      onChange?.(ytext.toString());
    });

    socket.on("yjs-awareness", (updateArray: number[]) => {
      if (!Array.isArray(updateArray)) return;
      awarenessProtocol.applyAwarenessUpdate(
        awareness,
        new Uint8Array(updateArray),
        "remote"
      );
    });

    return () => {
      if (seedTimeoutId) {
        clearTimeout(seedTimeoutId);
      }
      ydoc.off("update", handleDocUpdate);
      awareness.off("update", handleAwarenessUpdate);
      awareness.destroy();
      onSocketReady?.(null);
      onGetCodeReady?.(null);
      ydocRef.current = null;
      ytextRef.current = null;
      socket.disconnect();
      view.destroy();
      viewRef.current = null;
      socketRef.current = null;
    };
  // Role updates arrive over the existing socket. Recreating the Yjs document
  // on every role assignment can re-seed the starter template and duplicate it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, username]);

  const handleRoleChange = (targetSocketId: string, newRole: Role) => {
    if (activeRole !== "owner" || !socketRef.current?.connected) return;
    socketRef.current.emit("change-role", {
      roomId,
      targetSocketId,
      newRole,
    });
  };

  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border p-4 transition-colors ${
        isLight
          ? "border-slate-200 bg-white text-slate-900 shadow-sm"
          : "border-neutral-800 bg-neutral-950 text-neutral-100"
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 text-xs ${
          isLight ? "text-slate-600" : "text-neutral-400"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span>
            Room:{" "}
            <span
              className={`font-mono font-semibold ${
                isLight ? "text-slate-900" : "text-neutral-200"
              }`}
            >
              {roomId}
            </span>
          </span>
          <span>•</span>
          <span>
            Role:{" "}
            <span
              className={`font-semibold capitalize ${
                isLight ? "text-blue-600" : "text-blue-400"
              }`}
            >
              {activeRole}
            </span>
          </span>
          {activeRole === "viewer" && (
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                isLight
                  ? "bg-amber-100 text-amber-800"
                  : "bg-amber-500/20 text-amber-300"
              }`}
            >
              Read-only
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span>Status:</span>
          <span
            className={`inline-flex items-center gap-1.5 font-medium capitalize ${
              status === "connected"
                ? isLight
                  ? "text-emerald-600"
                  : "text-emerald-400"
                : status === "connecting"
                ? isLight
                  ? "text-amber-600"
                  : "text-amber-400"
                : isLight
                ? "text-rose-600"
                : "text-rose-400"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                status === "connected"
                  ? "bg-emerald-500"
                  : status === "connecting"
                  ? "animate-pulse bg-amber-500"
                  : "bg-rose-500"
              }`}
            />
            {status}
          </span>
        </div>
      </div>

      <div
        ref={editorContainerRef}
        className={`min-h-[340px] overflow-hidden rounded-lg border ${
          isLight
            ? "border-slate-300 bg-slate-50"
            : "border-neutral-800 bg-neutral-900"
        }`}
      />

      <div
        className={`flex flex-col gap-2 text-xs ${
          isLight ? "text-slate-600" : "text-neutral-400"
        }`}
      >
        <div className="font-medium">Active Members ({members.length}):</div>
        {members.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {members.map((m) => {
              const isSelf = m.socketId === mySocketId;
              return (
                <div
                  key={m.socketId}
                  className={`flex items-center gap-2 rounded-md border px-2.5 py-1 ${
                    isLight
                      ? "border-slate-200 bg-slate-100 text-slate-800"
                      : "border-neutral-800 bg-neutral-900 text-neutral-200"
                  }`}
                >
                  <span>
                    {m.username} {isSelf ? "(You)" : ""}
                  </span>
                  {activeRole === "owner" && !isSelf ? (
                    <select
                      aria-label={`Change role for ${m.username}`}
                      value={m.role}
                      onChange={(e) =>
                        handleRoleChange(m.socketId, e.target.value as Role)
                      }
                      className={`rounded border px-1.5 py-0.5 text-xs focus:outline-none ${
                        isLight
                          ? "border-slate-300 bg-white text-blue-600"
                          : "border-neutral-700 bg-neutral-800 text-blue-300"
                      }`}
                    >
                      <option value="editor">editor</option>
                      <option value="viewer">viewer</option>
                    </select>
                  ) : (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                        isLight
                          ? "bg-blue-100 text-blue-700"
                          : "bg-neutral-800 text-blue-400"
                      }`}
                    >
                      {m.role}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div>Waiting for collaborators...</div>
        )}
      </div>
    </div>
  );
}
