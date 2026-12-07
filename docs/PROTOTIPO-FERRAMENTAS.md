# Protótipo: Ferramentas do projeto

A conversa do Pi fica onde está. No painel direito, as ferramentas seguem o modelo do OpenBot, uma por vez. **BgDesk** é a aba fixa. O botão **+**, à direita das abas, abre o menu de ferramentas: **BgDesk** e **Terminal**. A aba **Terminal** só aparece enquanto o terminal do projeto está aberto. Ao passar o mouse, o ícone dela vira **×**, que fecha o terminal e remove a aba. Com a aba focada, `Delete` faz o mesmo. Reaproveitamos o divisor e `Ctrl+Shift+B` para recolher e reabrir. Com o painel aberto, `F6` alterna entre o Pi e as abas de ferramentas. O tema é o mesmo do Estúdio.

## Terminal

- Ao selecionar **Terminal**, abrir um shell real a partir da pasta do projeto ativo. A ordem é a do Windows Terminal: PowerShell 7, se estiver instalado, depois Windows PowerShell e, por último, `cmd`. O perfil do usuário é carregado, com os mesmos aliases e prompt de um terminal comum. Se a pasta do projeto não existir mais, mostrar o erro, sem abrir em outro lugar.
- O cabeçalho mostra a **pasta atual** (`Projeto › subpasta`) e o estado: **Pronto**, **Rodando: node (vite)**, **Encerrado** ou **Liberado por falta de uso**. A pasta vem do aviso que o prompt emite (OSC 9;9, o mesmo do Windows Terminal), sem trocar o prompt do usuário.
- Um shell sob demanda por **projeto**, não por conversa. Trocar de chat, de projeto ou recolher o painel não fecha o shell. Fora da aba Terminal, ela mostra **Rodando** enquanto há um comando em andamento e **Terminou** quando ele acaba sem ninguém olhando.
- Fechar no **×** encerra o shell e libera a memória na hora. Só pergunta se há um comando rodando e diz qual. O painel volta ao BgDesk; **+ → Terminal** abre outro. No menu, Terminal aparece como “aberto” quando já existe e, nesse caso, só o mostra.
- **Memória**, como nos chats: um terminal fora de vista, sem comando rodando e sem uso por **5 minutos** é liberado sozinho. A saída continua na tela com o aviso; **Enter** ou **Reabrir** abre outro shell na última pasta (ou na raiz, se ela sumiu). Variáveis e histórico da sessão liberada se perdem, como num terminal novo. Um terminal à vista ou rodando algo (servidor, build, `npm install`) nunca é liberado.
- `exit` mantém a saída visível; **Enter** ou **Reabrir** inicia na pasta do projeto.
- Uso diário, como no Windows Terminal: `Ctrl+clique` abre links (ex.: `http://localhost:5173`). O botão direito copia a seleção ou, sem seleção, cola. `Ctrl+C` copia quando há seleção e, sem seleção, interrompe. `Ctrl+V` cola.
- O terminal é manual, separado do Pi, sem salvar a saída em disco. Fechar a aba do projeto ou a janela só pergunta quando há um comando rodando no terminal, como acontece com um chat ocupado. Aceitar encerra a árvore do shell; cancelar a preserva.

## BgDesk

- **BgDesk** continua sendo a primeira ferramenta e mantém as fontes visuais atuais, inclusive o navegador, e o fluxo nativo de controle. Um pedido de ajuda aparece nos avisos existentes, sem mover quem está usando o Terminal. Com o painel recolhido, a abertura automática continua voltando à ferramenta visual quando cabível.
- Durante o uso do visualizador nativo, voltar ao painel antes de abrir o Terminal; isso evita esconder uma captura de teclado ou deixar o agente esperando sem indicação.

## Como experimentar

Com o Pi do Estúdio já configurado, use a build de desenvolvimento em `src-tauri/target/debug/estudio-desktop.exe`. Para regenerá-la, rode `npm.cmd run tauri -- build --debug --no-bundle` na raiz. Isso não instala nem substitui o app atual.

Para experimentar sem usar as preferências e conversas do app instalado, abra o executável a partir de um PowerShell com um perfil separado:

```powershell
$env:ESTUDIO_DESKTOP_PERFIL = "$env:TEMP\estudio-prototipo\desktop"
$env:PI_CODING_AGENT_SESSION_DIR = "$env:TEMP\estudio-prototipo\conversas"
.\src-tauri\target\debug\estudio-desktop.exe
```

Abra uma pasta, selecione **Ferramentas → Terminal** e digite `(Get-Location).Path`.

## Verificação

**Primeira rodada.** 
Em uma janela isolada no BgDesk, o PowerShell iniciou em duas pastas de projeto com espaços. O PID, a subpasta e uma variável de Alfa foram preservados ao trocar de chat, projeto e ferramenta e ao recolher o painel. Foram verificados o acesso por teclado, `Ctrl+C`, `exit`/ **Reabrir** e os avisos de fechamento da aba e da janela. Redimensionar funciona, mas prompts antigos muito longos podem ficar com quebras irregulares no histórico; o próximo prompt volta a acompanhar a largura.

A volta à aba BgDesk foi conferida, mas não o fluxo com uma fonte ao vivo e um pedido de ajuda, nem o fallback para `cmd`. Fora deste recorte: mais ferramentas, múltiplos shells no mesmo projeto, escolha do shell e restauração entre reinícios.
