# Decisões

Escolhas técnicas do Estúdio Desktop, com o motivo de cada uma. As perguntas de produto ainda abertas ficam no fim.

## Pilha

- **Tauri 2 (WebView2) + xterm.js 6 + portable-pty 0.9 (ConPTY).** Foi o ponto de partida sugerido na tarefa. Nenhuma outra pilha foi medida como melhor. O visualizador do BgDesk precisa de um navegador de verdade, e o WebView2 já vem no Windows 11, então o instalador não leva um Chromium próprio.
- **Duas webviews na mesma janela** (`tauri` com a feature `unstable`, `Window::add_child`): `ui`, local, com terminal e barra, e `bgdesk`, que carrega o visualizador como página de nível superior. Iframe não serve por causa da CSP do BgDesk (`frame-ancestors 'none'`).

## Terminal

- **conpty.dll e OpenConsole.exe atuais vêm junto com o app** (NuGet `Microsoft.Windows.Console.ConPTY` 1.25.261109001, licença MIT, em `src-tauri/conpty/`). O portable-pty carrega o `conpty.dll` que estiver ao lado do executável. Motivo: a documentação do pi (`docs/windows.md`) diz que o conhost embutido no Windows tem bugs que afetam o pi, como travar ao sair da tela cheia e mostrar lixo no prompt. O Windows Terminal resolve isso levando um conhost atual. Fazemos o mesmo, com uma versão próxima da do WT instalado (1.25).
- **`cmd.exe /c %USERPROFILE%\.local\bin\estudio.cmd`**, sem alteração, com `cwd` na pasta do projeto. É o mesmo caminho de quando se digita `estudio` num terminal.
- **Variáveis de ambiente:** `PI_HYPERLINKS=1` e `COLORTERM=truecolor`. No WT, o pi liga hyperlinks porque detecta `WT_SESSION`. O xterm.js também entende OSC 8, então usamos o ajuste documentado do pi em vez de fingir ser o WT. Cores em truecolor o pi já liga sozinho no Windows.
- **Visual copiado do Windows Terminal do usuário** (lido do `settings.json` dele): fonte Hack Nerd Font Mono 12 pt (16 px), esquema "Catppuccin Mocha Escuro", cursor em barra, histórico de 9001 linhas, respiro de 8 px. Os valores ficam fixos no código. Ler o JSON do WT a cada abertura seria mais frágil, porque é um arquivo de outro programa e pode ter comentários.
- **Teclado igual ao WT do usuário.** Ctrl+C copia quando há seleção e, sem seleção, vai para o pi. Ctrl+V e Ctrl+Shift+V colam pelo evento nativo de colar, com bracketed paste. Quando a área de transferência não tem texto (imagem, arquivos), o app manda o Ctrl+V cru para o próprio pi colar a imagem, que é o atalho `app.clipboard.pasteImage` dele. O botão direito copia ou cola, como no WT, e passa a ser do pi quando ele captura o mouse.
- **Renderizador WebGL do xterm** (com o DOM como reserva) e **Unicode 11** para as larguras dos caracteres. Os dois chegam mais perto do que o WT desenha (desenhos de caixa, emoji largo).
- **Escrita na PTY em ordem:** uma chamada por vez, juntando o que for digitado enquanto isso. A saída vem por `Channel` em bytes crus, sem JSON.

## Painel do BgDesk

- **O link vem de `bgdesk workplace --print`**, capturado em memória pela saída padrão, sem janela de console. A porta é lida do `%LOCALAPPDATA%\BgDesk\host.json` (`webPort`), com 47631 como padrão.
- **O token só existe na memória do processo Rust.** Ele vai direto para a webview `bgdesk` e nunca passa pela interface, por eventos, por logs, pelo `config.json` nem por mensagens de erro, que nunca incluem a saída do bgdesk. `ViewerLink` tem um `Debug` que esconde a URL.
- **A webview do painel é InPrivate** (`incognito(true)`). O cookie de sessão e o histórico, que contém o link `/?t=`, não vão para o disco.
- **A webview do painel não tem permissão de IPC.** A capability `ui` vale só para a webview `ui`. Além disso, todo comando confere `webview.label() == "ui"`. A navegação fica presa a `http://127.0.0.1:<porta>` e novas janelas são negadas.
- **Estados:** verificando, ligando, ao vivo, desligado e falhou. Um vigia testa a porta a cada 2 s. Se ela some, o app esconde o painel e mostra "O BgDesk está desligado" com o botão **Ligar o BgDesk**, que roda `workplace --print` e recarrega. Se o host volta por conta própria (por exemplo, quando um agente usa o BgDesk), o painel reconecta sozinho. Ao abrir o app com o BgDesk desligado, ele **não** é ligado automaticamente (veja a pergunta 2).
- **Ligar o host leva cerca de 36 s** (medido). Por isso o botão mostra um estado "Ligando…" com animação, e o tempo limite é de 120 s.
- **Foco:** criar, recarregar, mostrar ou esconder o painel e arrastar o divisor sempre devolvem o teclado ao terminal. Os botões da barra não pegam foco. Clicar dentro do visualizador dá o teclado a ele, porque é uma ação explícita (veja a pergunta 3).
- **Largura e visibilidade do painel** ficam em `%APPDATA%\br.estudio.desktop\config.json`, junto com a última pasta, sem token. Clique duplo no divisor volta à largura padrão (560 px).

## Pasta do projeto

- Ao abrir, o app usa a última pasta, se ela ainda existir. Se não, mostra a tela "Escolha a pasta do projeto". Para trocar de pasta, clique no caminho na barra. O app pede confirmação antes de encerrar a sessão atual. O seletor é o diálogo do sistema; nesta máquina, quem responde é o rustyfiles, que demora alguns segundos para abrir, então o botão mostra "Abrindo o seletor…".
- Quando o estúdio termina, o terminal mostra uma mensagem, e Enter reinicia na mesma pasta.

## Instalador

- NSIS, instalação por usuário (sem pedir administrador), em pt-BR. O instalador não embute o WebView2, porque o Windows 11 já tem.

## RAM

- Medição com `scripts/medir-ram.ps1`: soma a árvore de processos e separa o app (exe, WebView2, OpenConsole) do estúdio (cmd e tudo abaixo dele). Os números e a pergunta sobre a métrica estão no RELATORIO.md e na pergunta 1.
- Flags testadas no WebView2 que **não** ajudaram: `--disable-gpu` (o processo de GPU continua, o working set não muda), `--enable-features=NetworkServiceInProcess` (ignorada) e `--renderer-process-limit=1` com `--disable-site-isolation-trials` (as duas webviews continuam em renderers separados). `--in-process-gpu` faz o WebView2 falhar ao criar a webview (0x8007139F).
