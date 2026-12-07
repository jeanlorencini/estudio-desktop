; Optional shared, per-user component. No uninstaller hook: other MCP clients may use it.
!macro NSIS_HOOK_POSTINSTALL
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/BGDESK" $1
  IfErrors 0 bgdesk_install
  ${If} ${Silent}
  ${OrIf} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    Goto bgdesk_done
  ${EndIf}
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Incluir testes de aplicativos Windows?$\r$\n$\r$\nO agente usa uma área de trabalho separada, sem tomar seu mouse. O Estúdio instala o BgDesk ou reutiliza uma cópia compatível. Para testar só sites, escolha Não." IDNO bgdesk_done
  bgdesk_install:
  DetailPrint "Preparando os testes de aplicativos Windows…"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "/oname=fingerprint.json" "${TAURIDIR}\target\bgdesk\fingerprint.json"
  ReadEnvStr $2 LOCALAPPDATA
  IfFileExists "$2\Programs\BgDesk\." bgdesk_register 0
  SetOutPath "$PLUGINSDIR\payload"
  File /r "${TAURIDIR}\target\bgdesk\payload\*"
  bgdesk_register:
  SetOutPath "$INSTDIR"
  nsExec::ExecToStack '"$INSTDIR\${MAINBINARYNAME}.exe" --install-bgdesk "$PLUGINSDIR"'
  Pop $0
  Pop $1
  DetailPrint "$1"
  ${If} $0 != 0
    SetErrorLevel 1
    ${IfNot} ${Silent}
    ${AndIf} $PassiveMode != 1
      MessageBox MB_ICONEXCLAMATION|MB_OK "O Desktop foi instalado, mas os testes Windows precisam de atenção.$\r$\n$1"
    ${EndIf}
  ${ElseIfNot} ${Silent}
  ${AndIf} $PassiveMode != 1
    MessageBox MB_ICONINFORMATION|MB_OK "$1"
  ${EndIf}
  bgdesk_done:
  SetOutPath "$INSTDIR"
!macroend
