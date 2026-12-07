; The NSIS installer's additions (desktop/electron-builder.config.ts, nsis.include).
; On Windows a business file is a folder ending in .kleaf, and Explorer gives
; file types to files only, so folders with that name get an "Open in kleaf"
; verb instead (story 18).

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\Directory\shell\kleaf.Open" "" "Open in kleaf"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Directory\shell\kleaf.Open" "Icon" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Directory\shell\kleaf.Open" "AppliesTo" 'System.FileName:"*.kleaf"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\Directory\shell\kleaf.Open\command" "" '"$appExe" "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Directory\shell\kleaf.Open"
!macroend
