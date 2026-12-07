@echo off
title Gogu Online Web Host (Play With Friends From Any House)
cd /d "%~dp0"
echo Starting Gogu Android Web Server + Public HTTPS Link...
echo Keep this window open while you and your friends play!
echo.
node scripts\start-online-host.js
pause
