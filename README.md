# SRT Camera System (`srt-camera-system`)

Self-hosted, browser-based multi-camera SRT streaming management platform for **OBS Studio** production workflows — supporting **Local LAN**, **Tailscale**, and **Public Internet** as first-class Version 1.0 features.

> **Register cameras once → Select an event → Select a network mode → Assign cameras → Generate SRT connections → Connect camera laptops → Produce through OBS.**

## Architecture

- **Backend (`apps/server`)**: Node.js, TypeScript, Fastify, Socket.IO, OBS WebSocket v5 (`obs-websocket-js`), isolated Tailscale CLI integration, native OS network discovery, UDP port probing, AES-256-GCM credential encryption, and online SQLite backups.
- **Dashboard (`apps/dashboard`)**: React, Vite, Tailwind CSS, shadcn/ui-styled components, real-time Socket.IO monitoring.
- **Public Documentation (`apps/docs`)**: Public MDX documentation website served at `/docs` (no login required).
- **Packages (`packages/*`)**:
  - `@srt/shared` — Shared types, enums, constants, and secret redaction utilities
  - `@srt/config` — `dotenv` + Zod environment validation
  - `@srt/validation` — Shared Zod schemas for all API endpoints
  - `@srt/database` — Drizzle ORM schema (14 SQLite tables), WAL mode, foreign keys, migrations, and built-in sports profile seeds

## Quick Start (npm)

```bash
# 1. Install dependencies
npm install

# 2. Generate .env with strong random secrets (or copy .env.example manually)
npm run setup

# 3. Build packages, server, dashboard, and docs
npm run build

# 4. Initialize database schema & built-in sports profiles
npm run db:migrate
npm run db:seed

# 5. Start in production (single server serving dashboard, /docs, and /api)
npm start
```

Or run all dev servers in parallel:

```bash
npm run dev
```

- Dashboard (dev): `http://127.0.0.1:5173`
- Docs (dev): `http://127.0.0.1:4321/docs/`
- API / Production server: `http://127.0.0.1:3000` (serves built dashboard & `/docs`)

## Network Modes

1. **Local LAN** — Works completely offline without internet or Tailscale.
2. **Tailscale** — First-class v1.0 remote streaming across different physical networks via tailnet (`100.x.x.x` or MagicDNS). No tailnet admin API key required. SRT encryption stays enabled independently.
3. **Public Internet** — Direct SRT over a public IP or DDNS hostname with router UDP port forwarding, CGNAT warnings, and explicit separation between local port checks and externally verified reachability.

## Verification

```bash
npm run typecheck
npm test
npm run build
```

## Security Notes

- Keep `HOST=127.0.0.1` unless remote dashboard access over LAN/Tailscale is explicitly needed.
- Never expose OBS WebSocket (`4455`) to the public internet or tailnet.
- Back up `CREDENTIAL_ENCRYPTION_KEY` separately from SQLite backups.
- OBS Studio may persist full SRT URLs (including passphrases) inside its profile files — protect the production PC user account and OBS configuration directory.

## License

MIT — see [LICENSE](LICENSE).
