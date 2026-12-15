; BluePlot installer hooks (Tauri NSIS). .bplot projects open in BluePlot; data tables and QtiPlot and Origin projects
; get an "Open with" entry only, so .csv, .xlsx, .opj and the others keep opening where they did. For this user only.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\.bplot" "" "BluePlot.Project"
  WriteRegStr HKCU "Software\Classes\BluePlot.Project" "" "BluePlot project"
  WriteRegStr HKCU "Software\Classes\BluePlot.Project\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\BluePlot.Project\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\BluePlot.Data" "" "Data for BluePlot"
  WriteRegStr HKCU "Software\Classes\BluePlot.Data\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\BluePlot.Data\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "BluePlot"
  WriteRegStr HKCU "Software\Classes\.csv\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.tsv\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.dat\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.txt\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.xvg\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.xlsx\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.ods\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.qti\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.opj\OpenWithProgids" "BluePlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.opju\OpenWithProgids" "BluePlot.Data" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\BluePlot.Project"
  DeleteRegKey HKCU "Software\Classes\BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.bplot" ""
  DeleteRegKey HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  DeleteRegValue HKCU "Software\Classes\.csv\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.tsv\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.dat\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.txt\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.xvg\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.xlsx\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.ods\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.qti\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.opj\OpenWithProgids" "BluePlot.Data"
  DeleteRegValue HKCU "Software\Classes\.opju\OpenWithProgids" "BluePlot.Data"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
