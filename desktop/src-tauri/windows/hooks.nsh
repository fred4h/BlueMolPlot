; BlueMolPlot installer hooks (Tauri NSIS). .bplot projects open in BlueMolPlot; data tables and QtiPlot and Origin projects
; get an "Open with" entry only, so .csv, .xlsx, .opj and the others keep opening where they did. For this user only.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\.bplot" "" "BlueMolPlot.Project"
  WriteRegStr HKCU "Software\Classes\BlueMolPlot.Project" "" "BlueMolPlot project"
  WriteRegStr HKCU "Software\Classes\BlueMolPlot.Project\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\BlueMolPlot.Project\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\BlueMolPlot.Data" "" "Data for BlueMolPlot"
  WriteRegStr HKCU "Software\Classes\BlueMolPlot.Data\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\BlueMolPlot.Data\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "BlueMolPlot"
  WriteRegStr HKCU "Software\Classes\.csv\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.tsv\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.dat\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.txt\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.xvg\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.xlsx\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.ods\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.qti\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.opj\OpenWithProgids" "BlueMolPlot.Data" ""
  WriteRegStr HKCU "Software\Classes\.opju\OpenWithProgids" "BlueMolPlot.Data" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\BlueMolPlot.Project"
  DeleteRegKey HKCU "Software\Classes\BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.bplot" ""
  DeleteRegKey HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  DeleteRegValue HKCU "Software\Classes\.csv\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.tsv\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.dat\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.txt\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.xvg\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.xlsx\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.ods\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.qti\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.opj\OpenWithProgids" "BlueMolPlot.Data"
  DeleteRegValue HKCU "Software\Classes\.opju\OpenWithProgids" "BlueMolPlot.Data"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
