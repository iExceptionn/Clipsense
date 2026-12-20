; Eigen pagina's voor de installer: welkom, en na de mapkeuze een pagina voor je naam.
!include LogicLib.nsh
!include nsDialogs.nsh
!include FileFunc.nsh

; Engels is de standaardkeuze in het taalvenster, ongeacht de taal van Windows.
!macro preInit
  StrCpy $LANGUAGE 1033
!macroend

; Altijd alleen voor de huidige gebruiker: zo werken updates zonder beheerdersrechten.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    LangString profileTitle ${LANG_ENGLISH} "About you"
    LangString profileTitle ${LANG_DUTCH} "Over jou"
    LangString profileSubtitle ${LANG_ENGLISH} "Tell Clipsense what to call you."
    LangString profileSubtitle ${LANG_DUTCH} "Vertel Clipsense hoe je heet."
    LangString profileName ${LANG_ENGLISH} "Your name (optional)"
    LangString profileName ${LANG_DUTCH} "Je naam (optioneel)"
    LangString profileHint ${LANG_ENGLISH} "You can change this later on your profile page."
    LangString profileHint ${LANG_DUTCH} "Je kunt dit later aanpassen op je profielpagina."
    LangString profileFolder ${LANG_ENGLISH} "Clipsense will be installed in:"
    LangString profileFolder ${LANG_DUTCH} "Clipsense wordt geïnstalleerd in:"
    LangString folderInUse ${LANG_ENGLISH} "This folder already contains other files. Choose a different folder:"
    LangString folderInUse ${LANG_DUTCH} "Deze map bevat al andere bestanden. Kies een andere map:"
    LangString folderDenied ${LANG_ENGLISH} "Clipsense can't write to this folder. Choose a different folder:"
    LangString folderDenied ${LANG_DUTCH} "Clipsense kan niet in deze map schrijven. Kies een andere map:"
  !endif
!macroend

!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customPageAfterChangeDir
  Var ProfileNameInput
  Var ProfileName

  Page custom profilePageCreate profilePageLeave

  Function profilePageCreate
    ${If} ${isUpdated}
      Abort
    ${EndIf}

    ; Een update wist de hele installatiemap. Gebruik daarom altijd een eigen submap.
    ${GetFileName} "$INSTDIR" $0
    ${If} $0 != "${APP_FILENAME}"
      StrCpy $1 "$INSTDIR" 1 -1
      ${If} $1 == "\"
        StrCpy $INSTDIR "$INSTDIR${APP_FILENAME}"
      ${Else}
        StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
      ${EndIf}
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "$(profileTitle)" "$(profileSubtitle)"
    nsDialogs::Create 1018
    Pop $0
    ${NSD_CreateLabel} 0 4u 100% 10u "$(profileName)"
    Pop $0
    ${NSD_CreateText} 0 17u 60% 13u "$ProfileName"
    Pop $ProfileNameInput
    ${NSD_SetTextLimit} $ProfileNameInput 40
    ${NSD_CreateLabel} 0 34u 100% 10u "$(profileHint)"
    Pop $0
    ${NSD_CreateLabel} 0 66u 100% 10u "$(profileFolder)"
    Pop $0
    ${NSD_CreateLabel} 0 78u 100% 20u "$INSTDIR"
    Pop $0
    ${NSD_SetFocus} $ProfileNameInput
    nsDialogs::Show
  FunctionEnd

  Function profilePageLeave
    ${NSD_GetText} $ProfileNameInput $ProfileName

    ${DirState} "$INSTDIR" $0
    ${If} $0 == 1
    ${AndIfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(folderInUse)$\r$\n$\r$\n$INSTDIR"
      Call backToFolderPage
      Abort
    ${EndIf}

    ClearErrors
    CreateDirectory "$INSTDIR"
    FileOpen $1 "$INSTDIR\.clipsense-write-test" w
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(folderDenied)$\r$\n$\r$\n$INSTDIR"
      Call backToFolderPage
      Abort
    ${EndIf}
    FileClose $1
    Delete "$INSTDIR\.clipsense-write-test"
    ; Verwijdert de map alleen als die leeg is.
    RMDir "$INSTDIR"
  FunctionEnd

  Function backToFolderPage
    SendMessage $HWNDPARENT 0x408 -1 0
  FunctionEnd
!macroend

; Geeft taal en naam door aan de app, die dit bestand bij de eerste start inleest.
!macro customInstall
  ${IfNot} ${Silent}
    CreateDirectory "$APPDATA\${PRODUCT_NAME}"
    FileOpen $0 "$APPDATA\${PRODUCT_NAME}\setup.txt" w
    ${If} $LANGUAGE == ${LANG_DUTCH}
      FileWriteUTF16LE $0 "nl$\r$\n"
    ${Else}
      FileWriteUTF16LE $0 "en$\r$\n"
    ${EndIf}
    FileWriteUTF16LE $0 "$ProfileName$\r$\n"
    FileClose $0
  ${EndIf}
!macroend
