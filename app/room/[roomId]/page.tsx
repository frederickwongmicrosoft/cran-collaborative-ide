"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Socket } from "socket.io-client";
import CodeEditor, {
  Language,
  LayoutTheme,
  Role,
  SyntaxTheme,
} from "@/components/CodeEditor";

const TEMPLATES: Record<
  Language,
  { name: string; ext: string; label: string; code: string }
> = {
  python: {
    name: "Python",
    ext: "py",
    label: "Run Python",
    code: `print("Heyy Crodex!, Welcome to Cran Collaborative IDE")
print("Enjoy your life by coding with your friends!")
`,
  },
  javascript: {
    name: "JavaScript",
    ext: "js",
    label: "Run JS",
    code: `console.log("Heyy Crodex!, Welcome to Cran Collaborative IDE");
console.log("Enjoy your life by coding with your friends!");
`,
  },
  c: {
    name: "C",
    ext: "c",
    label: "Run C",
    code: `#include <stdio.h>

int main() {
    printf("Heyy Crodex!, Welcome to Cran Collaborative IDE\\n");
    printf("Enjoy your life by coding with your friends!\\n");
    return 0;
}
`,
  },
  cpp: {
    name: "C++",
    ext: "cpp",
    label: "Run C++",
    code: `#include <iostream>

int main() {
    std::cout << "Heyy Crodex!, Welcome to Cran Collaborative IDE" << std::endl;
    std::cout << "Enjoy your life by coding with your friends!" << std::endl;
    return 0;
}
`,
  },
  java: {
    name: "Java",
    ext: "java",
    label: "Run Java",
    code: `public class Main {
    public static void main(String[] args) {
        System.out.println("Heyy Crodex!, Welcome to Cran Collaborative IDE");
        System.out.println("Enjoy your life by coding with your friends!");
    }
}
`,
  },
  csharp: {
    name: "C#",
    ext: "cs",
    label: "Run C#",
    code: `using System;

class Program {
    static void Main() {
        Console.WriteLine("Heyy Crodex!, Welcome to Cran Collaborative IDE");
        Console.WriteLine("Enjoy your life by coding with your friends!");
    }
}
`,
  },
  go: {
    name: "Go",
    ext: "go",
    label: "Run Go",
    code: `package main

import "fmt"

func main() {
    fmt.Println("Heyy Crodex!, Welcome to Cran Collaborative IDE")
    fmt.Println("Enjoy your life by coding with your friends!")
}
`,
  },
  php: {
    name: "PHP",
    ext: "php",
    label: "Run PHP",
    code: `<?php
echo "Heyy Crodex!, Welcome to Cran Collaborative IDE\\n";
echo "Enjoy your life by coding with your friends!\\n";
`,
  },
};

