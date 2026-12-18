#!/usr/bin/env bash
set -euo pipefail

echo "==================================================="
echo " AetherCode - Local Ollama Browser Bridge Launcher"
echo "==================================================="

if ! command -v ollama >/dev/null 2>&1; then
  echo "[ERROR] Ollama was not found. Install from https://ollama.com/download"
  exit 1
fi

pkill -x ollama >/dev/null 2>&1 || true
sleep 1

export OLLAMA_ORIGINS="https://ai-code-editor-rho.vercel.app,http://localhost:3000,http://127.0.0.1:3000,*"
echo "Starting Ollama with browser origins enabled..."
echo "Keep this terminal open while using AetherCode."
exec ollama serve
