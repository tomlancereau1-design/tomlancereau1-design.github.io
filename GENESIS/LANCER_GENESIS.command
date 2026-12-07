#!/bin/bash
cd "$(dirname "$0")"
if command -v node >/dev/null; then node server.mjs 8080 --open
elif command -v python3 >/dev/null; then (sleep 1; (open http://localhost:8080 || xdg-open http://localhost:8080) 2>/dev/null) & python3 -m http.server 8080
else echo "Node.js est requis : https://nodejs.org"; read -p "Entrée pour quitter"; fi
