# Server Deployment (Linux + systemd)

Beside Server is designed to run from **`/opt/beside-server`** under a dedicated non-root `beside` system user managed by `systemd`.

## Directory Layout

```text
/opt/beside-server/
├── beside-server        # Compiled Go binary
├── beside.db            # SQLite WAL database (auto-created if missing)
├── .env                 # Runtime secrets & configuration (chmod 0600, never committed)
├── server.log           # Appended stdout/stderr log (viewed in Admin Console)
├── admin_dist/          # Built React Admin Console SPA (served at /admin/)
├── web_dist/            # Animated landing page (served at /)
├── downloads/
│   └── beside-latest.apk
└── ota/
    ├── manifest.json
    └── bundles/
```

## Quick Install

Prerequisites on the Linux host: Go 1.26+, Node.js 20+ / npm (for building the Admin Console), `openssl`, and `systemd`.

```bash
git clone https://github.com/<owner>/beside.git
cd beside
sudo chmod +x deploy/install.sh
sudo ./deploy/install.sh
```

Then edit `/opt/beside-server/.env` and set your public HTTPS domain:

```bash
sudo nano /opt/beside-server/.env
sudo systemctl restart beside-server
```

Verify locally:

```bash
curl -fsS http://127.0.0.1:8080/health
sudo systemctl status beside-server
```

## Migrating From an Existing Home-Directory Installation

If an older deployment ran from a user home directory (for example `/home/<user>/beside-server`), stop the service, preserve the database and uploaded releases, and move everything into `/opt/beside-server`:

```bash
OLD_DIR="/home/<user>/beside-server"
NEW_DIR="/opt/beside-server"

sudo systemctl stop beside-server || true
sudo useradd --system --no-create-home --shell /usr/sbin/nologin beside || true
sudo mkdir -p "$NEW_DIR/downloads" "$NEW_DIR/ota/bundles" "$NEW_DIR/admin_dist" "$NEW_DIR/web_dist"

# Preserve SQLite DB (including WAL/SHM files if present), releases, and existing .env
sudo cp -a "$OLD_DIR"/beside.db* "$NEW_DIR"/ 2>/dev/null || true
sudo cp -a "$OLD_DIR"/downloads/. "$NEW_DIR/downloads/" 2>/dev/null || true
sudo cp -a "$OLD_DIR"/ota/. "$NEW_DIR/ota/" 2>/dev/null || true
if [ -f "$OLD_DIR/.env" ]; then
  sudo cp -a "$OLD_DIR/.env" "$NEW_DIR/.env"
fi

# Update DB_PATH / ADMIN_DIST_DIR / WEB_DIST_DIR in /opt/beside-server/.env to point under /opt/beside-server
sudo chown -R beside:beside "$NEW_DIR"
sudo chmod 0600 "$NEW_DIR/.env"

# Build & install the latest binary, Admin Console, and hardened systemd unit
sudo ./deploy/install.sh
```

After confirming the new service is healthy, back up and remove the old directory manually.

## Reverse Proxy (HTTPS)

Place Caddy or Nginx in front of `127.0.0.1:8080` with TLS enabled and `X-Forwarded-Proto: https` forwarded. Make sure buffering is **disabled** on `/v1/events/stream` and `/v1/events/updates` so Server-Sent Events (live location and instant update notifications) arrive immediately:

```nginx
location /v1/events/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 24h;
}
```

## Operations

```bash
sudo systemctl status beside-server
sudo systemctl restart beside-server
sudo tail -f /opt/beside-server/server.log
sudo journalctl -u beside-server -n 50 --no-pager
```

## Backups (WAL-Safe SQLite Snapshots)

The server provides an authenticated backup endpoint (`POST /admin/api/backup`) that creates a consistent, verified snapshot inside `/opt/beside-server/backups/` using SQLite `VACUUM INTO`, sets mode `0600`, and runs `PRAGMA integrity_check`.

For automated daily backups via cron or a systemd timer on the host, prefer SQLite's online `.backup` or `VACUUM INTO` rather than copying `beside.db` directly while WAL writes are active:

```bash
sudo -u beside sqlite3 /opt/beside-server/beside.db "VACUUM INTO '/opt/beside-server/backups/beside-$(date -u +%Y%m%d).db';"
```

## Publishing a Release APK

1. Sign in to `https://YOUR-DOMAIN.example/admin/` using `ADMIN_SECRET` from `/opt/beside-server/.env`.
2. Open **APK & OTA** → upload the new `beside-latest.apk`.
3. Under **Publish Version Record**, enter the new version, release notes, optional force-update toggle, and keep **Notify users immediately** checked to broadcast an instant SSE notification to all open apps and trigger background alerts.
4. Keep `PUBLIC_BASE_URL` set so clients receive the exact HTTPS download URL with `Range` resume support and SHA-256 verification.