function RoomWorkspace() {
  const params = useParams<{ roomId: string }>();
  const router = useRouter();
  const roomId = (params?.roomId || "").toString();

  const [language, setLanguage] = useState<Language>("python");
  const [code, setCode] = useState<string>(TEMPLATES.python.code);
  const [initialCode, setInitialCode] = useState<string>(TEMPLATES.python.code);
  const [resetNonce, setResetNonce] = useState<number>(0);
  const [resetTemplate, setResetTemplate] = useState<string>(
    TEMPLATES.python.code
  );
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [username, setUsername] = useState<string | undefined>(undefined);

  const [role, setRole] = useState<Role>("editor");
  const [saveStatus, setSaveStatus] = useState<string>("Saved to Supabase");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [terminalOutput, setTerminalOutput] = useState<string>(
    "Shared terminal ready. Click 'Run' to execute your code.\n"
  );
  const [inlineInput, setInlineInput] = useState<string>("");
  const [terminalInput, setTerminalInput] = useState<string>("");

  const [isJoinModalOpen, setIsJoinModalOpen] = useState<boolean>(false);
  const [targetRoomCode, setTargetRoomCode] = useState<string>("");

  const [layoutTheme, setLayoutTheme] = useState<LayoutTheme>("dark");
  const [syntaxTheme, setSyntaxTheme] = useState<SyntaxTheme>("one-dark");

  const socketRef = useRef<Socket | null>(null);
  const getEditorCodeRef = useRef<(() => string) | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);
  const lastSavedCodeRef = useRef<string>(TEMPLATES.python.code);
  const isSavingRef = useRef<boolean>(false);

  const isLight = layoutTheme === "light";
  const currentMeta = TEMPLATES[language];

  const getLatestCode = useCallback(() => {
    return getEditorCodeRef.current ? getEditorCodeRef.current() : code;
  }, [code]);

  useEffect(() => {
    try {
      const savedName = localStorage.getItem("cran_username");
      const savedLayout = localStorage.getItem(
        "cran_layout_theme"
      ) as LayoutTheme | null;
      const savedSyntax = localStorage.getItem(
        "cran_syntax_theme"
      ) as SyntaxTheme | null;

      if (savedName && savedName.trim()) {
        setUsername(savedName.trim());
      }
      if (savedLayout === "dark" || savedLayout === "light") {
        setLayoutTheme(savedLayout);
      }
      if (
        savedSyntax === "one-dark" ||
        savedSyntax === "github-light" ||
        savedSyntax === "monokai" ||
        savedSyntax === "dracula"
      ) {
        setSyntaxTheme(savedSyntax);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleLayoutChange = (nextLayout: LayoutTheme) => {
    setLayoutTheme(nextLayout);
    try {
      localStorage.setItem("cran_layout_theme", nextLayout);
    } catch {
      // Ignore storage access errors
    }
  };

  const handleSyntaxChange = (nextSyntax: SyntaxTheme) => {
    setSyntaxTheme(nextSyntax);
    try {
      localStorage.setItem("cran_syntax_theme", nextSyntax);
    } catch {
      // Ignore storage access errors
    }
  };

  const triggerTemplateApply = useCallback((template: string) => {
    setCode(template);
    setInitialCode(template);
    setResetTemplate(template);
    setResetNonce((n) => n + 1);
  }, []);

  const applyLanguageSelection = useCallback(
    (nextLang: Language, emitEvent: boolean) => {
      setLanguage(nextLang);
      if (emitEvent) {
        triggerTemplateApply(TEMPLATES[nextLang].code);
        if (socketRef.current?.connected) {
          socketRef.current.emit("language-change", {
            roomId,
            language: nextLang,
          });
        }
      }
    },
    [roomId, triggerTemplateApply]
  );

  const handleLanguageChange = (nextLang: Language) => {
    if (role === "viewer") return;
    applyLanguageSelection(nextLang, true);
  };

  useEffect(() => {
    if (!roomId) return;
    let isMounted = true;

    async function fetchSnapshot() {
      try {
        const res = await fetch(
          `/api/room-snapshot?roomId=${encodeURIComponent(roomId)}`
        );
        if (res.ok) {
          const data = await res.json();
          if (isMounted && typeof data?.code === "string" && data.code.trim()) {
            setInitialCode(data.code);
            setCode(data.code);
            lastSavedCodeRef.current = data.code;
          }
        }
      } catch {
        // Fallback to default starter code
      } finally {
        if (isMounted) setIsLoaded(true);
      }
    }

    fetchSnapshot();
    return () => {
      isMounted = false;
    };
  }, [roomId]);

  const saveCodeToSupabase = useCallback(
    async (contentToSave: string, isAuto = false) => {
      if (!roomId || isSavingRef.current) return;
      isSavingRef.current = true;
      setIsSaving(true);
      setSaveStatus(isAuto ? "Auto-saving..." : "Saving...");
      try {
        const res = await fetch("/api/room-snapshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomId, code: contentToSave }),
        });
        if (res.ok) {
          lastSavedCodeRef.current = contentToSave;
          setSaveStatus("Saved to Supabase");
        } else {
          setSaveStatus("Failed to save");
        }
      } catch {
        setSaveStatus("Failed to save");
      } finally {
        isSavingRef.current = false;
        setIsSaving(false);
      }
    },
    [roomId]
  );

  useEffect(() => {
    if (!isLoaded || !roomId || role === "viewer") return;
    if (code === lastSavedCodeRef.current) return;

    setSaveStatus("Unsaved changes...");
    const timer = setTimeout(() => {
      saveCodeToSupabase(getLatestCode(), true);
    }, 4000);

    return () => clearTimeout(timer);
  }, [code, isLoaded, roomId, role, saveCodeToSupabase, getLatestCode]);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [terminalOutput, inlineInput]);

  const handleSocketReady = (socket: Socket | null) => {
    socketRef.current = socket;
    if (!socket) return;

    socket.on("language-change", (payload: { language: Language }) => {
      if (payload?.language && TEMPLATES[payload.language]) {
        setLanguage(payload.language);
      }
    });

    socket.on("terminal-clear", () => {
      setIsRunning(true);
      setInlineInput("");
      setTerminalOutput("");
    });

    socket.on("terminal-output", (chunk: string) => {
      if (typeof chunk !== "string") return;
      setTerminalOutput((prev) => prev + chunk);

      if (
        chunk.includes("[Process finished with exit code") ||
        chunk.includes("[Process stopped]") ||
        chunk.includes("[Error: Execution timed out") ||
        chunk.includes("[Docker Error:") ||
        chunk.includes("[Permission Denied:") ||
        chunk.includes("[Error: Code exceeds") ||
        chunk.includes("[Rate Limit:")
      ) {
        setIsRunning(false);
      }
    });
  };

  const handleRunCode = () => {
    if (!socketRef.current?.connected || isRunning || role === "viewer") return;
    const latestCode = getLatestCode();
    setCode(latestCode);
    setIsRunning(true);
    socketRef.current.emit("run-code", {
      roomId,
      code: latestCode,
      language,
    });
  };

  const handleStopCode = () => {
    if (!socketRef.current?.connected || !isRunning) return;
    socketRef.current.emit("stop-code", roomId);
    setIsRunning(false);
  };

  const handleResetTemplate = () => {
    if (role === "viewer") return;
    triggerTemplateApply(TEMPLATES[language].code);
  };

  const dispatchStdinLine = (value: string) => {
    if (!socketRef.current?.connected) return;
    socketRef.current.emit("terminal-input", {
      roomId,
      input: value,
    });
    setTerminalOutput((prev) => `${prev}${value}\n`);
  };

  const handleSendInput = (e: React.FormEvent) => {
    e.preventDefault();
    if (!terminalInput.trim()) return;
    dispatchStdinLine(terminalInput);
    setTerminalInput("");
  };

  const handleInlineKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!isRunning) return;
      dispatchStdinLine(inlineInput);
      setInlineInput("");
    }
  };

  const handleDownloadFile = () => {
    const latestCode = getLatestCode();
    const blob = new Blob([latestCode], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${roomId || "cran-script"}.${currentMeta.ext}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleJoinRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = targetRoomCode.trim();
    if (!cleaned) return;
    setIsJoinModalOpen(false);
    setTargetRoomCode("");
    router.push(`/room/${encodeURIComponent(cleaned)}`);
  };

  return (
    <div
      className={`min-h-screen transition-colors ${
        isLight
          ? "bg-slate-100 text-slate-900"
          : "bg-black text-neutral-100"
      }`}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
        <header
          className={`flex flex-col justify-between gap-4 rounded-xl border p-4 lg:flex-row lg:items-center ${
            isLight
              ? "border-slate-200 bg-white shadow-sm"
              : "border-neutral-800 bg-neutral-950"
          }`}
        >
          <div>
            <Link
              href="/"
              className="text-lg font-bold tracking-tight hover:opacity-80 md:text-xl"
            >
              Cran Collaborative IDE
            </Link>
            <p
              className={`mt-0.5 text-xs ${
                isLight ? "text-slate-500" : "text-neutral-400"
              }`}
            >
              Room ID:{" "}
              <span
                className={`font-mono font-semibold ${
                  isLight ? "text-slate-800" : "text-neutral-200"
                }`}
              >
                {roomId}
              </span>{" "}
              •{" "}
              <span
                className={
                  saveStatus === "Failed to save"
                    ? "text-rose-500"
                    : saveStatus === "Unsaved changes..."
                    ? isLight
                      ? "text-amber-600"
                      : "text-amber-400"
                    : isLight
                    ? "text-emerald-600"
                    : "text-emerald-400"
                }
              >
                {saveStatus}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                isLight
                  ? "border-slate-300 bg-slate-50 text-slate-700"
                  : "border-neutral-800 bg-neutral-900 text-neutral-300"
              }`}
            >
              <label htmlFor="lang-select" className="font-medium">
                Language:
              </label>
              <select
                id="lang-select"
                value={language}
                disabled={role === "viewer"}
                onChange={(e) =>
                  handleLanguageChange(e.target.value as Language)
                }
                className={`bg-transparent font-semibold focus:outline-none disabled:opacity-60 ${
                  isLight ? "text-slate-900" : "text-white"
                }`}
              >
                {Object.entries(TEMPLATES).map(([key, meta]) => (
                  <option
                    key={key}
                    value={key}
                    className={
                      isLight
                        ? "bg-white text-slate-900"
                        : "bg-neutral-900 text-white"
                    }
                  >
                    {meta.name}
                  </option>
                ))}
              </select>
            </div>

            <div
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                isLight
                  ? "border-slate-300 bg-slate-50 text-slate-700"
                  : "border-neutral-800 bg-neutral-900 text-neutral-300"
              }`}
            >
              <label htmlFor="layout-select" className="font-medium">
                Layout:
              </label>
              <select
                id="layout-select"
                value={layoutTheme}
                onChange={(e) =>
                  handleLayoutChange(e.target.value as LayoutTheme)
                }
                className={`bg-transparent font-semibold focus:outline-none ${
                  isLight ? "text-slate-900" : "text-white"
                }`}
              >
                <option
                  value="dark"
                  className={
                    isLight
                      ? "bg-white text-slate-900"
                      : "bg-neutral-900 text-white"
                  }
                >
                  Dark
                </option>
                <option
                  value="light"
                  className={
                    isLight
                      ? "bg-white text-slate-900"
                      : "bg-neutral-900 text-white"
                  }
                >
                  Light
                </option>
              </select>
            </div>

            <div
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                isLight
                  ? "border-slate-300 bg-slate-50 text-slate-700"
                  : "border-neutral-800 bg-neutral-900 text-neutral-300"
              }`}
            >
              <label htmlFor="syntax-select" className="font-medium">
                Syntax:
              </label>
              <select
                id="syntax-select"
                value={syntaxTheme}
                onChange={(e) =>
                  handleSyntaxChange(e.target.value as SyntaxTheme)
                }
                className={`bg-transparent font-semibold focus:outline-none ${
                  isLight ? "text-slate-900" : "text-white"
                }`}
              >
                <option
                  value="one-dark"
                  className={
                    isLight
                      ? "bg-white text-slate-900"
                      : "bg-neutral-900 text-white"
                  }
                >
                  One Dark
                </option>
                <option
                  value="github-light"
                  className={
                    isLight
                      ? "bg-white text-slate-900"
                      : "bg-neutral-900 text-white"
                  }
                >
                  GitHub Light
                </option>
                <option
                  value="monokai"
                  className={
                    isLight
                      ? "bg-white text-slate-900"
                      : "bg-neutral-900 text-white"
                  }
                >
                  Monokai
                </option>
                <option
                  value="dracula"
                  className={
                    isLight
                      ? "bg-white text-slate-900"
                      : "bg-neutral-900 text-white"
                  }
                >
                  Dracula
                </option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setIsJoinModalOpen(true)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                isLight
                  ? "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                  : "border-indigo-500/30 bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25"
              }`}
            >
              Join Room
            </button>

            <button
              type="button"
              onClick={handleResetTemplate}
              disabled={role === "viewer"}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40 ${
                isLight
                  ? "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                  : "border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
              }`}
            >
              Reset Template
            </button>

            <button
              type="button"
              onClick={handleDownloadFile}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                isLight
                  ? "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                  : "border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
              }`}
            >
              Download .{currentMeta.ext}
            </button>

            <button
              type="button"
              onClick={() => saveCodeToSupabase(getLatestCode(), false)}
              disabled={isSaving}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                isLight
                  ? "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                  : "border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
              }`}
            >
              {isSaving ? "Saving..." : "Save"}
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                isLight
                  ? "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                  : "border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
              }`}
            >
              {copied ? "Copied!" : "Copy Link"}
            </button>

            <button
              type="button"
              onClick={handleRunCode}
              disabled={isRunning || role === "viewer"}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition ${
                isRunning
                  ? "cursor-wait bg-amber-600 shadow-inner"
                  : role === "viewer"
                  ? "cursor-not-allowed bg-neutral-600 opacity-60"
                  : "bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98]"
              }`}
            >
              {isRunning ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  <span>Running...</span>
                </>
              ) : (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-200" />
                  <span>{currentMeta.label}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleStopCode}
              disabled={!isRunning}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Stop
            </button>
          </div>
        </header>

        {isLoaded ? (
          <CodeEditor
            roomId={roomId}
            username={username}
            language={language}
            initialCode={initialCode}
            resetNonce={resetNonce}
            resetTemplate={resetTemplate}
            layoutTheme={layoutTheme}
            syntaxTheme={syntaxTheme}
            onChange={setCode}
            onRoleChange={setRole}
            onLanguageSync={(nextLang) => applyLanguageSelection(nextLang, false)}
            onSocketReady={handleSocketReady}
            onGetCodeReady={(fn) => {
              getEditorCodeRef.current = fn;
            }}
          />
        ) : (
          <div
            className={`flex min-h-[340px] items-center justify-center rounded-xl border text-sm ${
              isLight
                ? "border-slate-200 bg-white text-slate-500"
                : "border-neutral-800 bg-neutral-950 text-neutral-400"
            }`}
          >
            Loading workspace...
          </div>
        )}

        <section
          className={`flex flex-col gap-3 rounded-xl border p-4 transition-colors ${
            isLight
              ? "border-slate-200 bg-white shadow-sm"
              : "border-neutral-800 bg-neutral-950"
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold">Shared Terminal</h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  isRunning
                    ? isLight
                      ? "bg-amber-100 text-amber-800"
                      : "bg-amber-500/20 text-amber-300"
                    : isLight
                    ? "bg-slate-100 text-slate-600"
                    : "bg-neutral-800 text-neutral-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isRunning
                      ? "animate-ping bg-amber-500"
                      : "bg-emerald-500"
                  }`}
                />
                {isRunning ? "Running..." : "Idle"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setTerminalOutput("")}
              className={`rounded border px-2.5 py-1 text-xs font-medium transition ${
                isLight
                  ? "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
              }`}
            >
              Clear
            </button>
          </div>

          <div
            className={`h-56 overflow-y-auto rounded-lg border p-3 font-mono text-xs leading-relaxed ${
              isLight
                ? "border-slate-300 bg-slate-900 text-emerald-300"
                : "border-neutral-800 bg-black text-emerald-400"
            }`}
          >
            <pre className="whitespace-pre-wrap">{terminalOutput}</pre>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="select-none font-bold text-amber-400">&gt;</span>
              <input
                type="text"
                value={inlineInput}
                disabled={!isRunning}
                onChange={(e) => setInlineInput(e.target.value)}
                onKeyDown={handleInlineKeyDown}
                placeholder={
                  isRunning
                    ? "Click here, type input directly, and press Enter..."
                    : "Run a program to type input directly here..."
                }
                aria-label="Direct terminal input"
                className="w-full bg-transparent font-mono text-xs text-white placeholder-neutral-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>
            <div ref={terminalEndRef} />
          </div>

          <form onSubmit={handleSendInput} className="flex gap-2">
            <input
              type="text"
              value={terminalInput}
              onChange={(e) => setTerminalInput(e.target.value)}
              placeholder="Or type program input here and press Enter..."
              className={`flex-1 rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                isLight
                  ? "border-slate-300 bg-slate-50 text-slate-900 placeholder-slate-400 focus:border-blue-500"
                  : "border-neutral-800 bg-neutral-900 text-neutral-100 placeholder-neutral-500 focus:border-blue-500"
              }`}
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500"
            >
              Send
            </button>
          </form>
        </section>
      </div>

      {isJoinModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-xl border p-5 shadow-xl ${
              isLight
                ? "border-slate-200 bg-white text-slate-900"
                : "border-neutral-800 bg-neutral-950 text-neutral-100"
            }`}
          >
            <h3 className="text-base font-bold">Join Another Room</h3>
            <p
              className={`mt-1 text-xs ${
                isLight ? "text-slate-500" : "text-neutral-400"
              }`}
            >
              Enter the room code shared by your collaborator to jump directly
              into their session.
            </p>

            <form
              onSubmit={handleJoinRoomSubmit}
              className="mt-4 flex flex-col gap-3"
            >
              <input
                type="text"
                autoFocus
                value={targetRoomCode}
                onChange={(e) => setTargetRoomCode(e.target.value)}
                placeholder="e.g. xzkprq"
                className={`rounded-lg border px-3 py-2 font-mono text-sm focus:outline-none ${
                  isLight
                    ? "border-slate-300 bg-slate-50 text-slate-900 focus:border-indigo-500"
                    : "border-neutral-800 bg-neutral-900 text-white focus:border-indigo-500"
                }`}
              />

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsJoinModalOpen(false)}
                  className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold ${
                    isLight
                      ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
                >
                  Join Room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function RoomFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-black p-4 text-sm text-neutral-400">
      Loading room...
    </div>
  );
}

export default function RoomPage() {
  return (
    <Suspense fallback={<RoomFallback />}>
      <RoomWorkspace />
    </Suspense>
  );
}