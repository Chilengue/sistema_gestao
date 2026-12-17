@echo off
chcp 65001 >nul
title Gestao Web
cd /d "%~dp0"
if not exist ".env" (
  echo Ainda nao configurou o sistema. A abrir o assistente...
  call configurar.bat
)
echo A preparar a versao mais recente...
call npm run build
if errorlevel 1 (
  echo Erro ao compilar o sistema.
  pause
  exit /b 1
)
echo A iniciar... (deixe esta janela aberta; feche-a para desligar o sistema)
start "" http://localhost:4000
call npm start
pause
