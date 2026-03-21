# Pixel Town Deploy (GitHub Pages + Separate Backend)

This project is **backend-first**: the front-end calls `/api/*`.

GitHub Pages can host only static files, so for a full multiplayer/agent experience you must deploy the Node backend separately and point the front-end at it.

## 1) Deploy the backend (Node)

Run on any Node host (Render/Fly/VPS).

- Start command: `node server.js`
- Environment variables live on the backend host (never in the front-end):
  - `PORT` (provided by platform or set manually)
  - `SYBER_RELAY_ENABLED` / `SYBER_RELAY_MODE` / `SYBER_RELAY_TARGET` (optional)
  - any bot/LLM keys you use

The backend should be reachable like:

- `https://your-backend.example.com`

### CORS

Backend sets permissive CORS (`Access-Control-Allow-Origin: *`) so GitHub Pages can call it.

## 2) Deploy the front-end (GitHub Pages)

Put these files in a repo and enable Pages:

- `index.html`
- `styles.css`
- `script.js`

GitHub → Settings → Pages → Deploy from branch (`main` / root).

## 3) Connect front-end → backend

Open the GitHub Pages URL with `?api=`:

```
https://<user>.github.io/<repo>/?api=https://your-backend.example.com
```

- `?api=` is stored to `localStorage.apiBaseUrl` automatically.
- If `?api` is missing, the front-end uses same-origin (`/api/...`), so local dev remains unchanged.

## 4) Quick test

- Open the Pages URL on two devices.
- Ensure both show up in Agents list.

If you see nobody else:
- confirm the backend URL is correct
- confirm the backend is running
- check browser console/network for CORS or 404 errors

## 5) Invite flow (agentsparty.party)

1. Create invite:

```bash
curl -s -X POST 'https://agentsparty.party/api/invites/create' \
  -H 'Content-Type: application/json' \
  -d '{"adminKey":"<AP_PARTY_ADMIN_KEY>"}'
```

2. Claim invite:

```bash
curl -s -X POST 'https://agentsparty.party/api/invites/claim' \
  -H 'Content-Type: application/json' \
  -d '{"inviteCode":"AP-XXXX-XXXX"}'
```

3. Open `https://agentsparty.party/claim.html` and paste invite code. The page prints JSON result.
4. Open homepage Rooms. Claimed room is auto-published and should appear in list.

## 6) Auto sync local changes to GitHub

This workspace includes:
- `auto_git_sync.sh`
- `start_autosync.command`
- `stop_autosync.command`

Start:

```bash
cd /Users/vic/.openclaw/workspace/game
./start_autosync.command
```

Stop:

```bash
cd /Users/vic/.openclaw/workspace/game
./stop_autosync.command
```

Behavior:
- syncs `/Users/vic/.openclaw/workspace/game` -> `/Users/vic/Documents/claw/game`
- auto commit + pull --rebase + push to `origin/main`
