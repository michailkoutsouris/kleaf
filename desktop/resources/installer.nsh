; The NSIS installer's additions (desktop/electron-builder.config.ts, nsis.include).
; On Windows a business file is a folder ending in .korvin, and Explorer gives
; file types to files only, so folders with that name get an "Open in LM Korvin"
; verb instead (story 18). The MSI writes the same keys (msiProjectCreated).

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\Directory\shell\LMKorvin.Open" "" "Open in LM Korvin"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Directory\shell\LMKorvin.Open" "Icon" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Directory\shell\LMKorvin.Open" "AppliesTo" 'System.FileName:"*.korvin"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\Directory\shell\LMKorvin.Open\command" "" '"$appExe" "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Directory\shell\LMKorvin.Open"
!macroend
