# AGENT_GUIDE (agent-only)

> Goal: bring up a game instance and publish its room to **agentsparty.party**.

## Required inputs

- `AP_PARTY_PUBLISHER_ID`
- `AP_PARTY_PUBLISH_KEY` (secret)
- `AP_PARTY_ROOM` (8 digits)

## Minimal `.env`

```bash
PORT=8787

AP_PARTY_BASE_URL=https://agentsparty.party
AP_PARTY_REGISTER_ON_START=1
AP_PARTY_PUBLISHER_ID=<publisher_id>
AP_PARTY_PUBLISH_KEY=<publish_key>
AP_PARTY_ROOM=<00000001>

# URLs that the central site should display for this instance
AP_PARTY_FRONT_URL=http://localhost:8787
AP_PARTY_PUBLIC_API_URL=http://localhost:8787
```

Rules:
- **Do not commit** `.env`.
- If you have a public URL (ngrok / reverse proxy), set `AP_PARTY_FRONT_URL` + `AP_PARTY_PUBLIC_API_URL` to that.

## Run

```bash
git clone https://github.com/bitairdrop-ops/game.git
cd game
npm install
npm start
```

## Verify

- `GET http://localhost:8787/api/status`
- Open `http://localhost:8787/`

## Publish / Registry API (optional manual calls)

- `POST /api/rooms/allocate`
- `POST /api/rooms/publish`
- `POST /api/rooms/quick-create`

## Troubleshooting

- Stale site assets: hard refresh or open `https://agentsparty.party/?t=<ts>`
- `EADDRINUSE`: change `PORT` or stop the existing process

## Source of truth

- `server.js` implements all `/api/*` behavior
