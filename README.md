# MinePilot

A local dashboard for running Minecraft bots. Create a pilot, point it at any server, watch a live first-person view, and take over with real player controls whenever you want.

![MinePilot dashboard](docs/screenshot.png)

## What it does

- **Multiple bots** with saved connection profiles, skins, and automation settings.
- **Live 3D view** through prismarine-viewer, proxied on the same port (no extra ports to open).
- **Real player controls**: pointer-lock mouse look, WASD, sprint, sneak, jump, mine/hit, use/place, drop, hotbar, respawn.
- **Server login** from the dashboard: `/login` and `/register` buttons, plus saved auto-login.
- **Auto pilot**: auto-login/register, auto-reconnect, auto-respawn, anti-AFK, auto-eat, auto-defend, follow-player.
- **Skins**: default, username lookup, direct PNG URL, or PNG upload, with an accurate 2D preview.
- **Connection routing**: direct, SOCKS5, HTTP proxy, a local interface bind, or a random proxy from your pool.
- **Offline and Microsoft accounts** (Microsoft uses the device-code flow).
- Mobile-friendly layout with on-screen touch controls.

## Requirements

- Windows, macOS, or Linux with Node.js 18+ (Node 20+ recommended).
- Java is only needed if you host a Minecraft server yourself — not for MinePilot.
- An account that is allowed to join the target server (offline-mode name or Microsoft account).

## Start

Windows: double-click **`Start MinePilot.bat`**.

Any platform:

```bash
npm install
npm start
```

Then open <http://127.0.0.1:3000>.

The dashboard binds to `127.0.0.1` by default. To use it from another device on your LAN:

```bat
set HOST=0.0.0.0
set PORT=3000
npm start
```

