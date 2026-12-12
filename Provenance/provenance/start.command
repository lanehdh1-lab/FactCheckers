#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org then run this again."
  read -r -p "Press Return to close."
  exit 1
fi
OPEN_BROWSER=1 node server.js
