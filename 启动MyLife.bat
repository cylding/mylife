@echo off
chcp 65001 >nul
title MyLife 个人工作与生活空间
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js 环境，请先安装 Node.js 后重试。
  pause
  exit /b 1
)

node server.js --open
if errorlevel 1 pause
