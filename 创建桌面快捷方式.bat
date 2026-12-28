@echo off
chcp 65001 >nul
title 创建 MyLife 桌面快捷方式
cd /d "%~dp0"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$desktop = [Environment]::GetFolderPath('Desktop'); $lnkPath = Join-Path $desktop 'MyLife工作台.lnk'; $ws = New-Object -ComObject WScript.Shell; $sc = $ws.CreateShortcut($lnkPath); $sc.TargetPath = '%~dp0启动MyLife.bat'; $sc.WorkingDirectory = '%~dp0'; $sc.Description = '启动 MyLife 本地工作与生活专属空间'; $sc.Save(); Write-Host ('已创建桌面快捷方式: ' + $lnkPath)"

echo.
echo 完成！以后直接双击桌面上的「MyLife工作台」即可使用。
pause
