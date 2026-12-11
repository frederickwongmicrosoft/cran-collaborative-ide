"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

function generateRoomCode(length = 6): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export default function HomePage() {
  const router = useRouter();
  const [username, setUsername] = useState<string>("");
  const [roomCode, setRoomCode] = useState<string>("");
  const [isDark, setIsDark] = useState<boolean>(true);

  useEffect(() => {
    try {
      const savedName = localStorage.getItem("cran_username");
      const savedLayout = localStorage.getItem("cran_layout_theme");
      if (savedName) setUsername(savedName);
      if (savedLayout === "light") setIsDark(false);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const persistUsername = (name: string) => {
    try {
      const trimmed = name.trim();
      if (trimmed) {
        localStorage.setItem("cran_username", trimmed);
      } else {
        localStorage.removeItem("cran_username");
      }
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    try {
      localStorage.setItem("cran_layout_theme", next ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  };

  const handleCreateRoom = () => {
    persistUsername(username);
    const newCode = generateRoomCode(6);
    router.push(`/room/${encodeURIComponent(newCode)}`);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCode.trim();
    if (!cleaned) return;
    persistUsername(username);
    router.push(`/room/${encodeURIComponent(cleaned)}`);
  };

  return (
    <main
      className={`flex min-h-screen flex-col items-center justify-center p-4 transition-colors ${
        isDark
          ? "bg-black text-neutral-100"
          : "bg-slate-100 text-slate-900"
      }`}
    >
      <div
        className={`w-full max-w-lg rounded-2xl border p-6 shadow-xl md:p-8 ${
          isDark
            ? "border-neutral-800 bg-neutral-950"
            : "border-slate-200 bg-white"
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                isDark
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-emerald-100 text-emerald-700"
              }`}
            >
              Real-Time Python Sandbox
            </span>
            <h1 className="mt-2 text-2xl font-bold tracking-tight md:text-3xl">
              Cran Collaborative IDE
            </h1>
            <p
              className={`mt-1.5 text-sm ${
                isDark ? "text-neutral-400" : "text-slate-600"
              }`}
            >
              Write, sync, and run Python code together in isolated Docker
              sandboxes with role-based access control.
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleTheme}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              isDark
                ? "border-neutral-800 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
                : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
            }`}
          >
            {isDark ? "Light Mode" : "Dark Mode"}
          </button>
        </div>

        {/* Display Name Input */}
        <div className="mt-6">
          <label
            htmlFor="display-name"
            className={`block text-xs font-semibold ${
              isDark ? "text-neutral-300" : "text-slate-700"
            }`}
          >
            Display Name (Optional)
          </label>
          <input
            id="display-name"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. Crodex"
            className={`mt-1.5 w-full rounded-lg border px-3.5 py-2.5 text-sm focus:outline-none ${
              isDark
                ? "border-neutral-800 bg-neutral-900 text-white placeholder-neutral-500 focus:border-emerald-500"
                : "border-slate-300 bg-slate-50 text-slate-900 placeholder-slate-400 focus:border-emerald-600"
            }`}
          />
        </div>

        {/* Create New Room */}
        <div className="mt-6">
          <button
            type="button"
            onClick={handleCreateRoom}
            className="w-full rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500 active:scale-[0.99]"
          >
            + Create New Room
          </button>
        </div>

        <div className="my-5 flex items-center gap-3">
          <div
            className={`h-px flex-1 ${
              isDark ? "bg-neutral-800" : "bg-slate-200"
            }`}
          />
          <span
            className={`text-xs uppercase ${
              isDark ? "text-neutral-500" : "text-slate-400"
            }`}
          >
            or join existing room
          </span>
          <div
            className={`h-px flex-1 ${
              isDark ? "bg-neutral-800" : "bg-slate-200"
            }`}
          />
        </div>

        {/* Join Existing Room */}
        <form onSubmit={handleJoinRoom} className="flex gap-2">
          <input
            type="text"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value)}
            placeholder="Enter room code (e.g. xzkprq)"
            className={`flex-1 rounded-lg border px-3.5 py-2.5 font-mono text-sm focus:outline-none ${
              isDark
                ? "border-neutral-800 bg-neutral-900 text-white placeholder-neutral-500 focus:border-indigo-500"
                : "border-slate-300 bg-slate-50 text-slate-900 placeholder-slate-400 focus:border-indigo-600"
            }`}
          />
          <button
            type="submit"
            disabled={!roomCode.trim()}
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Join Room
          </button>
        </form>
      </div>
    </main>
  );
}