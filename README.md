# Cran Collaborative IDE

A real-time collaborative code editor and multi-language execution sandbox built with Next.js, Socket.IO, Yjs, CodeMirror 6, Supabase, and Docker.

## Features

- **Real-Time Collaboration:** Conflict-free document syncing and live multi-user cursors powered by Yjs CRDTs and CodeMirror.
- **Multi-Language Docker Sandboxes:** Execute **Python 3.12**, **JavaScript (Node.js 20)**, **C (GCC 13)**, **C++ (GCC 13)**, **Java (Temurin 21)**, **C# (.NET 8)**, **Go (1.22)**, and **PHP (8.3 CLI)** inside isolated containers with `--read-only` root filesystems, `--network none`, CPU/memory caps, and automatic temp directory cleanup.
- **Interactive Shared Terminal:** Live stdout/stderr streaming with direct inline `stdin` input and real-time `Idle` / `Running...` execution status.
- **Role-Based Access Control:** Automatic `owner` assignment with live switching between `editor` and `viewer` (read-only) roles.
- **Per-User Customization:** Independent Dark/Light layout themes and CodeMirror syntax themes (`One Dark`, `GitHub Light`, `Monokai`, `Dracula`) persisted in `localStorage`.
- **Cloud Persistence & Export:** Debounced auto-save and manual snapshots to Supabase, plus one-click `.py`, `.js`, `.c`, `.cpp`, `.java`, `.cs`, `.go`, and `.php` downloads.

## Prerequisites

- Node.js 20+
- Docker Desktop / Docker Engine running locally
- A Supabase project with a room snapshot table

## Setup

1. Install dependencies:
   ```bash
   npm install