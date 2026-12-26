# Winess Agent (Desktop Multi-Agent Development Harness)

Cross-platform desktop application built with **Electron**, **React**, **TypeScript**, and **Tailwind CSS** (`electron-vite`). It operates as a **Development Harness** and **Local AI CLI Meta-Orchestrator** via local subprocesses (`stdio`).

---

## Core Features (MVP)

### Stage A — Setup Wizard & Visual Discovery
- Automatically checks for `~/.winess/config.json` on startup.
- Runs a background scanner in the main process (`src/main/scanner/index.ts`) inspecting `$PATH` and standard directories (`~/.local/bin`, `~/.nvm/versions/node/*/bin`, `/snap/bin`, `/usr/local/bin`) for known AI CLIs (`claude`, `cursor-agent`/`cursor`, `gemini`, `codex`, `agy`/`antigravity`, `kimika`).
- Performs a silent health check (`--version` with a `3500ms` timeout) on each discovered binary.
- First asks what to call you, suggesting the OS user name (editable; blank shows "Usuário"). The name is saved as `userDisplayName` in `~/.winess/config.json`, shown in the sidebar, and left out of the diagnostic export. Existing installs see this screen once.
- Visual selection interface showing availability status (`Available` / `Not Found`), a default-checked `[x] Select All (Recommended)` master toggle, and automatic initialization of `~/.winess/config.json` and `~/.winess/MEMORY.md`.

### Stage B — Long-Term Memory (`~/.winess/MEMORY.md`)
- Maintains and provides an in-app editor for `~/.winess/MEMORY.md`, structured into:
  1. **Technical Guidelines & Coding Standards**
  2. **Communication Style & Workflow**
  3. **Developer Preferences & Habits**
- Automatically injects `MEMORY.md` as base context into every prompt dispatched to local agents.

### Stage C — Unified Chat & Smart Router
- **Routing Control (`RoutingBar.tsx`)**:
  - Visual toggle switch: `Routing [AUTO / MANUAL]`.
  - Agent selector dropdown and real-time quota/execution status indicator.
- **Subprocess Execution (`IPC Streaming`)**:
  - Isolated IPC bridge via `contextBridge` (`src/preload/index.ts`) and real-time `stdout`/`stderr` streaming via `child_process.spawn`.
- **Smart Failover**:
  - Intercepts quota/rate-limit errors (`rate limit exceeded`, `usage limit reached`, `HTTP 429`, `insufficient_quota`, etc.).
  - When in `AUTO` mode, emits an inline router alert:
    `[Winess Router: Quota limit reached on Agent X. Routing to Agent Y...]`
    and immediately forwards the accumulated session context and user request to the next available agent in the queue.

---

## Getting Started

```bash
# From the project root
cd winess-agent

# Start in development mode (opens Electron window with Hot Reload)
npm run dev

# Run TypeScript type checking
npm run typecheck

# Build production bundles (main, preload, and renderer)
npm run build
```

### Taskbar Icon (Linux)

```bash
npm run install:desktop
```

Generates `~/.local/bin/winess-agent` (loads nvm, if present), the `.desktop` file, and the hicolor icons. On the first launch on Linux (dev mode), this is done automatically if the `.desktop` file doesn't exist.
