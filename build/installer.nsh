; GeldFlow installer additions: a "report" shortcut on the desktop and in the Start menu.
; It opens GeldFlow straight on the report page (GeldFlow.exe --report).
; Silent background updates (--updated) leave existing shortcuts alone.

!macro gfReportName
  ${if} $LANGUAGE == 1031
    StrCpy $R9 "GeldFlow – Bericht"
  ${elseif} $LANGUAGE == 1049
    StrCpy $R9 "GeldFlow – отчёт"
  ${else}
    StrCpy $R9 "GeldFlow – Report"
  ${endif}
!macroend

!macro customInstall
  ${ifNot} ${isUpdated}
    !insertmacro gfReportName
    CreateShortCut "$DESKTOP\$R9.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--report" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    WinShell::SetLnkAUMI "$DESKTOP\$R9.lnk" "${APP_ID}"
    CreateShortCut "$SMPROGRAMS\$R9.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--report" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    WinShell::SetLnkAUMI "$SMPROGRAMS\$R9.lnk" "${APP_ID}"
  ${endIf}
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    Delete "$DESKTOP\GeldFlow – Bericht.lnk"
    Delete "$DESKTOP\GeldFlow – отчёт.lnk"
    Delete "$DESKTOP\GeldFlow – Report.lnk"
    Delete "$SMPROGRAMS\GeldFlow – Bericht.lnk"
    Delete "$SMPROGRAMS\GeldFlow – отчёт.lnk"
    Delete "$SMPROGRAMS\GeldFlow – Report.lnk"
  ${endIf}
!macroend
