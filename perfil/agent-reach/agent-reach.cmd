@echo off
rem Agent-Reach isolado do Estudio: HOME e USERPROFILE dentro desta pasta, sem o npm global do usuario no PATH.
setlocal
set "AR=%~dp0"
set "HOME=%AR%home"
set "USERPROFILE=%AR%home"
set "PYTHONIOENCODING=utf-8"
call set "PATH=%%PATH:%APPDATA%\npm;=%%"
call set "PATH=%%PATH:;%APPDATA%\npm=%%"
"%AR%venv\Scripts\agent-reach.exe" %*
