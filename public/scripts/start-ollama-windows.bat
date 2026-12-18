@echo off
title AetherCode Local Ollama Launcher
echo ===================================================
echo  AetherCode - Local Ollama Browser Bridge Launcher
echo ===================================================
echo.
where ollama >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Ollama CLI was not found on PATH.
  echo Install Ollama from https://ollama.com/download and try again.
  pause
  exit /b 1
)

echo Stopping any running background Ollama process...
taskkill /F /IM "ollama app.exe" >nul 2>nul
taskkill /F /IM ollama.exe >nul 2>nul
timeout /t 1 /nobreak >nul

set OLLAMA_ORIGINS=https://ai-code-editor-rho.vercel.app,http://localhost:3000,http://127.0.0.1:3000,*
echo Starting Ollama with browser CORS origins enabled...
echo Keep this window open while using AetherCode in your browser.
echo.
ollama serve
pause
