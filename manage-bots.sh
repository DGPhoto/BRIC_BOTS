#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ ! -x .venv/bin/python ]]; then
  echo 'Ask your administrator to complete the Bot Manager setup in docs/INSTALLATION.md.'
  exit 1
fi
exec .venv/bin/python scripts/manage_bots.py