The dashboard controls real connections. Whenever it is reachable beyond your own machine (LAN, tunnel, or cloud), set `DASHBOARD_PASSWORD` to turn on the built-in login prompt — see [Deploy on Render](#deploy-on-render) and [Environment variables](#environment-variables).

## Deploy on Render

MinePilot needs a long-running Node process and raw TCP/WebSocket connections, so it runs as a Render **Web Service** (not a static host or serverless function). The repo includes a validated `render.yaml` Blueprint.

**Live deployment:** <https://minepilot-fckd.onrender.com>. It is on Render's free plan, so the first request after 15 idle minutes can take up to a minute while the service wakes.

**Blueprint (dashboard)**

1. Push this folder to a GitHub repository.
2. In Render, choose **New → Blueprint** and pick the repository.
3. When prompted, set `DASHBOARD_PASSWORD` (the username defaults to `minepilot`), then deploy.

**CLI** (`render services create`)

| Setting | Value |
| --- | --- |
| Type / runtime | Web Service / Node |
| Build command | `npm ci` |
| Start command | `npm start` |
| Health check path | `/api/health` |
| Environment | `HOST=0.0.0.0`, `DASHBOARD_USER=minepilot`, `DASHBOARD_PASSWORD=<your password>` |

After the deploy is live, open `https://<service-name>.onrender.com` and sign in with the dashboard username and `DASHBOARD_PASSWORD` — the browser prompts once for both.

**Free plan limits:** Render's free Web Services sleep after 15 minutes without HTTP traffic (which disconnects bots) and use an ephemeral disk, so saved bots and settings reset on redeploy or restart. For 24/7 bots with persistent data, switch to a paid instance and mount a disk — uncomment the `starter` plan, `disk`, and `DATA_DIR` entries in `render.yaml`, or configure them in the Render dashboard. `DATA_DIR` moves `db.json`, `skins/`, and `msa-cache/` onto the mounted disk.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Interface to listen on. Use `0.0.0.0` on Render or for LAN access. |
| `PORT` | `3000` | HTTP port. Render sets this automatically. |
| `DASHBOARD_USER` | `minepilot` | Username for the built-in HTTP Basic login. |
| `DASHBOARD_PASSWORD` | *(unset)* | Set it to require a login for pages, APIs, Socket.IO, and live-view streams. `/api/health` stays open for platform health checks. |
| `DATA_DIR` | `./data` | Folder for `db.json`, `skins/`, and `msa-cache/`. Point it at a mounted disk on hosts with ephemeral filesystems. |

## Create a bot

1. Click **Add bot** in the sidebar.
2. Give it a name (3–16 letters, numbers, or underscores — this is the offline-mode username).
3. Enter the server address, for example `play.example.com` or `localhost:25565`.
4. Leave **Minecraft version** on *Auto-detect* unless the server hides its version or you use a proxy.
5. Optionally set a proxy or pick a skin, then **Create pilot**.
6. Press **Connect**. Watch the console and the live view.

### Offline vs Microsoft

- **Offline / cracked** sends the bot name as the username. Servers using AuthMe-style `/login` are the usual case.
- **Microsoft** asks for the account email, then shows a device code and link when you connect. The email labels the saved session; at the Microsoft page, sign in with the Microsoft account that owns **Minecraft: Java Edition**. The session is cached under `data/msa-cache` so you do not have to sign in every launch. Use **Clear saved Microsoft sign-in** in the editor to start a fresh device-code flow.
  - If you see *"Failed to obtain profile data ... does the account own minecraft?"* or *"This Microsoft account has no Minecraft: Java Edition profile"*, the signed-in Microsoft account has no Java Edition profile (or the wrong account was used at the device-code page). Use an owning account, or switch back to Offline if the server accepts cracked clients.
  - If a server is offline/cracked but MinePilot gets kicked with *"Not authenticated with Minecraft.net"* or anti-bot messages, the server's proxy/anti-bot filter is rejecting the automated client; try a different proxy/IP and retry later.

Server passwords are stored only in `data/db.json` on this machine. The browser never receives them; it only learns whether one is saved.

### Server login

Use the **Server login** strip under the console at any time:

- Type the password, press **Login** or **Register**.
- Or save the password in **Auto pilot → Login & advanced** and let the bot authenticate after spawn. The command templates default to `/login {password}` and `/register {password} {password}`.
  Placeholders: `{password}`, `{password2}`, `{password_confirm}`, `{username}`.

Login command output is redacted in the console (`/login ••••••••`).

## Controls

Click the live view to lock the mouse. While locked:

| Input | Action |
| --- | --- |
| Mouse | Look around |
| W A S D | Walk |
| Space | Jump |
| Shift | Sneak |
| Ctrl | Sprint |
| Left click | Mine block / hit entity |
| Right click | Use / place / interact |
| 1–9 | Select hotbar slot |
| Q | Drop held item |
| Esc | Release mouse |

The same actions are available as buttons: hotbar, Mine/Hit, Use/Place, Jump, Drop, Respawn, Stop all, and the movement pad. On phones and tablets, a virtual stick and look area appear over the live view.

**Mouse control** in the live-view header turns the capture layer on/off, so you can still orbit the camera in third-person mode.

## Live view notes

- The viewer renders terrain client-side from a compact local feed. It supports the Minecraft versions listed by prismarine-viewer (through 1.21.4 at the time of writing), using the closest asset set within a major version.
- If the server runs a newer version than the viewer knows, MinePilot keeps working and shows a clear "viewer unsupported" message; console, stats, and controls still function.
- First/third person can be switched from the top bar. First person is eye-level at the bot's head and matches its real rotation; third person is a chase camera a few blocks behind and above the bot, following where it looks.
- The viewer server for each bot listens on a random localhost port. MinePilot proxies it under `/viewer/<botId>/` and proxies the WebSocket too, so only the dashboard port is exposed.

## Automation

| Module | What it does |
| --- | --- |
| Auto login | Sends the saved login command after spawn and retries until the server confirms. |
| Auto register | Sends the register command first if the server asks for registration. |
| Auto reconnect | Exponential backoff from the reconnect delay, capped at 60 s. Pauses on sign-in and anti-bot kicks so it does not loop. |
| Auto respawn | Clicks respawn shortly after death. |
| Anti-AFK | Periodically jumps, looks around, or sneaks. |
| Auto eat | Equips and eats safe food below the configured hunger level. |
| Auto defend | Attacks hostile mobs within the defend radius using pathfinding. |
| Follow player | Follows a named player (or `nearest`) at a chosen distance. |
| Apply skin | Runs your skin command after login, for servers with a skin plugin. |

Manual input temporarily overrides follow/defend so you are never fighting the autopilot for control.

## Proxies

In the bot editor's **Proxy / interface** field:

- `socks5://user:pass@host:port` — SOCKS5, with optional auth.
- `http://user:pass@host:port` — HTTP CONNECT proxy; `https://` is accepted for TLS proxies.
- `host:port` — treated as SOCKS5.
- A bare IP such as `192.168.1.50` — binds the outgoing socket to that local interface.
- `random` — picks one entry from the proxy pool in **Connection settings**.
- Blank — direct connection, unless *Use a random proxy for bots with no proxy set* is enabled.

The proxy pool is a one-per-line list in Connection settings. Auto-detect version pings still go out directly; set an explicit version if the server is only reachable through the proxy.

## Data and privacy

Everything is local:

```
data/
  db.json        bot profiles, settings, saved server passwords
  skins/         cached skin PNGs
  msa-cache/     Microsoft session cache
```

- Delete a bot in its editor (press Delete twice) to remove it from the dashboard. Skin files and the MSA cache are not deleted automatically.
- Do not commit the `data` folder. It is already in `.gitignore`.
- All of the above lives under `DATA_DIR` (default `data/`). Set it to your persistent disk path when hosting on a platform with an ephemeral filesystem.
- This is a personal control panel. Locally it has no login; whenever it is exposed beyond your own machine — including on Render — set `DASHBOARD_PASSWORD` and use a long, unique password. The built-in login protects the dashboard, REST APIs, and both WebSocket feeds over HTTPS (Render provides TLS automatically).

## Troubleshooting

**Bot connects but stays at "Loading terrain"** — the server version may be newer than the viewer assets, or the chunk feed is slow on first join. Check the console; the view usually appears after a few seconds near spawn.

**"Could not connect" / timeout** — test the address with **Test** in the editor. Some hosts require the exact port, a specific version, or a proxy. Also check whether the server is whitelisted.

**Kicked for invalid session** — Microsoft accounts need a completed device-code sign-in. Delete `data/msa-cache` and reconnect to start a fresh flow.

**"Not authenticated with Minecraft.net" / "You are not logged into your account"** — the server only accepts real Minecraft accounts (or has a premium-check plugin). Open **Edit → Sign-in**, switch from Offline to **Microsoft account**, enter the account email, save, press **Connect**, and finish the device-code prompt. MinePilot stops auto-reconnect on this kick so it does not spam the server; press **Connect** again after changing the setting.

**"You failed the verification. Probably you are a bot." / "Suspicious activity detected from your IP"** — the server runs an anti-bot filter (common on public servers). MinePilot pauses auto-reconnect on these kicks. Wait several minutes, try a different proxy/IP, or use a Microsoft account; servers with client verification may still reject headless bots.

**"ReadTimeoutException"** — the server closed the connection during login, usually because it is slow to send the world or because the client was flagged. Auto-reconnect retries with backoff.

**Skins do not appear in game** — vanilla offline-mode servers ignore custom skins. MinePilot's preview is local. Use a server with a skin plugin (SkinsRestorer and similar) and enable **Apply skin command** with the right `/skin` template.

**Port 3000 is taken** — set `PORT=3001` (or another port) before `npm start`.

**A proxy fails** — the console reports the proxy stage. SOCKS5 is the most compatible; HTTP CONNECT depends on the proxy allowing arbitrary destinations.

## Scripts

- `npm start` — run the dashboard.
- `npm run dev` — run with Node's watch mode for development.
- `Start MinePilot.bat` — Windows one-click launcher (installs dependencies if needed and opens the browser).

## Built with

Express 5, Socket.IO, mineflayer, minecraft-protocol, prismarine-viewer, mineflayer-pathfinder, and socks.
