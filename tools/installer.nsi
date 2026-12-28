; Hope Play installer. Built by tools/build-installer.js. Installs for the current Windows user, without administrator rights.
Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\HopePlay"
Name "Hope Play"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Hope Play"
InstallDirRegKey HKCU "Software\Hope Play" "Folder"
!ifdef FAST
SetCompress off
!else
SetCompressor lzma
!endif
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Hope Play"
VIAddVersionKey "FileDescription" "Hope Play Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Hope Play.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Hope Play"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Never replace files under a running copy: it may be on air.
!macro NotRunning
  ${If} ${FileExists} "$INSTDIR\Hope Play.exe"
    ClearErrors
    FileOpen $0 "$INSTDIR\Hope Play.exe" a
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONEXCLAMATION "Hope Play is open. Take your channels off air, close Hope Play, then run this again." /SD IDOK
      SetErrorLevel 5
      Quit
    ${EndIf}
    FileClose $0
  ${EndIf}
!macroend
; Only what the installer put there. Anything else in the folder stays.
!macro RemoveApp
  RMDir /r "$INSTDIR\resources\app\src"
  RMDir /r "$INSTDIR\resources\app\assets"
  RMDir /r "$INSTDIR\resources\app\node_modules"
  RMDir /r "$INSTDIR\resources\app\ffmpeg"
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Hope Play needs 64-bit Windows 10 or later." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section
  !insertmacro NotRunning
  !insertmacro RemoveApp
  SetOutPath "$INSTDIR"
  File /r "${APP}\*.*"
  SetCompress off
  SetOutPath "$INSTDIR\resources\app\models"
  ; Large and rarely changed. Leaving it alone makes an update shorter.
  SetOverwrite ifdiff
  File "${MODEL}"
  SetOverwrite on
  !ifndef FAST
  SetCompress auto
  !endif
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall Hope Play.exe"
  CreateShortcut "$SMPROGRAMS\Hope Play.lnk" "$INSTDIR\Hope Play.exe"
  CreateShortcut "$DESKTOP\Hope Play.lnk" "$INSTDIR\Hope Play.exe"
  WriteRegStr HKCU "Software\Hope Play" "Folder" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Hope Play"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Hope Play"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Hope Play.exe"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall Hope Play.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Hope Play.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" $0
SectionEnd

Section "Uninstall"
  !insertmacro NotRunning
  !insertmacro RemoveApp
  Delete "$INSTDIR\resources\app\models\${MODELNAME}"
  RMDir "$INSTDIR\resources\app\models"
  Delete "$INSTDIR\resources\app\package.json"
  RMDir "$INSTDIR\resources\app"
  RMDir "$INSTDIR\resources"
  Delete "$INSTDIR\locales\*.pak"
  RMDir "$INSTDIR\locales"
  !include "${APP}\..\files.nsh"
  Delete "$INSTDIR\Uninstall Hope Play.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Hope Play.lnk"
  Delete "$DESKTOP\Hope Play.lnk"
  DeleteRegKey HKCU "${KEY}"
  DeleteRegKey HKCU "Software\Hope Play"
SectionEnd
