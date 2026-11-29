@echo off
chcp 65001 >nul
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo 需要先安装 Node.js 18 或更新版本：https://nodejs.org/
  pause
  exit /b 1
)

if not exist node_modules (
  echo 第一次运行，正在安装依赖...
  call npm install
  if errorlevel 1 pause & exit /b 1
)

if not exist dist\index.html (
  echo 正在构建网页...
  call npm run build
  if errorlevel 1 pause & exit /b 1
)

node bridge\server.mjs
pause
