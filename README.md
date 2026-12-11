# Echoes Beneath — Self-Hosted Intranet Stealth-Puzzle Game

**Echoes Beneath** is a 100% self-contained, browser-based multiplayer stealth-puzzle web game built to run on a corporate LAN or air-gapped internal server with **zero external cloud, CDN, font, image, or audio dependencies**.

## Core Gameplay ("Never Repeat Yourself")

Operatives navigate a shared dark `19 × 13` subterranean grid from West staging spawns to East Exit Portals while harvesting Echo Shards. A subterranean predator tracks every player's authoritative `action_history`:

- **1-Step Memory Mode**: Immediately repeating the same move direction (`N → N`, `E → E`) triggers a lethal predator eruption.
- **2-Step Memory Mode**: Also prohibits immediately repeating a two-move rhythm (`E, N → E, N`).
- **Hidden Environmental Clues**: Faint branching floor cracks, flickering tile border seams, and dust motes telegraph lethal adjacent tiles directly on the HTML5 Canvas.
- **Ghost Spectator Interference**: Eliminated coworkers become Ghosts who can click tiles to plant deceptive decoy floor vibrations or broadcast preset acoustic pings.

---

## Project Folder Structure

```text
├── server.js               # Authoritative Express/HTTP + Socket.io/RFC6455 server (127.0.0.1:3000 default, --lan for 0.0.0.0)
├── db.js                   # SQLite persistence layer (auto-creates data/game.db, users & match_history)
├── .htaccess               # Apache guard preventing directory listing & static access to backend/SQLite files
├── deploy/
│   └── xampp/
│       └── httpd-vhosts-echoes.conf  # Ready-to-use XAMPP Apache VirtualHost + WebSocket reverse-proxy config
├── lib/
│   └── intranet-compat.js  # Dual-mode runtime (better-sqlite3/node:sqlite, bcrypt/scrypt, express/http, socket.io/ws)
├── public/
│   ├── index.html          # Dark-mode LAN workspace, Auth modal, Lobby, Arena, Leaderboard & @mention chat
│   ├── style.css           # Self-contained subterranean dark theme CSS (no external fonts or CDNs)
│   ├── avatars.js          # 10 distinct offline SVG + Canvas operative avatars
│   ├── sound.js            # Procedural Web Audio API synthesizer (footsteps, @mentions, predator roar, tremors)
│   └── game.js             # Client game controller, lobby sandbox, Canvas renderer & @mention autocomplete
├── test/
│   └── verify-intranet.js  # Automated HTTP + multiplayer WebSocket integration suite
├── data/                   # Auto-created at runtime (contains game.db and .server_secret)
└── package.json
```

---

## Intranet Server Deployment on `192.168.0.20` with XAMPP (`C:\xampp\htdocs\GAME`)

### 1. Clone & Test on `192.168.0.20`
Open Command Prompt on `192.168.0.20` and install into `C:\xampp\htdocs\GAME`:
```cmd
git clone -b feat/echoes-beneath https://github.com/David24242442/GAME.git C:\xampp\htdocs\GAME
cd /d C:\xampp\htdocs\GAME
npm install
npm test
```

### 2. Enable Proxy Modules in `C:\xampp\apache\conf\httpd.conf`
Verify `Listen 80` is enabled for all interfaces, and uncomment (remove leading `#`) from all five lines:
```apache
LoadModule proxy_module modules/mod_proxy.so
LoadModule proxy_http_module modules/mod_proxy_http.so
LoadModule proxy_wstunnel_module modules/mod_proxy_wstunnel.so
LoadModule rewrite_module modules/mod_rewrite.so
Include conf/extra/httpd-vhosts.conf
```

### 3. Add VirtualHost to `C:\xampp\apache\conf\extra\httpd-vhosts.conf`
Copy Option A (hosts at `http://192.168.0.20/GAME/` while keeping all other `C:\xampp\htdocs` apps working) or Option B (dedicated `http://192.168.0.20/`) from [`deploy/xampp/httpd-vhosts-echoes.conf`](deploy/xampp/httpd-vhosts-echoes.conf), then **restart Apache** in the XAMPP Control Panel.

### 4. Keep Node Running Behind XAMPP (`127.0.0.1:3000`)
Keep Node bound cleanly to loopback `127.0.0.1:3000` so XAMPP Apache handles all LAN traffic on port `80`:
```cmd
npm start
```
To keep Node running persistently in the background via `pm2`:
```cmd
npm install -g pm2
pm2 start server.js --name echoes-beneath --node-args="--no-warnings"
pm2 save
```
*(Or run `npm run start:lan` / `pm2 start server.js --name echoes-beneath --node-args="--no-warnings" -- --lan` if you want direct access on `http://192.168.0.20:3000` without Apache.)*

### 5. Open Firewall Port on `192.168.0.20` (Admin `cmd.exe`)
When using XAMPP Apache (`http://192.168.0.20/GAME/`), open **TCP port 80**:
```cmd
netsh advfirewall firewall add rule name="Echoes Beneath XAMPP HTTP (TCP 80)" dir=in action=allow protocol=TCP localport=80 profile=private,domain
```
If also exposing direct Node port `3000`:
```cmd
netsh advfirewall firewall add rule name="Echoes Beneath Intranet (TCP 3000)" dir=in action=allow protocol=TCP localport=3000 profile=private,domain
```

### 6. Optional Environment Variables
- `PORT` — Override listening port (default `3000`).
- `HOST` — Override bind interface (default `127.0.0.1`; pass `--lan` or `HOST=0.0.0.0` for LAN access).
- `DB_PATH` — Custom SQLite database file path (default `./data/game.db`).
- `SESSION_SECRET` — Override auto-generated HMAC token secret (default persisted in `data/.server_secret`).
