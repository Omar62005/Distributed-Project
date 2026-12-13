#!/bin/zsh
# Starts the SecureChat server (port 4000) and client (port 5173).
cd "$(dirname "$0")"

# Use the bundled portable Node if present, otherwise the system one
if [ -x ".tools/node/bin/node" ]; then
  export PATH="$PWD/.tools/node/bin:$PATH"
fi

command -v node >/dev/null || { echo "Node.js not found. Install it from https://nodejs.org"; exit 1; }

[ -d server/node_modules ] || (cd server && npm install)
[ -d client/node_modules ] || (cd client && npm install)

(cd server && node index.js) &
SERVER_PID=$!
trap "kill $SERVER_PID 2>/dev/null" EXIT INT TERM

echo ""
echo "Open http://localhost:5173 in your browser (use 2 tabs/windows to chat with yourself)."
echo ""
cd client && npm run dev
