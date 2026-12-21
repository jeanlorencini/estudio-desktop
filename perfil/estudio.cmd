@echo off
setlocal DisableDelayedExpansion
set "ESTUDIO=%USERPROFILE%\.pi-estudio"
set "NODE=@@NODE@@"
set "PI=%ESTUDIO%\runtime\@@PI@@"
set "CODEGRAPH=%ESTUDIO%\runtime\@@CODEGRAPH@@"
if not exist "%NODE%" goto :incompleto
if not exist "%PI%" goto :incompleto
rem A versao do Pi vem do lockfile do runtime; o Estudio atualiza, nao o aviso do Pi.
set "PI_SKIP_VERSION_CHECK=1"

rem As instrucoes do usuario entram depois das nativas, como no OhMyGame.
set "MINHAS=%ESTUDIO%\minhas-instrucoes.md"
set "EXTRA="
for %%A in ("%MINHAS%") do if %%~zA GTR 0 set EXTRA=--append-system-prompt "The user's own instructions for every project follow. Apply them unless they conflict with the current request, which takes precedence." --append-system-prompt "%MINHAS%"

if exist ".git" if not exist ".codegraph" "%NODE%" "%CODEGRAPH%" init . >nul 2>&1
rem Sem --model fixo: o Pi pode retomar a escolha da conversa ou abrir sem login.
"%NODE%" "%PI%" --agent-dir "%ESTUDIO%\agent" ^
  --no-skills --skill "%ESTUDIO%\skills" ^
  --no-extensions -e "%ESTUDIO%\extensions\mcp-sob-demanda\index.ts" -e builtin:tool-search ^
  -e "%ESTUDIO%\extensions\design-context.ts" -e "%ESTUDIO%\extensions\plan.ts" ^
  -e "%ESTUDIO%\extensions\subagent\index.ts" -e "%ESTUDIO%\extensions\questionnaire.ts" ^
  -e "%ESTUDIO%\extensions\session-images.ts" -e "%ESTUDIO%\extensions\fatos.ts" -e "%ESTUDIO%\extensions\sessao-paralela.ts" ^
  -e "%ESTUDIO%\extensions\compactar-pausa.ts" -e "%ESTUDIO%\extensions\memoria.ts" ^
  -e "%ESTUDIO%\extensions\pesquisa-web.ts" -e "%ESTUDIO%\extensions\celular.ts" -e "%ESTUDIO%\extensions\identidade.ts" -e "%ESTUDIO%\extensions\atualizacoes.ts" ^
  -e "%ESTUDIO%\runtime\node_modules\@tmustier\pi-session-hud\pi-session-hud.ts" ^
  --no-prompt-templates --prompt-template "%ESTUDIO%\prompts" --append-system-prompt "%ESTUDIO%\prompt.md" %EXTRA% ^
  %*
exit /b %errorlevel%

:incompleto
echo O runtime do Estudio nao foi encontrado. No clone do repositorio, rode npm.cmd run setup. 1>&2
exit /b 1
