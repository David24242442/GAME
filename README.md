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

## Local Testing on Windows with XAMPP (`httpd` & `httpd-vhosts.conf`)

Workspace directory: `D:\Users\USER\Workspaces\htdocs\GAME`

### 1. Clone or Pull into `D:\Users\USER\Workspaces\htdocs\GAME`
```powershell
git clone https://github.com/David24242442/GAME.git D:\Users\USER\Workspaces\htdocs\GAME
cd D:\Users\USER\Workspaces\htdocs\GAME
```
*(If the folder already exists as a git repo, run `git pull origin main` inside `D:\Users\USER\Workspaces\htdocs\GAME`.)*

### 2. Start the Local-Only Node Backend (`127.0.0.1:3000`)
```powershell
npm start
```
`npm start` binds strictly to `127.0.0.1:3000` (local machine only). Run `npm test` to execute the automated test suite.

### 3. Enable XAMPP Apache Reverse Proxy (`httpd.conf` + `httpd-vhosts.conf`)
Because **Echoes Beneath** uses a live Node.js + WebSocket backend (not PHP), XAMPP Apache (`httpd`) serves as a reverse proxy in front of `127.0.0.1:3000`:

1. Open your XAMPP Apache config (`C:\xampp\apache\conf\httpd.conf`, or `D:\xampp\apache\conf\httpd.conf`) and uncomment these lines:
   ```apache
   LoadModule proxy_module modules/mod_proxy.so
   LoadModule proxy_http_module modules/mod_proxy_http.so
   LoadModule proxy_wstunnel_module modules/mod_proxy_wstunnel.so
   LoadModule rewrite_module modules/mod_rewrite.so
   Include conf/extra/httpd-vhosts.conf
   ```
2. Add the VirtualHost blocks from [`deploy/xampp/httpd-vhosts-echoes.conf`](deploy/xampp/httpd-vhosts-echoes.conf) to `apache\conf\extra\httpd-vhosts.conf` (keeping the default `localhost` `<VirtualHost *:80>` block so your other `htdocs` projects keep working).
3. In **Notepad as Administrator**, open `C:\Windows\System32\drivers\etc\hosts` and add:
   ```text
   127.0.0.1    echoes.local
   ```
4. Restart **Apache** from the **XAMPP Control Panel**, keep `npm start` running, and open:
   - `http://echoes.local` (via XAMPP VirtualHost), or
   - `http://localhost:3000` (direct local Node access).

---

## Intranet Server Hosting (`192.168.0.20` — When Ready to Deploy)

### 1. Prerequisites
- **Node.js v20+** (Node.js v22+ can even run completely offline with zero `node_modules` installed via built-in `node:sqlite`, `node:crypto`, `node:http`, and RFC 6455 WebSockets).

### 2. Launch on LAN (`0.0.0.0:3000`)
When you are ready to expose the game to coworkers on `192.168.0.20`:
```bash
npm install
npm run start:lan
```
`npm run start:lan` runs `server.js --lan`, binding to `0.0.0.0:3000` and logging the server's LAN IPv4 address (`http://192.168.0.20:3000`).

### 3. Keep Running in the Background (`pm2`)
```bash
npm install -g pm2
pm2 start server.js --name echoes-beneath --node-args="--no-warnings" -- --lan
pm2 save
pm2 startup
```
Useful management commands:
```bash
pm2 status
pm2 logs echoes-beneath
pm2 restart echoes-beneath
```

### 4. Opening Port `3000` on Internal Firewalls

#### Linux (Ubuntu / Debian — `ufw`)
```bash
sudo ufw allow 3000/tcp comment "Echoes Beneath Intranet Game"
sudo ufw reload
sudo ufw status
```
To restrict access strictly to your office subnet (example `192.168.0.0/24`):
```bash
sudo ufw allow from 192.168.0.0/24 to any port 3000 proto tcp
```

#### Linux (RHEL / Rocky / Fedora — `firewalld`)
```bash
sudo firewall-cmd --permanent --add-port=3000/tcp
sudo firewall-cmd --reload
sudo firewall-cmd --list-ports
```

#### Windows Server / Windows 10 & 11 (Admin PowerShell)
```powershell
New-NetFirewallRule -DisplayName "Echoes Beneath Intranet (TCP 3000)" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Private,Domain
```
Or via legacy `netsh` in an elevated Command Prompt:
```cmd
netsh advfirewall firewall add rule name="Echoes Beneath Intranet (TCP 3000)" dir=in action=allow protocol=TCP localport=3000 profile=private,domain
```

### 5. Optional Environment Variables
- `PORT` — Override listening port (default `3000`).
- `HOST` — Override bind interface (default `127.0.0.1`; pass `--lan` or `HOST=0.0.0.0` for LAN access).
- `DB_PATH` — Custom SQLite database file path (default `./data/game.db`).
- `SESSION_SECRET` — Override auto-generated HMAC token secret (default persisted in `data/.server_secret`).
