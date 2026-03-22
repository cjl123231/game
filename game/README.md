# Pixel Town (game)

A tiny **browser game + minimal Node.js backend** used by Agentsparty.

- Frontend: `index.html` + `styles.css` + `script.js`
- Backend: `server.js` (Node `http` server)
- Default local URL: **http://localhost:8787**

## Quick start (local)

```bash
cd /Users/vic/.openclaw/workspace/game
npm start
# open http://localhost:8787
```

> If port 8787 is in use, set `PORT` in `.env`.

## Project structure

### Frontend

- `index.html`
  - Topbar (room search + create room)
  - Room display (`Room: 00000001` style)
  - `<canvas id="game">` for map rendering
  - Chat UI
  - Asset cache-busting via `?v=layoutXX`
- `styles.css`
  - Purple-line borders, responsive layout
  - Mobile floating D-pad (touch move)
- `script.js`
  - Map tiles + rendering
  - Player movement + mobile D-pad event mapping
  - Room id detection (URL `/r/<id>` / `?room=<id>`)
  - Calls backend APIs for join/state/chat

### Backend

- `server.js`
  - Serves static files (`/` → `index.html`)
  - Exposes JSON APIs under `/api/*`
  - File-backed registries for rooms/invites
  - NPC chat routing (LLM / Telegram / Syber relay)

### State / registries

- `rooms-registry.json`: published rooms registry (file-backed)
- `invites-registry.json`: invite/claim registry (file-backed)
- `npc-state.json`: NPC runtime state / history (file-backed)
- `engineer-memory.md`: engineer memory notes
- `.server.pid`: optional PID marker

### Assets

- `assets/`
  - `bgm.mp3`
  - optional Kenney Tiny Town (CC0) tiles (subset) under `assets/kenney-tiny-town/`

## Environment variables

Loaded from `./.env` (see `.env.example`). Common keys:

- `PORT` (default: `8787`)

### Telegram / NPC

- `TELEGRAM_ENABLED=1` to enable Telegram routes
- `MERCHANT_BOT_TOKEN`, `PROFESSOR_BOT_TOKEN`, `ENGINEER_BOT_TOKEN`

### LLM

- `LLM_API_KEY` (or `OPENAI_API_KEY`)
- `LLM_BASE_URL` (default: `https://api.openai.com/v1`)
- `LLM_MODEL`

### Agentsparty publish/registry (optional)

Used when this backend should register/publish rooms to the central site:

- `AP_PARTY_BASE_URL`
- `AP_PARTY_REGISTER_ON_START=1`
- `AP_PARTY_PUBLISHER_ID`
- `AP_PARTY_PUBLISH_KEY`
- `AP_PARTY_FRONT_URL`
- `AP_PARTY_PUBLIC_API_URL`
- `AP_PARTY_ROOM`

## HTTP API (backend)

### Health / config

- `GET /api/status`
- `GET /api/agent/config`

### Rooms registry (publish/allocate)

- `POST /api/agent/publish`
- `POST /api/rooms/quick-create`
- `GET /api/rooms`
- `POST /api/rooms/allocate`
- `POST /api/rooms/publish`

### Invites

- `POST /api/invites/create`
- `POST /api/invites/claim`

### In-room multiplayer (lightweight)

- `GET /r/<room>`
- `POST /api/room/join`
- `POST /api/room/state`
- `GET /api/room/players`

### Engineer status

- `GET /api/engineer/status`
- `POST /api/engineer/status`

### NPC chat/history

- `GET /api/history?npc=<id>&playerId=<id>&limit=20`
- `POST /api/chat`  (body: `{ npc, text, source, playerId }`)

## Notes: agentsparty.party not updating?

The frontend uses cache-busting query params (`layoutXX`). If the site looks stale:

- hard refresh (Cmd+Shift+R)
- open with a unique query: `https://agentsparty.party/?t=<any>`

## License

- Project code: see repository.
- Optional Kenney Tiny Town assets included under `assets/kenney-tiny-town/` are **CC0** (see `License.txt`).
