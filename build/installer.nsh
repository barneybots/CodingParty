; Página extra do instalador: escolher os modelos de imagem (opcional). A escolha vai para o
; registro (HKCU\Software\SpacePart) e o CodingParty baixa o ComfyUI e os modelos na primeira vez
; que abre, com o andamento na tela (ver src/main/comfy-setup.ts). Instalação silenciosa (/S,
; como nas atualizações) pula a página e não muda nada.

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh

  Var SpImgDialog
  Var SpImgAnime
  Var SpImgReal
  Var SpImgAnimeState
  Var SpImgRealState
  Var SpToolsDialog
  Var SpToolsBox
  Var SpToolsState

  ; As funções ficam dentro do gancho: ele entra depois da interface do instalador (MUI),
  ; onde o MUI_HEADER_TEXT já existe
  !macro customPageAfterChangeDir
    Page custom SpacePartImagensPage SpacePartImagensPageLeave
    Page custom SpacePartFerramentasPage SpacePartFerramentasPageLeave

  Function SpacePartImagensPage
    !insertmacro MUI_HEADER_TEXT "Geração de imagens" "Escolha os modelos para gerar imagens (opcional)"
    nsDialogs::Create 1018
    Pop $SpImgDialog
    ${If} $SpImgDialog == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 40u "O CodingParty gera imagens com o ComfyUI, que roda no seu computador. Os modelos marcados são baixados na primeira vez que o app abrir, junto com o ComfyUI (uns 2 GB), direto das páginas oficiais. Dá para instalar depois em Configurações → Imagens."
    Pop $0
    ${NSD_CreateCheckbox} 0 48u 100% 12u "Modelo anime: MeinaMix V10, de Meina (3,5 GB)"
    Pop $SpImgAnime
    ${NSD_CreateCheckbox} 0 64u 100% 12u "Modelo realista: AbsoluteReality 1.8.1, de Lykon (2,1 GB)"
    Pop $SpImgReal
    ${NSD_CreateLabel} 0 88u 100% 12u "Os agentes escolhem o modelo certo para cada pedido (anime ou foto)."
    Pop $0
    ${NSD_CreateLabel} 0 -14u 100% 12u "CodingParty · criado por Barney'Dev · lowrender.xyz"
    Pop $0
    ${NSD_SetState} $SpImgAnime $SpImgAnimeState
    ${NSD_SetState} $SpImgReal $SpImgRealState
    nsDialogs::Show
  FunctionEnd

  Function SpacePartImagensPageLeave
    ${NSD_GetState} $SpImgAnime $SpImgAnimeState
    ${NSD_GetState} $SpImgReal $SpImgRealState
  FunctionEnd

  ; Ferramentas dos agentes: marcada (o padrão), o app confere no primeiro início se o Node.js e o
  ; Git já existem e instala só o que faltar (ver src/main/setup-runner.ts, takeToolsPending)
  Function SpacePartFerramentasPage
    !insertmacro MUI_HEADER_TEXT "Ferramentas dos agentes" "Node.js e Git, se ainda não estiverem neste computador"
    nsDialogs::Create 1018
    Pop $SpToolsDialog
    ${If} $SpToolsDialog == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 44u "Vários agentes precisam de duas ferramentas gratuitas: o Node.js (Codex, OpenCode, Freebuff, ZCode, Kilo e Qwen Code) e o Git (Claude Code). Na primeira vez que abrir, o CodingParty confere se elas já estão aqui e instala só o que faltar, direto das páginas oficiais."
    Pop $0
    ${NSD_CreateCheckbox} 0 52u 100% 12u "Instalar o Node.js e o Git se faltarem (recomendado)"
    Pop $SpToolsBox
    ${NSD_CreateLabel} 0 72u 100% 24u "O Windows vai pedir permissão de administrador para cada uma. Se as duas já estiverem instaladas, nada é baixado."
    Pop $0
    ${NSD_CreateLabel} 0 -14u 100% 12u "CodingParty · criado por Barney'Dev · lowrender.xyz"
    Pop $0
    ${If} $SpToolsState == ""
      StrCpy $SpToolsState ${BST_CHECKED}
    ${EndIf}
    ${NSD_SetState} $SpToolsBox $SpToolsState
    nsDialogs::Show
  FunctionEnd

  Function SpacePartFerramentasPageLeave
    ${NSD_GetState} $SpToolsBox $SpToolsState
  FunctionEnd
  !macroend

  ; Grava a escolha só quando a instalação acontece de fato
  !macro customInstall
    ${If} $SpImgAnimeState == ${BST_CHECKED}
      WriteRegStr HKCU "Software\SpacePart" "ImagensAnime" "1"
    ${EndIf}
    ${If} $SpImgRealState == ${BST_CHECKED}
      WriteRegStr HKCU "Software\SpacePart" "ImagensRealista" "1"
    ${EndIf}
    ${If} $SpToolsState == ${BST_CHECKED}
      WriteRegStr HKCU "Software\SpacePart" "FerramentasAgentes" "1"
    ${EndIf}
    ; O Windows guarda os ícones dos atalhos num cache: sem isto, quem atualiza continua vendo
    ; o ícone antigo na barra de tarefas e na área de trabalho até reiniciar o computador
    nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
    Pop $0
  !macroend
!endif
