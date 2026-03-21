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

## 5) One-command sync (Git + agentsparty.party)

After local code changes, run:

```bash
./sync_deploy.sh "feat: your update note"
```

What it does:
- commits and pushes current branch to GitHub
- restarts local `node server.js` on `:8787`
- verifies both local and `https://agentsparty.party` return `200`
