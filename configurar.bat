@echo off
chcp 65001 >nul
title Gestao Web - Configurar
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js nao esta instalado. Instale a versao 20 ou mais recente: https://nodejs.org
  echo.
  pause
  exit /b 1
)
if not exist "server\node_modules" (
  echo A instalar as dependencias, aguarde...
  call npm run install-all || goto erro
)
node configurar.mjs || goto erro
pause
exit /b 0
:erro
echo.
echo  Ocorreu um erro. Leia a mensagem acima.
pause
exit /b 1
