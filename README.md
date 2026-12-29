<p align="center">
  <img src="./public/screenshots/control-room.png" alt="ZIMZ Control Room — every agent is a robot at its own desk, above a spaceship hangar" width="100%" />
</p>

<h1 align="center">Z I M Z</h1>

<p align="center">
  <strong>Multi-Agent Dashboard for <a href="https://github.com/openclaw/openclaw">OpenClaw</a></strong><br/>
  <em>Alternative UI with focus on clarity, real-time monitoring, and full Gateway RPC integration.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16-black?logo=next.js" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind-v4-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind v4" />
  <img src="https://img.shields.io/badge/OpenClaw-Gateway%20RPC-00e5a0" alt="OpenClaw Gateway RPC" />
</p>

---

## What is ZIMZ?

ZIMZ is a self-hosted dashboard for managing and monitoring [OpenClaw](https://github.com/openclaw/openclaw) agents. It connects directly to the OpenClaw Gateway via WebSocket RPC — no CLI wrapping, no polling, just a persistent real-time connection.

Built for operators who run OpenClaw on a VPS or homelab and want a clean overview of their agents without SSHing into a terminal.

## Screenshots

<p align="center">
  <img src="./public/screenshots/control-room-focus.png" alt="A selected robot turns to you with its conversation" width="48%" style="vertical-align: top;" />
  &nbsp;
  <img src="./public/screenshots/tasks.png" alt="Tasks — the next 24 hours and every scheduled job" width="48%" style="vertical-align: top;" />
</p>

<p align="center">
  <img src="./public/screenshots/mobile.png" alt="The Control Room on a phone" width="30%" />
</p>

<p align="center">
  <sub>Left: talking to an agent &nbsp;·&nbsp; Right: scheduled tasks &nbsp;·&nbsp; Bottom: on a phone</sub>
</p>

## Features

**Control Room** — One full-screen 3D room where every agent is a robot at its own desk, with a view over a spaceship hangar. The status shows in its lights and movement. Click a robot and it turns to you with the conversation so far, ready for a prompt. Replies appear as formatted text. Click it again and it goes back to work. When one agent asks another, both turn to each other and talk. When an agent needs your OK for a command, it raises an arm and pulses amber until you allow or deny it.

**A room that tells you things** — Light runs along the floor from every busy desk to the ZIMZ inlay. A heartbeat in the floor ring means the Gateway is connected. When it is gone, the ring breaks into red dashes, the name turns red and the energy field in the hangar goes down.

**Tasks** — The dial in the floor shows the next 24 hours, with a light for every run and the time until the next one. Tap it to see all scheduled jobs in plain words, run them now, pause, edit or delete them. New ones are set up as interval, daily, weekly, monthly or with a cron expression. An edit only sends what you changed, so jobs ZIMZ cannot fully show, commands for example, stay intact.

**Agent Settings** — The brain symbol in an agent's panel opens its SOUL.md and MEMORY.md for editing, and lets you delete the agent. Files are read and written through the Gateway (`agents.files.get` / `agents.files.set`).

**Live Status** — A persistent WebSocket connection to the Gateway streams events (`agent`, `heartbeat`, `chat`, `presence`) via Server-Sent Events to the browser, no refresh needed.

**Light on the device** — Robots are single skinned meshes, the hangar is one picture with animated lights in one draw call. In a test with nine agents an older iPhone kept 58 to 60 fps. With "reduce motion" switched on, the room holds still.

**PWA / Mobile Ready** — Installable as Progressive Web App on iOS and Android. Standalone display mode, custom app icon, responsive layout optimized for all screen sizes.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router, SSR) |
| Frontend | React 19, TypeScript 5 |
| Styling | Tailwind CSS v4 (dark mode, terminal aesthetic) |
| 3D | three.js, React Three Fiber |
| Animation | Framer Motion |
| Icons | Lucide React |
| Gateway | WebSocket RPC via `ws` (server-side) |
| Live Events | SSE (Server-Sent Events → browser) |

## Quickstart

```bash
git clone https://github.com/burnshall-ui/ZimZ
cd ZimZ
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The dashboard connects to `ws://127.0.0.1:18789` by default.

## Environment

Create `.env.local` (local dev) or `.env` (VPS):

```bash
OPENCLAW_GATEWAY_URL=ws://127.0.0.1:18789

# If your Gateway requires auth:
OPENCLAW_GATEWAY_TOKEN=
OPENCLAW_GATEWAY_PASSWORD=

# Required — ZIMZ answers 503 until both are set
ZIMZ_AUTH_PASSWORD=your-password-here
ZIMZ_SESSION_SECRET=   # openssl rand -base64 48
```

## Security

ZIMZ talks to the Gateway with `operator.admin` scope, so every API route can
create, modify and delete agents, write `SOUL.md` / `MEMORY.md` and trigger cron
jobs. Two things guard that:

- **Password session.** All routes except `/login` and `/api/auth/login` require
  a signed, `HttpOnly` session cookie. `ZIMZ_AUTH_PASSWORD` and
  `ZIMZ_SESSION_SECRET` are mandatory — an unconfigured instance serves HTTP 503
  rather than running unauthenticated.
- **Origin check.** Mutating requests must carry a same-origin `Origin` header.
  Without it a cross-origin `POST` with `Content-Type: text/plain` would reach
  the route handlers as a CORS simple request, no preflight involved.
