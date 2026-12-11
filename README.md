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
│       ├── httpd-vhosts-echoes.conf    # XAMPP Apache VirtualHost + WebSocket reverse-proxy config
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

## Offline Copy-Paste Deployment on `192.168.0.20` with XAMPP (`C:\xampp\htdocs\GAME`)

Because `192.168.0.20` has no internet access, update on your local PC first and copy the prepared folder (including `node_modules`) to the server.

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
   *(Tip: delete or omit `data\` when copying if you want a clean office database instead of local test accounts.)*

### 3. Enable Proxy Modules in `C:\xampp\apache\conf\httpd.conf`
Verify `Listen 80` is enabled for all interfaces, and uncomment (remove leading `#`) from all five lines:
```apache
LoadModule proxy_module modules/mod_proxy.so
LoadModule proxy_http_module modules/mod_proxy_http.so
LoadModule proxy_wstunnel_module modules/mod_proxy_wstunnel.so
LoadModule rewrite_module modules/mod_rewrite.so
Include conf/extra/httpd-vhosts.conf
```

### 4. Add VirtualHost to `C:\xampp\apache\conf\extra\httpd-vhosts.conf`
Copy **Option A** (hosts at `http://192.168.0.20/GAME/` while keeping all other `C:\xampp\htdocs` apps working) or **Option B** (dedicated `http://192.168.0.20/`) from [`deploy/xampp/httpd-vhosts-echoes.conf`](deploy/xampp/httpd-vhosts-echoes.conf), then **restart Apache** in the XAMPP Control Panel.

### 5. Start the Node Backend Silently Offline
Run (or double-click) inside `C:\xampp\htdocs\GAME`:
```cmd
cd /d C:\xampp\htdocs\GAME
deploy\xampp\start-background.bat
```
- No `pm2` or internet needed — Node stays running in the background on `127.0.0.1:3000` behind XAMPP port `80` (logs saved to `C:\xampp\htdocs\GAME\data\server.log`).
- To stop it later, run `deploy\xampp\stop-background.bat`.
- To auto-start automatically whenever `192.168.0.20` reboots, right-click `deploy\xampp\install-autostart-admin.bat` and click **Run as administrator**.

### 6. Open Firewall TCP Port `80` on `192.168.0.20` (Admin `cmd.exe`)
When using XAMPP Apache (`http://192.168.0.20/GAME/`), allow **TCP port 80** for your internal network:
```cmd
netsh advfirewall firewall add rule name="Echoes Beneath XAMPP HTTP (TCP 80)" dir=in action=allow protocol=TCP localport=80 profile=private,domain
```

### 7. Optional Environment Variables
- `PORT` — Override listening port (default `3000`).
- `HOST` — Override bind interface (default `127.0.0.1`; pass `--lan` or `HOST=0.0.0.0` only if bypassing Apache).
- `DB_PATH` — Custom SQLite database file path (default `./data/game.db`).
- `SESSION_SECRET` — Override auto-generated HMAC token secret (default persisted in `data/.server_secret`).
