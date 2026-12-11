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
│       ├── setup-xampp-1111.bat        # One-click Admin script: configures Apache port 1111 + firewall + backend
│       ├── httpd-vhosts-echoes.conf    # XAMPP Apache VirtualHost + WebSocket reverse-proxy config (Port 1111)
│       ├── start-background.bat        # Launch Node backend silently in background (no pm2 needed)
│       ├── stop-background.bat         # Stop background Node backend on port 3000
│       └── install-autostart-admin.bat # Register Windows boot auto-start task (Run as Admin)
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

## Offline Copy-Paste Deployment on `192.168.0.20` with XAMPP (`C:\xampp\htdocs\GAME`, Port `1111`)

Because `192.168.0.20` has no internet access, update on your local PC first and copy the prepared folder (including `node_modules`) to the server. Hosting on Apache port `1111` leaves all existing port `80` sites in `C:\xampp\htdocs` completely untouched.

### 1. Prepare Updated Folder on Your Local PC
In `D:\Users\USER\Workspaces\htdocs\GAME`:
```cmd
cd /d D:\Users\USER\Workspaces\htdocs\GAME
git pull
npm install
npm test
```

### 2. Copy Folder to `192.168.0.20` (`C:\xampp\htdocs\GAME`)
1. On `192.168.0.20`, make sure **Node.js v22.5+ or v24** is installed (if not, copy the Windows `.msi` installer from your local PC and install it offline).
2. If replacing an existing copy on `192.168.0.20`, run `C:\xampp\htdocs\GAME\deploy\xampp\stop-background.bat` first.
3. Copy your local `GAME` folder (including `node_modules`) into `C:\xampp\htdocs\GAME` on `192.168.0.20`.
4. To reset all test accounts and start with a fresh office database, delete `C:\xampp\htdocs\GAME\data` (or delete the 4 files inside it) before starting the server.

### 3. One-Click Automatic XAMPP + Firewall + Backend Setup (`setup-xampp-1111.bat`)
On `192.168.0.20`, right-click **`C:\xampp\htdocs\GAME\deploy\xampp\setup-xampp-1111.bat`** and select **Run as administrator**. It automatically:
1. Backs up `httpd.conf` and `httpd-vhosts.conf`.
2. Uncomments `mod_proxy`, `mod_proxy_http`, `mod_proxy_wstunnel`, `mod_rewrite`, `Include conf/extra/httpd-vhosts.conf`, and adds `Listen 1111` while preserving `Listen 80`.
3. Adds `<VirtualHost *:1111>` routing both `http://192.168.0.20:1111/GAME/` and `http://192.168.0.20:1111/` (with WebSockets) to `127.0.0.1:3000`.
4. Validates Apache syntax via `httpd.exe -t` (with automatic rollback on error).
5. Opens TCP port `1111` on Windows Firewall and launches `node --no-warnings server.js` silently in the background.

Afterwards, click **Stop** then **Start** next to **Apache** in the XAMPP Control Panel (if Apache is not running as a service).

- Optional boot auto-start: right-click `deploy\xampp\install-autostart-admin.bat` -> **Run as administrator**.
- Stop backend anytime: run `deploy\xampp\stop-background.bat`.
- Intranet URLs for coworkers: **`http://192.168.0.20:1111/GAME/`** or **`http://192.168.0.20:1111/`**.

### 7. Optional Environment Variables
- `PORT` — Override listening port (default `3000`).
- `HOST` — Override bind interface (default `127.0.0.1`; pass `--lan` or `HOST=0.0.0.0` only if bypassing Apache).
- `DB_PATH` — Custom SQLite database file path (default `./data/game.db`).
- `SESSION_SECRET` — Override auto-generated HMAC token secret (default persisted in `data/.server_secret`).
