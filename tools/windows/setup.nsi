; This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
; distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
; The installer for Windows: for the person alone, without a question, and the app opens once it is there. Made by
; tools/windows.sh, which gives FROM (the folder of the app), OUT, NAME, ID and VERSION; FORMER, the number of the Kalka
; made with Electron, which this one replaces, and SCHEME, the addresses that open the app.
; `/S` does it without a window, for an update; the app then opens only with `/open`, or `--force-run`, as the Kalka
; before this one asks.
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user
ManifestDPIAware true
ManifestSupportedOS all
!include LogicLib.nsh
!include FileFunc.nsh
!include WinVer.nsh
!include x64.nsh

Name "${NAME}"
OutFile "${OUT}"
Icon icon.ico
UninstallIcon icon.ico
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
BrandingText " "
ShowInstDetails nevershow
ShowUninstDetails nevershow
AutoCloseWindow true
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "${NAME}"
VIAddVersionKey CompanyName "Pixelers"
VIAddVersionKey FileDescription "${NAME}"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey LegalCopyright "Mozilla Public License 2.0"

Page instfiles "" bare
UninstPage uninstConfirm
UninstPage instfiles "" un.bare
; Nothing to press: the bar fills, then the app opens.
!macro bare un
Function ${un}bare
    GetDlgItem $0 $HWNDPARENT 1
    ShowWindow $0 0
    GetDlgItem $0 $HWNDPARENT 2
    ShowWindow $0 0
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 0
FunctionEnd
!macroend
!insertmacro bare ""
!insertmacro bare "un."

!define KEEP "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ID}"

!macro speaks file id closing old
    LoadLanguageFile "${NSISDIR}\Contrib\Language files\${file}.nlf"
    LangString CLOSE ${id} "${closing}"
    LangString OLD ${id} "${old}"
!macroend
!insertmacro speaks English 1033 "${NAME} is open. Close it, then try again." "${NAME} needs Windows 10 or later, 64-bit."
!insertmacro speaks German 1031 "${NAME} ist geöffnet. Schließe es und versuche es noch einmal." "${NAME} braucht Windows 10 oder neuer, 64 Bit."
!insertmacro speaks Spanish 1034 "${NAME} está abierto. Ciérralo y vuelve a intentarlo." "${NAME} necesita Windows 10 o posterior, de 64 bits."
!insertmacro speaks French 1036 "${NAME} est ouvert. Ferme-le, puis réessaie." "${NAME} demande Windows 10 ou plus récent, en 64 bits."
!insertmacro speaks Italian 1040 "${NAME} è aperto. Chiudilo e riprova." "${NAME} richiede Windows 10 o successivo, a 64 bit."
!insertmacro speaks Japanese 1041 "${NAME} が開いています。閉じてからもう一度お試しください。" "${NAME} には 64 ビット版の Windows 10 以降が必要です。"
!insertmacro speaks Polish 1045 "${NAME} jest otwarta. Zamknij ją i spróbuj ponownie." "${NAME} wymaga 64-bitowego systemu Windows 10 lub nowszego."
!insertmacro speaks Russian 1049 "${NAME} открыта. Закрой её и попробуй снова." "Для ${NAME} нужна 64-разрядная Windows 10 или новее."
!insertmacro speaks SimpChinese 2052 "${NAME} 正在运行。请先关闭它，然后重试。" "${NAME} 需要 64 位 Windows 10 或更高版本。"

; A program that runs cannot be written over: an update gives it ten seconds to close, a person is asked. What still runs
; then has no window left to close: agents start the same program to talk to the app. It is ended.
Var UPDATES ; 1 when it is the app that started this, and is closing.
!macro wait_until_closed un
Function ${un}wait_until_closed
    StrCpy $1 0
    ${DoWhile} ${FileExists} "$INSTDIR\kalka.exe"
        ClearErrors
        FileOpen $0 "$INSTDIR\kalka.exe" a
        ${IfNot} ${Errors}
            FileClose $0
            ${ExitDo}
        ${EndIf}
        IntOp $1 $1 + 1
        ${If} $UPDATES = 1
        ${AndIf} $1 <= 20
            Sleep 500
        ${ElseIf} $1 = 21
        ${OrIf} $1 = 3
            nsExec::Exec 'taskkill /F /IM kalka.exe'
            Pop $0
            Sleep 1000
        ${ElseIf} ${Silent}
            SetErrorLevel 3
            Abort
        ${Else}
            MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "$(CLOSE)" IDRETRY +2
            Abort
            Sleep 1000
        ${EndIf}
    ${Loop}
FunctionEnd
!macroend
!insertmacro wait_until_closed ""
!insertmacro wait_until_closed "un."

!ifdef FORMER
!define WAS "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FORMER}"
; Takes the Kalka made with Electron away. What the person made and set stays where it was, and this one goes in the same
; folder, under the same name for Windows: what is pinned, and the agents that start it, find it again.
Function replace_former
    ReadRegStr $2 HKCU "Software\${FORMER}" InstallLocation
    ${If} $2 == ""
        ReadRegStr $2 HKCU "${WAS}" InstallLocation
    ${EndIf}
    ${If} $2 == ""
    ${OrIfNot} ${FileExists} "$2\Uninstall Kalka.exe"
        Return
    ${EndIf}
    StrCpy $INSTDIR $2
    Call wait_until_closed
    StrCpy $3 0
    ${If} ${FileExists} "$DESKTOP\Kalka.lnk"
        StrCpy $3 1
    ${EndIf}
    InitPluginsDir
    CopyFiles /SILENT "$2\Uninstall Kalka.exe" "$PLUGINSDIR\former.exe"
    ExecWait '"$PLUGINSDIR\former.exe" /S /KEEP_APP_DATA /currentuser _?=$2'
    Delete "$2\Uninstall Kalka.exe"
    ${If} $3 = 1
        CreateShortcut "$DESKTOP\Kalka.lnk" "$INSTDIR\kalka.exe"
    ${EndIf}
