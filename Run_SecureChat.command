#!/bin/zsh
# Double-click this file in Finder on macOS to launch SecureChat and open it in your browser.

cd "$(dirname "$0")" || exit 1

echo "=========================================="
echo "   Starting SecureChat (Server + Client)  "
echo "=========================================="

# Include bundled portable Node (if present) and standard macOS binary paths
if [ -x ".tools/node/bin/node" ]; then
  export PATH="$PWD/.tools/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
else
  export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js not found. Please install it from https://nodejs.org"
  read -r "?Press Enter to close..."
  exit 1
fi

# Stop any previous SecureChat server/client listeners on ports 4000 or 5173
OLD_PIDS=$(lsof -nP -iTCP:4000 -iTCP:5173 -sTCP:LISTEN -t 2>/dev/null)
if [ -n "$OLD_PIDS" ]; then
  echo "Stopping previous SecureChat server instance..."
  printf '%s\n' "$OLD_PIDS" | xargs kill 2>/dev/null
  sleep 1
fi

# Ensure dependencies are installed
[ -d server/node_modules ] || (echo "Installing server packages..." && cd server && npm install)
[ -d client/node_modules ] || (echo "Installing client packages..." && cd client && npm install)

# Start backend server on port 4000
(cd server && node index.js) &
SERVER_PID=$!

cleanup() {
  echo ""
  echo "Stopping SecureChat..."
  kill "$SERVER_PID" 2>/dev/null
}
trap cleanup EXIT INT TERM

# Open SecureChat automatically in the default browser once Vite is ready
(
  sleep 2
  open "http://localhost:5173"
) &

echo ""
echo "SecureChat is opening at: http://localhost:5173"
echo "(Keep this Terminal window open while using the app. Close it or press Ctrl+C to stop.)"
echo ""

# Start frontend dev server on port 5173
cd client && npm run dev
