#!/usr/bin/env bash
set -euo pipefail

# Sanitized installer/updater for Beside Server under /opt/beside-server.
# Run as root or with sudo on a Linux host (Debian/Ubuntu/etc.).
# Usage: sudo ./deploy/install.sh [path-to-repo]

REPO_DIR="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
INSTALL_DIR="/opt/beside-server"
SERVICE_USER="beside"
UNIT_DEST="/etc/systemd/system/beside-server.service"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Please run as root (e.g. sudo ./deploy/install.sh)" >&2
  exit 1
fi

echo "==> Ensuring dedicated service user '$SERVICE_USER' exists..."
if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin "$SERVICE_USER"
fi

echo "==> Preparing directory layout in $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR/downloads" "$INSTALL_DIR/ota/bundles" "$INSTALL_DIR/admin_dist" "$INSTALL_DIR/web_dist"

if [[ -f "$REPO_DIR/apps/server/go.mod" ]]; then
  echo "==> Building Go server binary..."
  (cd "$REPO_DIR/apps/server" && go build -o "$INSTALL_DIR/beside-server.new" ./cmd/server)
  mv "$INSTALL_DIR/beside-server.new" "$INSTALL_DIR/beside-server"
  chmod 0755 "$INSTALL_DIR/beside-server"
fi

if [[ -f "$REPO_DIR/apps/admin/package.json" ]] && command -v npm >/dev/null 2>&1; then
  echo "==> Building Admin Console SPA..."
  (cd "$REPO_DIR/apps/admin" && npm ci && npm run build)
  rm -rf "${INSTALL_DIR:?}/admin_dist/"*
  cp -r "$REPO_DIR/apps/admin/dist/"* "$INSTALL_DIR/admin_dist/"
fi

if [[ -f "$REPO_DIR/apps/web/index.html" ]]; then
  echo "==> Installing Landing Page..."
  rm -rf "${INSTALL_DIR:?}/web_dist/"*
  cp -r "$REPO_DIR/apps/web/"* "$INSTALL_DIR/web_dist/"
fi

if [[ ! -f "$INSTALL_DIR/.env" ]]; then
  echo "==> Creating $INSTALL_DIR/.env with freshly generated secrets..."
  JWT_VAL="$(openssl rand -hex 32)"
  ADMIN_VAL="$(openssl rand -hex 32)"
  cat > "$INSTALL_DIR/.env" <<EOF
PORT=8080
DB_PATH=$INSTALL_DIR/beside.db
PUBLIC_BASE_URL=https://YOUR-DOMAIN.example
ADMIN_DIST_DIR=$INSTALL_DIR/admin_dist
WEB_DIST_DIR=$INSTALL_DIR/web_dist
JWT_SECRET=$JWT_VAL
ADMIN_SECRET=$ADMIN_VAL
EOF
  chmod 0600 "$INSTALL_DIR/.env"
  echo "IMPORTANT: Edit $INSTALL_DIR/.env and set PUBLIC_BASE_URL to your HTTPS domain."
  echo "IMPORTANT: Read ADMIN_SECRET directly from $INSTALL_DIR/.env (do not share it in logs)."
fi

touch "$INSTALL_DIR/server.log"
chown -R "$SERVICE_USER:$SERVICE_USER" "$INSTALL_DIR"
chmod 0600 "$INSTALL_DIR/.env"

echo "==> Installing systemd unit to $UNIT_DEST..."
cp "$REPO_DIR/deploy/beside-server.service" "$UNIT_DEST"
chmod 0644 "$UNIT_DEST"

systemctl daemon-reload
systemctl enable beside-server.service
systemctl restart beside-server.service
systemctl status --no-pager beside-server.service | head -n 20

echo "==> Done. Check health with: curl -fsS http://127.0.0.1:8080/health"