FunctionEnd
!endif

Function .onInit
    ${IfNot} ${AtLeastWin10}
    ${OrIfNot} ${RunningX64}
        MessageBox MB_OK|MB_ICONSTOP "$(OLD)" /SD IDOK
        SetErrorLevel 2
        Abort
    ${EndIf}
    StrCpy $UPDATES 0
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "--updated" $1
    ${If} ${Silent}
    ${OrIfNot} ${Errors}
        StrCpy $UPDATES 1
    ${EndIf}
    ; Where it already is.
    ReadRegStr $0 HKCU "${KEEP}" InstallLocation
    ${If} $0 != ""
        StrCpy $INSTDIR $0
    ${EndIf}
FunctionEnd

Section
    SetDetailsPrint textonly
    DetailPrint "${NAME} ${VERSION}"
    SetDetailsPrint none
!ifdef FORMER
    Call replace_former
!endif
    Call wait_until_closed
    SetOutPath "$INSTDIR"
    File "${FROM}\*.*"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\kalka.exe"

    ; Offered for these documents, without taking the place of what opens them now.
    WriteRegStr HKCU "Software\Classes\${ID}" "" "Kalka"
    WriteRegStr HKCU "Software\Classes\${ID}\DefaultIcon" "" "$INSTDIR\kalka.exe,0"
    WriteRegStr HKCU "Software\Classes\${ID}\shell\open\command" "" '"$INSTDIR\kalka.exe" "%1"'
    WriteRegNone HKCU "Software\Classes\.kalka\OpenWithProgids" "${ID}"
    WriteRegNone HKCU "Software\Classes\.fig\OpenWithProgids" "${ID}"
    WriteRegNone HKCU "Software\Classes\.pen\OpenWithProgids" "${ID}"
!ifdef SCHEME
    WriteRegStr HKCU "Software\Classes\${SCHEME}" "" "URL:Kalka"
    WriteRegStr HKCU "Software\Classes\${SCHEME}" "URL Protocol" ""
    WriteRegStr HKCU "Software\Classes\${SCHEME}\shell\open\command" "" '"$INSTDIR\kalka.exe" "%1"'
!endif

    WriteRegStr HKCU "${KEEP}" DisplayName "${NAME}"
    WriteRegStr HKCU "${KEEP}" DisplayVersion "${VERSION}"
    WriteRegStr HKCU "${KEEP}" DisplayIcon "$INSTDIR\kalka.exe,0"
    WriteRegStr HKCU "${KEEP}" Publisher "Pixelers"
    WriteRegStr HKCU "${KEEP}" InstallLocation "$INSTDIR"
    WriteRegStr HKCU "${KEEP}" UninstallString '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${KEEP}" QuietUninstallString '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${KEEP}" NoModify 1
    WriteRegDWORD HKCU "${KEEP}" NoRepair 1
    ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
    WriteRegDWORD HKCU "${KEEP}" EstimatedSize $0
SectionEnd

Function .onInstSuccess
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "/open" $1
    ${If} ${Errors}
        ClearErrors
        ${GetOptions} $0 "--force-run" $1
    ${EndIf}
    ${IfNot} ${Silent}
    ${OrIfNot} ${Errors}
        Exec '"$INSTDIR\kalka.exe"'
    ${EndIf}
FunctionEnd

Function un.onInit
    StrCpy $UPDATES 0
    ${If} ${Silent}
        StrCpy $UPDATES 1
    ${EndIf}
FunctionEnd

; Documents, settings and keys stay: only what was installed goes.
Section Uninstall
    Call un.wait_until_closed
    Delete "$INSTDIR\kalka.exe"
    Delete "$INSTDIR\kalka-page.exe"
    Delete "$INSTDIR\blood-stt.exe"
    Delete "$INSTDIR\WebView2Loader.dll"
    Delete "$INSTDIR\LICENSE"
    Delete "$INSTDIR\THIRD-PARTY.txt"
    Delete "$INSTDIR\blood-stt-LICENSE.txt"
    Delete "$INSTDIR\Uninstall.exe"
    RMDir "$INSTDIR"
    Delete "$SMPROGRAMS\${NAME}.lnk"
    Delete "$DESKTOP\${NAME}.lnk"
    DeleteRegValue HKCU "Software\Classes\.kalka\OpenWithProgids" "${ID}"
    DeleteRegValue HKCU "Software\Classes\.fig\OpenWithProgids" "${ID}"
    DeleteRegValue HKCU "Software\Classes\.pen\OpenWithProgids" "${ID}"
!ifdef SCHEME
    DeleteRegKey HKCU "Software\Classes\${SCHEME}"
!endif
    DeleteRegKey HKCU "Software\Classes\${ID}"
    DeleteRegKey HKCU "${KEEP}"
SectionEnd
