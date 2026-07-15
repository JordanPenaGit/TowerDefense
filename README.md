# King's March — Online Co-op Hosting

This project is now a **Node.js + WebSocket** game.

## What it is now
- real-time **online co-op** for up to 4 players
- one shared room code
- one shared live match
- server-authoritative waves, enemies, towers, gold, and score

## Files
- `index.html` — browser client
- `server.js` — HTTP + WebSocket game server
- `package.json` — Node project metadata
- `.gitignore` — safe repo ignores
- `render.yaml` — optional Render blueprint

## Important change
This is **not** a static-only site anymore.

That means services like plain **Netlify Drop** are not enough by themselves, because the game now needs a running Node server for realtime multiplayer.

## Run locally
From this folder:

```bash
npm install
npm start
```

Then open:
- `http://localhost:3000`

## Quickest public hosting: Render

### 1. Push this folder to GitHub
From this folder:

```bash
git init
git add .
git commit -m "Initial King's March online coop"
```

Then create a GitHub repo and run:

```bash
git remote add origin <your-repo-url>
git branch -M main
git push -u origin main
```

### 2. Deploy on Render
- Go to `https://render.com`
- Sign in with GitHub
- Create a **New Web Service**
- Pick your repo

Render can use:
- `render.yaml`

Or set manually:
- **Build Command:** `npm install`
- **Start Command:** `npm start`

### 3. Play with your friend
- Open the Render URL
- Click **Create Room**
- Send your friend:
  - the site URL
  - the room code
- They open the same URL and click **Join Room**

## Hosting options
You need a host that supports Node.js processes and WebSockets.

Good options:
- Render
- Railway
- Fly.io
- a VPS
- your own machine with port forwarding / reverse proxy

## Notes
- Max 4 players per room
- Current version keeps room state in memory
- If the server restarts, live rooms reset
- Free hosting may sleep when idle
- Future production improvements:
  - persistent room state
  - reconnect handling
  - room cleanup/storage improvements
  - anti-spam / validation polish