- **Login rate limiting.** `/api/auth/login` allows 10 attempts per client
  per 5 minutes, in-memory and per-process. It resets on restart and doesn't
  span multiple instances, so treat it as a brake on casual guessing, not a
  hard limit.

This is a single shared password, not a user system. Treat it as a lock on the
door, not as an audit trail, and keep ZIMZ inside a tailnet or behind an
authenticating reverse proxy anyway.

## Gateway RPC Integration

All communication with OpenClaw runs through the Gateway WebSocket — no CLI exec, no file reads, no shell commands. The server-side RPC client handles the full protocol handshake (`connect.challenge` → `connect` → RPC call → response).

### API Routes → RPC Methods

| Route | Method | Gateway RPC |
|-------|--------|-------------|
| `GET /api/agents` | List agents + workspace files | `agents.list` + `agents.files.get` |
| `POST /api/agents` | Add agent | `agents.create` |
| `GET /api/agents/:id` | Get agent + workspace files | `agents.list` + `agents.files.get` |
| `PATCH /api/agents/:id` | Update agent / save files | `agents.update` + `agents.files.set` |
| `DELETE /api/agents/:id` | Delete agent | `agents.delete` |
| `GET /api/models` | Available models | `models.list` |
| `GET /api/status` | Health + presence | `health` / `system-presence` |
| `GET /api/events` | SSE event stream | persistent WS subscription |
| `GET /api/cron/jobs` | List cron jobs | `cron.list` |
| `POST /api/cron/jobs` | Create cron job | `cron.add` |
| `PATCH /api/cron/jobs/:id` | Update cron job | `cron.update` |
| `DELETE /api/cron/jobs/:id` | Delete cron job | `cron.remove` |
| `POST /api/cron/jobs/:id/run` | Run cron job now | `cron.run` |

The browser never talks to the Gateway directly — all RPC flows through Next.js server-side API routes.

## Deploy on Linux VPS

```bash
npm ci
npm run build
npm run start
```

Recommended setup:

```
  Browser ──HTTPS──▸ Nginx/Caddy ──HTTP──▸ next start (:3000)
                                                │
                                          WebSocket RPC
                                                │
                                     OpenClaw Gateway (:18789)
```

Run `next start` behind `systemd` or `pm2`, reverse-proxy via Nginx or Caddy inside your Tailnet, keep the Gateway on `127.0.0.1:18789`. Step-by-step instructions in [`DEPLOY.md`](./DEPLOY.md).

## Project Structure

```
app/
  layout.tsx              # Root layout (dark theme, Orbitron font, PWA metadata)
  page.tsx                # SSR entry — Gateway RPC for agent list + workspace files
  globals.css             # Tailwind + holographic surfaces
  api/
    agents/route.ts       # agents.list / agents.add + files enrichment
    agents/[id]/route.ts  # GET / PATCH / DELETE + agents.files.get/set
    models/route.ts       # models.list (Gateway RPC)
    status/route.ts       # health + system-presence (Gateway RPC)
    events/route.ts       # SSE stream — persistent Gateway WS events
    cron/jobs/…           # cron.list / cron.add / cron.update / cron.remove / cron.run

public/
  manifest.json           # PWA manifest (standalone, custom icons)
  apple-touch-icon.png    # iOS home screen icon
  icon-512.png            # Android / PWA icon
  favicon.svg             # Browser tab icon

src/
  lib/
    openclawGateway.ts    # WS RPC client + GatewayEventManager singleton
    schedule.ts, tasks.ts # Schedules in plain words, safe edits of cron jobs
    operatorModel.ts      # Merges a robot's parts into one skinned mesh
    hallBackdrop.ts, hangarLights.ts, floorTraces.ts  # Geometry of the room
  hooks/
    useGatewayEvents.ts   # SSE consumer, live agent status
    useTasks.ts           # Scheduled jobs, read back after every change
  components/
    DashboardView.tsx     # Holds the live state, renders the Control Room
    OperatorStation.tsx   # One robot with desk, animations and status light
    control-room/         # 3D room, floor, windows, prompt panel, agent settings
    tasks/                # Task list, 24 hour track, editor
    ConfirmDialog.tsx     # Reusable confirmation dialog
    AddAgentModal.tsx     # Agent registration, currently not offered in the UI
  types/
    agent.ts              # Agent types (OpenClaw-compatible, incl. soulMd/memoryMd)
    cron.ts               # Cron types (schedules, payloads, delivery channels)
  data/
    mockData.ts           # Fallback agents (when Gateway is offline)

tools/
  backdrop/               # The hangar panorama and the script that cuts the window pictures
  blender/
    operator_poses.py     # Adds listening, talking and raising an arm, run it after every new model export
    hall_backdrop.py      # Renders a template for a new view out of the windows
```

## OpenClaw Docs

- [Gateway Protocol](https://docs.openclaw.ai/gateway/protocol) — WebSocket framing, handshake, auth
- [Multi-Agent Routing](https://docs.openclaw.ai/concepts/multi-agent) — Agent isolation, bindings, workspaces
- [Gateway Architecture](https://docs.openclaw.ai/concepts/architecture) — How the Gateway daemon works
- [Configuration Reference](https://docs.openclaw.ai/gateway/configuration-reference) — `openclaw.json` schema

## License

MIT
