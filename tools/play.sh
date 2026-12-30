#!/usr/bin/env bash
# Lance le jeu dans Brave sur le GPU NVIDIA (PC hybride Intel + NVIDIA).
# Démarre tools/serve.py si rien n'écoute sur le port, et l'arrête à la fermeture de Brave.
#
# Usage : tools/play.sh [options Brave…]      (PORT=8001 tools/play.sh pour un autre port)
set -euo pipefail

root="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)"
port="${PORT:-8000}"
url="http://localhost:$port"

# Un Brave déjà ouvert récupérerait l'onglet en gardant son GPU actuel.
lock="$HOME/.config/BraveSoftware/Brave-Browser/SingletonLock"
if [[ -L "$lock" ]]; then
  pid="$(readlink "$lock")"; pid="${pid##*-}"
  if [[ "$(cat "/proc/$pid/comm" 2>/dev/null || true)" == brave* ]]; then
    echo "Brave est déjà ouvert (PID $pid) : ferme-le complètement, puis relance ce script." >&2
    exit 1
  fi
fi

listening() { (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; }

if ! listening; then
  python3 "$root/tools/serve.py" "$port" >/dev/null 2>&1 &
  server=$!
  trap 'kill "$server" 2>/dev/null || true' EXIT
  for _ in {1..50}; do listening && break; sleep 0.1; done
  listening || { echo "Le serveur n'a pas démarré sur le port $port." >&2; exit 1; }
fi

echo "Jeu : $url"
__NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia \
  brave-browser-stable --ozone-platform=x11 "$@" "$url"
