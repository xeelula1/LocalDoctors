#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-3001}"
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  echo "Error: PORT inválido ($PORT). Debe ser un entero entre 1 y 65535." >&2
  exit 1
fi
HOST="127.0.0.1"
umask 077
LOCALDOCTORS_DATA_DIR="${LOCALDOCTORS_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/LocalDoctors}"
PID_FILE="$LOCALDOCTORS_DATA_DIR/localdoctors.pid"
LOG_FILE="$LOCALDOCTORS_DATA_DIR/localdoctors.log"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js >= 22 no está instalado en este entorno Crostini." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Error: Se requiere Node.js >= 22 (detectado: $(node -v))." >&2
  exit 1
fi

ENTRY_JS="$SCRIPT_DIR/dist/index.js"
if [ ! -f "$ENTRY_JS" ] && [ -f "$SCRIPT_DIR/dist/src/index.js" ]; then
  ENTRY_JS="$SCRIPT_DIR/dist/src/index.js"
fi

if [ ! -f "$ENTRY_JS" ]; then
  echo "Error: No se encontró el servidor compilado en $SCRIPT_DIR/dist/index.js" >&2
  exit 1
fi

mkdir -p "$LOCALDOCTORS_DATA_DIR"
chmod 700 "$LOCALDOCTORS_DATA_DIR"

check_health() {
  local health_url="http://$HOST:$PORT/api/health"
  if command -v curl >/dev/null 2>&1; then
    curl -fsS "$health_url" >/dev/null 2>&1
    return $?
  fi
  node -e "fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" "$health_url" >/dev/null 2>&1
}

if [ -f "$PID_FILE" ]; then
  EXISTING_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$EXISTING_PID" ] && kill -0 "$EXISTING_PID" 2>/dev/null && check_health; then
    echo "LocalDoctors ya está activo (PID $EXISTING_PID) en http://$HOST:$PORT"
  else
    rm -f "$PID_FILE"
  fi
fi

if ! check_health; then
  NODE_ENV=production \
  PORT="$PORT" \
  HOST="$HOST" \
  LOCALDOCTORS_DATA_DIR="$LOCALDOCTORS_DATA_DIR" \
  nohup node "$ENTRY_JS" >"$LOG_FILE" 2>&1 &
  SERVER_PID=$!
  echo "$SERVER_PID" >"$PID_FILE"

  ATTEMPTS=0
  until check_health; do
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
      echo "Error: LocalDoctors no pudo iniciar. Revisa $LOG_FILE" >&2
      rm -f "$PID_FILE"
      exit 1
    fi
    ATTEMPTS=$((ATTEMPTS + 1))
    if [ "$ATTEMPTS" -ge 50 ]; then
      echo "Error: Timeout esperando http://$HOST:$PORT/api/health" >&2
      exit 1
    fi
    sleep 0.2
  done
fi

APP_URL="http://$HOST:$PORT"
for BROWSER in google-chrome chromium chromium-browser; do
  if command -v "$BROWSER" >/dev/null 2>&1; then
    nohup "$BROWSER" --app="$APP_URL" >/dev/null 2>&1 &
    exit 0
  fi
done

if command -v xdg-open >/dev/null 2>&1; then
  nohup xdg-open "$APP_URL" >/dev/null 2>&1 &
  exit 0
fi

echo "LocalDoctors iniciado en $APP_URL (abre esta URL en tu navegador)."
