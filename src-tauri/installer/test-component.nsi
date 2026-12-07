; Compiles the production hook into a disposable wizard. No registry, shortcuts, uninstall
; or process checks. Only its child helper sees the test user's environment.
Unicode true
RequestExecutionLevel user
Name "Prova do componente Windows"
OutFile "${OUT}\prova-componente.exe"
SetCompress off
!include LogicLib.nsh
!include FileFunc.nsh
!include "${TAURIDIR}\installer\bgdesk.nsh"
!define MAINBINARYNAME "estudio-desktop"
Var PassiveMode
Var UpdateMode
Page instfiles
Section
  StrCpy $PassiveMode 0
  StrCpy $UpdateMode 0
  StrCpy $INSTDIR "${OUT}\Desktop"
  System::Call 'kernel32::SetEnvironmentVariableW(w "LOCALAPPDATA", w "${OUT}\Local")'
  System::Call 'kernel32::SetEnvironmentVariableW(w "USERPROFILE", w "${OUT}\User")'
  SetOutPath "$INSTDIR"
  File "/oname=estudio-desktop.exe" "${DESKTOP}"
  !insertmacro NSIS_HOOK_POSTINSTALL
SectionEnd
