@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
    type "app\scripts\node-required.txt"
    goto failed
)
node "app\scripts\launch.mjs"
if errorlevel 1 goto failed
popd
exit /b 0

:failed
pause >nul
popd
exit /b 1
