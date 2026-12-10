# Decisões

Escolhas técnicas do Estúdio Desktop, com o motivo de cada uma. As decisões de produto respondidas estão em "Decisões de produto", no fim.

## Pilha

- **Tauri 2 (WebView2) + xterm.js 6 + portable-pty 0.9 (ConPTY).** Foi o ponto de partida sugerido na tarefa. Nenhuma outra pilha foi medida como melhor. O visualizador do BgDesk precisa de um navegador de verdade, e o WebView2 já vem no Windows 11, então o instalador não leva um Chromium próprio.
- **Uma webview no uso normal, duas no controle** (`tauri` com a feature `unstable`, `Window::add_child`):
  - `ui`, local, tem o terminal, a barra e o painel com a tela ao vivo.
  - `bgdesk` carrega o visualizador original do BgDesk como página de nível superior, só enquanto o usuário assume o controle ou responde a um pedido de ajuda. Iframe não serve por causa da CSP do BgDesk (`frame-ancestors 'none'`).

## Terminal

- **conpty.dll e OpenConsole.exe atuais vêm junto com o app** (NuGet `Microsoft.Windows.Console.ConPTY` 1.25.261109001, licença MIT, em `src-tauri/conpty/`). O portable-pty carrega o `conpty.dll` que estiver ao lado do executável. Motivo: a documentação do pi (`docs/windows.md`) diz que o conhost embutido no Windows tem bugs que afetam o pi, como travar ao sair da tela cheia e mostrar lixo no prompt. O Windows Terminal resolve isso levando um conhost atual. Fazemos o mesmo, com uma versão próxima da do WT instalado (1.25).
- **`%SystemRoot%\System32\cmd.exe /c %USERPROFILE%\.local\bin\estudio.cmd`**, sem alteração, com `cwd` na pasta do projeto. É o mesmo caminho de quando se digita `estudio` num terminal. O cmd.exe é chamado pelo caminho absoluto, nunca pelo PATH, e o app recusa `USERPROFILE` ou `LOCALAPPDATA` relativos, para que um `.local\bin\estudio.cmd` dentro de um repositório nunca seja executado no lugar do real.
- **Variáveis de ambiente:** `PI_HYPERLINKS=1` e `COLORTERM=truecolor`. No WT, o pi liga hyperlinks porque detecta `WT_SESSION`. O xterm.js também entende OSC 8, então usamos o ajuste documentado do pi em vez de fingir ser o WT. Cores em truecolor o pi já liga sozinho no Windows.
- **Visual copiado do Windows Terminal do usuário** (lido do `settings.json` dele): fonte Hack Nerd Font Mono 12 pt (16 px), esquema "Catppuccin Mocha Escuro", cursor em barra, histórico de 9001 linhas, respiro de 8 px. Os valores ficam fixos no código. Ler o JSON do WT a cada abertura seria mais frágil, porque é um arquivo de outro programa e pode ter comentários.
- **Teclado igual ao WT do usuário.** Ctrl+C copia quando há seleção e, sem seleção, vai para o pi. Ctrl+V e Ctrl+Shift+V colam pelo evento nativo de colar, com bracketed paste. Quando a área de transferência não tem texto (imagem, arquivos), o app manda o Ctrl+V cru para o próprio pi colar a imagem, que é o atalho `app.clipboard.pasteImage` dele. O botão direito copia ou cola, como no WT, e passa a ser do pi quando ele captura o mouse.
- **Renderizador WebGL do xterm** (com o DOM como reserva) e **Unicode 11** para as larguras dos caracteres. Os dois chegam mais perto do que o WT desenha (desenhos de caixa, emoji largo).
- **Escrita na PTY em ordem:** uma chamada por vez, juntando o que for digitado enquanto isso. A saída vem por `Channel` em bytes crus, sem JSON, agrupada por até 4 ms no Rust para reduzir idas ao IPC.
- **A geração da sessão nasce na interface.** Cada `pty_start` leva um número criado no JS, e a saída e o aviso de fim de sessões antigas são descartados. Isso elimina a corrida em que, ao trocar de pasta, o fim da sessão velha marcava a nova como encerrada.
- **O redimensionamento da PTY espera 80 ms** e, durante o arrasto do divisor, o terminal só é reajustado no fim. Cada redimensionamento faz o pi redesenhar a tela inteira.
- `pty_start` e `pty_write` são assíncronos, e a sessão antiga é encerrada numa thread separada: uma colagem grande ou um ConPTY lento não congelam a janela.

## Painel da sessão

O painel mostra **a tela que o agente desta sessão está usando agora**: o navegador do Playwright ou a camada do BgDesk desta sessão. A análise com as skills, as medições e as opções estão em [docs/PAINEL.md](docs/PAINEL.md). As decisões de produto 6 a 8, no fim, definem o comportamento.

### De onde vêm as fontes

- **A camada desta sessão é achada pela chave, nunca pelo nome.** O BgDesk dá a toda sessão do estúdio o nome "pi" (o `clientInfo.name`) e às vezes nome nenhum, numa camada criada por `ask_user`. A chave `agent-xxxxxxxx` é sorteada por cada processo `bgdesk.exe mcp` e só existe na memória dele e no BgDesk.
- **Como o app acha a chave** (`procs.rs`):
  1. Percorre a árvore de processos a partir do `cmd.exe` da sessão. Um filho só conta se nasceu depois do pai, o que protege contra PID reaproveitado.
  2. Fica só com os `bgdesk.exe` cuja linha de comando, lida com `CommandLineToArgvW`, é exatamente `<bgdesk.exe instalado> mcp`.
  3. Lê, só para leitura, a memória privada de cada um, procurando `agent-` + 8 hexadecimais em UTF-16.
  4. Aceita **exatamente uma chave por processo**. Se achar mais de uma, o caso é ambíguo e nada é mostrado. Se não achar nenhuma, o painel diz "Não consegui identificar a camada do BgDesk desta sessão".
  5. Guarda o resultado em cache por PID e hora de criação, e o pedaço lido é zerado depois.
  6. Os números medidos: uma chave por processo, sempre batendo com uma camada viva; 39–53 ms por processo.
  - Não existe outro caminho determinístico sem mudar o BgDesk: `/api/state` não traz PID, e o pipe do agente não é exposto.
  - O `bgdesk call` sem `layer` rodado pelo agente via bash usa a camada fixa `main` e é ignorado. A `main` não tem dono e fica viva até `bgdesk down`: é a "Agent 2" das capturas.
- **Camadas de subagentes contam como desta sessão:** cada subagente é um pi filho, com o seu próprio `bgdesk.exe mcp`.
- **Áreas nomeadas pelo projeto também contam (2026-12-06).** Um projeto pode rodar o próprio trabalho numa área do BgDesk pela linha de comando, com `bgdesk call <op> {"layer":"coleta",...}`. Foi o caso do projeto-de-coleta, que rodava a coleta na área "coleta" enquanto o painel dizia "Nada visual agora".
  - Quando um `bgdesk.exe call` com `layer` descende da sessão de uma aba, a área entra no painel dela como "Área de trabalho · coleta". Ela fica ali enquanto existir no BgDesk (com 15 s de folga para nascer) e sai quando a sessão acaba ou o BgDesk desliga. A `main` e as chaves `agent-` continuam de fora.
  - Os `bgdesk call` filhos do host do BgDesk ficam de fora, mesmo sendo da mesma área: são do programa que roda na área, não da aba. A área entra pelo `launch` (ou outra chamada) que a própria sessão fez.
  - Como é achada: a chamada dura ~200 ms, e a volta do painel é de 1 s. Uma thread (`painel-areas`) pega a cada 50 ms só a lista de PIDs (`EnumProcesses`) e olha os processos novos. A cadeia de pais sobe por `NtQueryInformationProcess`, sem foto da máquina, e para no host do BgDesk.
  - Custo medido, com ~560 processos: `EnumProcesses` + ordenação levam 67 µs no release (307 µs no debug). A thread só roda com uma sessão aberta e o BgDesk ligado.
  - Descartado: **amostrar com a foto completa** (`CreateToolhelp32Snapshot`), que leva 16–19 ms. A cada 100 ms, seriam ~19% de um núcleo.
  - Descartado: **um Job Object por aba**, que avisa cada processo novo sem espiar. O node põe cada filho num Job da libuv, com `BREAKAWAY_OK` e `SILENT_BREAKAWAY_OK`, e o bash do Git cria os programas com `CREATE_BREAKAWAY_FROM_JOB`. Medido:
    - Com `BREAKAWAY_OK` no nosso Job, os programas saíam dele também e o aviso não vinha.
    - Sem `BREAKAWAY_OK`, um processo cujo Job mais interno fosse o nosso receberia "Acesso negado" ao pedir breakaway. Antes ele rodava sem Job nenhum.
    - Pior: o host do BgDesk, que usa Jobs, nasceria preso no nosso Job quando o `bgdesk.exe mcp` de uma aba o ligasse. Não dá para testar isso sem `bgdesk down`.
- **`host.json` pronto pode dizer `logged-in` (2026-12-06).** Com as sessões filhas do Windows ligadas (`childSessionsEnabled`), o host fica em `logged-in`, não em `connected`. Os estados que o BgDesk instalado conhece são `connecting`, `connected`, `logged-in` e `disconnected`. O `host_up` só aceitava `connected`, então o painel achava o BgDesk desligado e não mostrava camada nenhuma, nem a do agente. Agora aceita os dois.
- **BgDesk ao vivo sem webview** (`fontes.rs`):
  - O Rust conecta ao `/ws` como cliente nativo, com o cookie e o `Origin` da própria porta, e pede `watch` só da camada assistida, no modo `focus`.
  - O `/ws` manda a lista de camadas (estado, `doing`, `last`, `help`) e um quadro só quando a imagem muda.
  - O token continua só na memória do Rust, no cabeçalho do `/ws`.
- **O app nunca liga o BgDesk.** `workplace --print` liga o host se ele estiver desligado. Por isso o app só o chama quando `host.json` diz `connected`, o PID dele é um `bgdeskw.exe` vivo e a porta responde (`bgdesk::host_up`). O token guardado é apagado quando o host cai. Ele só é pedido de novo depois de um 401/403 no `/ws`, com espera crescente de 5 a 60 s.
- **Playwright ao vivo** (decisão 8):
  - O app define `PLAYWRIGHT_MCP_CONFIG` nas sessões que ele abre. A config, em `%APPDATA%\br.estudio.desktop\playwright-mcp.json`, só acrescenta `--remote-debugging-port=0`.
  - O Playwright MCP 0.0.86 mescla config < variáveis < argumentos, então `--headless --isolated` do `mcp.json` continuam valendo. O `mcp.json` e o `.pi-estudio` não mudam.
  - O app procura os `chrome.exe`/`msedge.exe` descendentes da sessão sem `--type=` e com a porta, e lê a porta do `DevToolsActivePort` na pasta de perfil. Só aceita pasta local: um caminho de rede faria o app acessar outra máquina.
  - Pega a página que o agente está usando em `/json/list`. Ela fica a mesma enquanto existir e só troca se outra página vier primeiro por duas voltas seguidas.
  - Os quadros vêm de `Page.startScreencast`, por um segundo cliente CDP.
- **A porta de depuração só é aberta se o Playwright do estúdio usar `--isolated`**, lido no `mcp.json` do `.pi-estudio`, só leitura. Num perfil persistente, ela exporia os logins guardados.
  - Se a variável já existir no ambiente, ou se faltar o `--isolated`, o painel diz por que o navegador não aparece.
  - **Risco aceito na decisão 8, dito com precisão:** enquanto o navegador do agente está aberto, qualquer programa local, de qualquer usuário desta máquina, pode comandá-lo pela porta. Isso inclui páginas em que o agente fez login durante a sessão. O perfil é temporário e some com o navegador.
- **Navegador só para assistir:** nenhum clique do usuário vai para o navegador do agente. Uma ação humana mudaria a página entre o snapshot e a ação seguinte do agente.

### Quadros e memória

- **Um quadro por vez a caminho da interface, no máximo 8 por segundo.**
  - Quadros intermediários são descartados, e o mais novo espera.
  - Um marcapasso de 40 ms entrega o que espera, então a última imagem nunca se perde.
  - A interface confirma cada quadro desenhado com `panel_frame_done`.
  - O screencast do Chrome manda todos os quadros (`everyNthFrame: 1`). Com 2, uma página parada, que só gera um quadro, nunca aparecia.
- **Os quadros chegam por memória compartilhada do WebView2** (`ICoreWebView2Environment12::CreateSharedBuffer` e `ICoreWebView2_17::PostSharedBufferToScript`). Eles não passam pela busca HTTP do IPC do Tauri, em que cada quadro grande era uma requisição e a memória dos processos *browser* e de rede do WebView2 crescia a cada uma (medido, ver RAM). O `Channel` fica como reserva para um runtime sem `SharedBuffer`.
- **Canvas 2D na CPU** (`willReadFrequently`). Medido com quadros contínuos, o processo de GPU do WebView2 ficou com 127 MB nessa opção, contra 376 MB com `bitmaprenderer`, 378 MB com o canvas acelerado e 462 MB com `<img>`.
- **O último quadro de cada fonte fica guardado no Rust.** A área de trabalho só manda quadro quando muda, então, ao voltar a assistir uma tela parada, a imagem aparece na hora em vez de "Aguardando a imagem…".
- **Quadros só quando há quem veja:** painel visível, janela não minimizada (`visibilitychange`), visualizador fechado e sem arrasto do divisor em andamento.

### Abrir, fechar e controlar

- **Abre sozinho** quando aparece uma fonte desta sessão (decisão 6).
- **Nunca fecha sozinho.**
- Se o usuário esconder o painel, só um pedido de ajuda o reabre, até a próxima sessão.
- Abrir sozinho não tira o teclado do terminal.
- **"Assumir o controle" e o pedido de ajuda abrem o visualizador original** (decisão 7):
  - Ele abre já em `#/layer/<chave>`, numa webview InPrivate criada só nessa hora. A página do BgDesk é em inglês, então a barra de controle explica o segundo passo ("Take over", "Hand back").
  - O visualizador **fecha sozinho** quando o usuário devolve (estado `user` e depois outro), quando o pedido some sem ele assumir, quando a camada deixa de ser desta sessão ou quando o BgDesk desliga.
  - Com o controle na mão, o botão da barra vira "Devolver ao agente". Fechar a página devolve a camada (o BgDesk registra "the page closed").
- **Trava na camada** (`panel_native::on_source_changed`):
  - Só a primeira carga pode ter `/?t=`, que o servidor troca por cookie. Depois, só `/`, sem query e com a âncora da camada.
  - O "voltar", o Esc ou uma âncora apagada levam de volta à camada, com no máximo um redirecionamento a cada 400 ms. Com a camada sumindo, a trava não redireciona, e o ciclo fecha o visualizador.
  - É uma **barreira de interface**: a página do BgDesk tem o cookie e os dados de todas as camadas. A trava impede que a grade com outras sessões fique na tela.
- **O visualizador nunca fica órfão.** Cada abertura tem um id. Se o controle mudou enquanto abria, por troca de sessão ou pedido dispensado, ele é fechado. Visualizador aberto sem controle também é fechado no ciclo seguinte.
- **"Ver todas as camadas do BgDesk"**, discreto, no estado vazio e só com o BgDesk ligado: a saída para quando a chave não é achada.

### Concorrência

- **Duas travas.**
  - `public`, curta, guarda o retrato, o controle e a raiz da sessão. É usada pelos comandos e pelo gancho da âncora, que roda na thread principal.
  - `work` é só da thread do painel, que faz a E/S lenta (memória de processos, HTTP do DevTools com prazo total de 800 ms, `print_link`, conexão) sem segurar `public`.
  - Os comandos `panel_*` são assíncronos.
- **Geração da sessão nos retratos:** a interface descarta retratos de uma sessão anterior que cheguem durante a troca de pasta, e o controle é zerado em toda sessão nova.
- **Sem `/ws` por mais de 5 s,** a lista de camadas guardada é descartada: nada de mostrar um estado velho como se estivesse ao vivo.

### Visualizador, token e foco (continuam da tarefa anterior)

- **O token só existe na memória do processo Rust.** Ele vai direto para a webview `bgdesk` e para o cabeçalho do `/ws`, e nunca passa pela interface, por eventos, por logs, pelo `config.json` nem por mensagens de erro, que nunca incluem a saída do bgdesk. `ViewerLink` tem um `Debug` que esconde a URL.
- **A webview do visualizador é InPrivate** (`incognito(true)`). O cookie de sessão e o histórico, que contém o link `/?t=`, não vão para o disco.
- **A webview do visualizador não tem permissão de IPC.** São três barreiras:
  1. O ACL do app (`build.rs` com `AppManifest::commands`) exige permissão explícita para cada comando, e só a capability `ui`, que vale apenas para a webview `ui`, tem essas permissões.
  2. O Tauri 2.13 nega IPC a origens remotas sem a opção `remote` na capability. A dependência está fixada em `2.13`.
  3. Todo comando confere `webview.label() == "ui"`.
- **Filtros no visualizador:** a navegação fica presa a `http://127.0.0.1:<porta>`, e o `on_page_load` fecha o visualizador se a página sair de lá. Novas janelas e downloads são negados, as ferramentas de desenvolvedor e os atalhos do navegador ficam desligados.
- **Filtros na `ui`:** a navegação fica presa a `tauri.localhost` e os atalhos do navegador (F5, Ctrl+R, Ctrl+P) ficam desligados. A CSP inclui `object-src`, `base-uri`, `form-action` e `frame-src 'none'`.
- **`open_url`** só abre `http(s)` que não seja local. Um link do visualizador, com token, impresso no terminal não vai parar no histórico do navegador padrão. O destino dos links aparece numa dica antes do Ctrl+clique.
- **Foco:** abrir o visualizador (mesmo sozinho, num pedido de ajuda), mostrar ou esconder o painel e arrastar o divisor sempre devolvem o teclado ao terminal. Os botões da barra não pegam foco. Clicar dentro do visualizador dá o teclado a ele, porque é uma ação explícita (decisão 3). Os botões do painel também não pegam foco. O app nunca puxa o foco de outro programa: só devolve o teclado ao terminal se a janela já estiver em primeiro plano.
- **Ctrl+Shift+B com o foco no visualizador** funciona por um gancho nativo do WebView2 (`AcceleratorKeyPressed` do controller, em `panel_native.rs`). Nada é injetado na página do BgDesk, como pedia a decisão 3.
- **Painel escondido com o visualizador aberto:** o WebView2 dele recebe `MemoryUsageTargetLevel = Low` e volta ao normal quando o painel reaparece.
- **Largura e visibilidade do painel** ficam em `%APPDATA%\br.estudio.desktop\config.json`, junto com a última pasta, sem token. Clique duplo no divisor volta à largura padrão (560 px).
- A CSP da `ui` aceita imagens `blob:`; os quadros são desenhados num canvas.

### Teste

- **Perfil de teste:** com `ESTUDIO_DESKTOP_PERFIL` (caminho absoluto), as preferências e o perfil do WebView2 ficam nessa pasta. Assim o exe de release roda ao lado do app instalado, em uso, sem dividir o processo do WebView2 nem o `config.json` com ele.
- **O BgDesk instalado (1.0.0, `e2773e7`) foi conferido contra o repositório baixado:** os arquivos da página são idênticos, e as rotas e operações usadas estão na DLL.

## Abas de projeto

A análise, as medições e o desenho estão em [docs/ABAS.md](docs/ABAS.md). As respostas do Jean às perguntas de produto estão nas decisões 9 a 12, no fim. Os resultados dos testes estão no [RELATORIO.md](RELATORIO.md).

### Estado da sessão de cada aba

- **O estado do agente vem do próprio pi, pelo OSC 7501** (Program Status, documentado no `docs/terminal-setup.md` do pi): `working`, `blocked`, `done`, `error` e `idle`.
  - O app define `PI_PROGRAM_STATUS=1` nas sessões que abre, o mesmo tipo de ajuste documentado de `PI_HYPERLINKS=1`.
  - Medido no pi 1.8.0: `idle` chega 0,7–0,9 s depois de abrir, e `working` chega 9 ms depois do Enter.
  - **A leitura é feita no Rust, no fluxo da PTY** (thread `pty-send`), e não no xterm. Assim ela não depende de o terminal da aba existir, nem de ele estar visível ou ter sido descartado.
  - Ler a tela ou a CPU do processo seria adivinhar.
  - Os relatórios não têm autenticação. Um texto impresso pelo agente não consegue forjá-los, porque o pi tira os caracteres de controle (ESC incluído) da saída das ferramentas (`sanitizeBinaryOutput`). O risco que sobra é uma aba ser solta enquanto trabalha, e por isso as outras condições de "ocupada" continuam valendo sozinhas.
- **O id da sessão vem do OSC 7577** (Program Resume): o app define `OSC7577_TOKEN` com 32 bytes aleatórios por sessão. O que o app faz com o relatório:
  - confere o `mac` (`sha256(corpo + ":" + token)`, lido no código do pi);
  - confere se o `pid` do relatório é o pi da árvore da aba;
  - **guarda só o id da sessão**, validado como UUID. O `argv` do relatório nunca é executado.
  - O pi apaga o token do próprio ambiente ao ler (`takeProgramResumeToken`), então os comandos que o agente roda não o veem e não conseguem forjar o relatório.
  - Uso do id (decisão de produto 12): aba solta, restaurada ou que caiu volta com `estudio.cmd --session <id>`. O id fica no `config.json`, junto com a pasta da aba.
- **"Ocupada"** tem cinco condições:
  1. o pi está em `working` ou `blocked`;
  2. o estúdio está abrindo, antes do primeiro relatório;
  3. há uma fonte do painel na árvore da aba, ou o visualizador está aberto para ela;
  4. há texto digitado e não enviado;
  5. há um processo fora do conjunto conhecido na árvore.
  - Detalhes e motivos em docs/ABAS.md, seção 4.
  - O texto não enviado é rastreado pelo que a aba manda para a PTY. Enter, Ctrl+C e a passagem a `working` zeram a marca. A regra é conservadora de propósito: um erro só adia a soltura.
  - Tudo o que começa com ESC é ignorado nessa conta, menos a colagem. As respostas do terminal às consultas do pi (cor de fundo por OSC 11, atributos do terminal) passam pelo mesmo `onData` que o teclado. No primeiro teste, elas marcaram as abas como "texto não enviado" sem ninguém digitar. As setas e o Alt+tecla também começam com ESC e não são texto.

### Soltar a aba (copiado do OhMyGame)

- **O relógio é de 10 min** (`native-session.js`, `IDLE_PROCESS_MS`): enquanto a aba está ativa ou ocupada, `lastUsed = agora`. A varredura é a cada 10 s, e não a cada 60 s, para a soltura não atrasar até 1 min.
- **Uma aba de fundo ociosa no máximo** (`preview.js`, `MAX_UNUSED_PREVIEWS = 1` e `collectIdle`). Cada aba guarda `idleSince`, a hora em que deixou de estar ativa ou ocupada. Ao sair de uma aba e a cada 10 s, se houver mais de uma aba de fundo ociosa com o estúdio rodando, a de `idleSince` mais antigo é solta. A aba ativa e as ocupadas nunca contam.
- **A aba ativa nunca é solta**, nem com a janela minimizada. Soltá-la trocaria a tela debaixo dos olhos do Jean, e a regra da tarefa já a exclui das ociosas.
- **Ao soltar, o terminal da aba é descartado.** Uma aba viva custa cerca de 1,3 MB de JS e 0,13 MB de linhas com o pi (que usa a tela alternativa). Com o histórico normal cheio, seriam até 14,5 MB a 140 colunas.
  - Manter o terminal não serviria para nada: ao reabrir, o pi entra na tela alternativa e redesenha tudo.
  - Os quadros guardados no Rust e o estado do painel da aba também saem.
- **Cada aba viva tem o seu renderizador WebGL, criado uma vez.** O primeiro desenho dava WebGL só à aba ativa, descartando e recriando o addon a cada troca. Medido no exe de release, isso vazava: o Chromium não devolve na hora o contexto descartado. Em 10 trocas, o processo de GPU foi de 214 para 366 MB de commit e o renderer de 51 para 95 MB.
  - Agora o contexto de cada aba vive enquanto ela vive. Medido: a GPU foi de 137 para 157 MB com o segundo contexto e ficou em 157 depois de 20 trocas.
  - Ao soltar ou fechar uma aba, o contexto é devolvido na hora com `WEBGL_lose_context`, antes de descartar o terminal. Medido: depois de 5 ciclos de soltar e reabrir, a GPU baixou para 118 MB.
  - Os contextos vivos são poucos, porque abas soltas não têm terminal: a ativa, as ocupadas e no máximo uma ociosa.
  - Um terminal escondido continua recebendo a saída; o xterm só deixa de desenhar.

### Encerrar a árvore

- **Fechar uma aba:** solta a sessão da PTY (fecha o pseudoconsole, que manda `CTRL_CLOSE` aos clientes, e encerra o `cmd.exe`), espera até 3 s e encerra os descendentes que sobraram. É o `taskkill /t` → 3 s → `/t /f` do OhMyGame (`process-lifecycle.js`).
  - Os descendentes são fotografados antes de fechar e conferidos pelo PID, pela hora de criação e pelo nome do executável. É a identidade de `process-recovery.js`, que impede matar um PID reaproveitado.
  - **O `bgdeskw.exe` nunca é encerrado**, mesmo sendo descendente. Ele pode ter nascido dentro da aba (o `bgdesk.dll` liga o host com `Process.Start`), e leva as camadas de todas as sessões.
- **Job Object com `KILL_ON_JOB_CLOSE`: descartado.** Dois motivos:
  - Se uma aba ligar o BgDesk, o host entra no job dela. Fechar a aba, ou um crash do app, mataria o BgDesk e as camadas de todas as sessões. Não há como tirar um processo de um job, e o `BREAKAWAY` dependeria do BgDesk criar o host com `CREATE_BREAKAWAY_FROM_JOB`.
  - Medido sem job, com o app morto à força: a árvore inteira terminou em menos de 8 s, inclusive com o Chromium aberto (18 processos). O job não traria ganho.
  - O teste vai ser repetido com o exe do app.
- **Limite de quedas** (`extension-hosts.js`, 3 em 5 min).
  - Conta como queda: o estúdio terminar sem pedido do app com código diferente de 0, ou terminar antes do primeiro relatório do pi. O `/quit` e o Ctrl+D saem com 0 e não contam.
  - **Uma queda reabre sozinha a mesma conversa** (`--session <id>`), 1 s depois, como o OhMyGame relança o host de extensões. Sem isso, o limite nunca dispararia: no primeiro desenho, nada relançava sozinho depois de uma queda.
  - Na terceira queda em 5 min, a aba para, fica com o "×" vermelho e mostra o cartão "O estúdio desta aba caiu", com "Tentar de novo" e "Fechar a aba". O clique (ou Enter no terminal) zera a contagem, como religar o plugin.
  - Antes da mensagem, o terminal sai da tela alternativa: o pi pode ter morrido dentro dela, e a mensagem saía cortada por cima da última tela dele.

### Painel, janela e ciclo

- **Um ciclo e uma conexão para todas as abas.** A thread do painel faz uma foto dos processos por volta e calcula os descendentes de cada raiz. Há uma conexão `/ws` com o BgDesk, pedindo `watch` só da camada da aba ativa, e no máximo um screencast, o da fonte assistida.
  - As fontes das abas de fundo continuam sendo calculadas: é delas que vêm os sinais "teste visual" e "precisa de você" e a condição de "ocupada".
  - Os retratos vão para a interface com o id da aba.
  - O visualizador do BgDesk (controle ou pedido de ajuda) é da aba ativa: trocar de aba o fecha. O pedido continua no painel daquela aba, com "Abrir o pedido".
  - Uma tela que aparece numa aba de fundo fica anotada, e o painel abre quando a aba vier para a frente, como se o teste começasse agora. A trava "o usuário fechou o painel" vale por aba. Um pedido de ajuda de uma aba de fundo abre o visualizador quando ela vier para a frente.
- **Janela minimizada:** o WebView2 informa `document.hidden`; medido, o `visibilitychange` dispara ao minimizar e ao restaurar. O `updateWatch()` já usa isso.
- **Janela escondida:** `SW_HIDE` não muda o `visibilityState` (medido). O wry não mexe no `IsVisible` do controller.
  - O `is_visible()` do Tauri também não serve: ele lê uma marca interna, que não muda quando a janela é escondida por fora. Medido: os quadros continuaram, 47 em 6 s.
  - Então o Rust pergunta ao Windows, com `IsWindowVisible` e `IsIconic` no HWND da janela, e corta os quadros. Medido: 0 quadros com a janela escondida, e os quadros voltaram sozinhos ao mostrar.
- **Ciclo com a janela minimizada ou escondida: a volta completa é a cada 60 s**, e não a cada 1 s. É o que o renderer do OhMyGame faz: só atualiza ao ficar visível, e no máximo a cada 60 s.
  - A visibilidade é conferida a cada segundo, uma chamada ao Windows, e a volta completa roda na hora em que a janela reaparece. Sem isso, ao mostrar a janela escondida os quadros demoravam até 60 s para voltar, porque esconder não dispara o `visibilitychange`.
  - Ao restaurar uma janela minimizada, o `visibilitychange` também acorda o ciclo (`panel_wake`).
  - A soltura e o estado do pi não dependem desse ciclo.

### Abrir, lembrar e retomar

- **Uma aba por pasta.** Abrir de novo um projeto já aberto vai para a aba dele. Duas abas na mesma pasta pegariam a mesma conversa com `-c`, e dois pi gravariam no mesmo `.jsonl`.
- **Estúdio fora do app na mesma pasta:** o app não detecta. O `-c` pode pegar a conversa que um estúdio do Windows Terminal está usando. A pergunta 4 reduz o caso às aberturas novas.
- **Recentes no `config.json`:** até 10 pastas, com a hora da última abertura. O título não é guardado: é lido na hora de mostrar, com 64 KB do começo e 64 KB do fim do `.jsonl` mais recente da pasta, como o `conversation-cache.js` (as conversas reais chegam a 26 MB).
  - O nome vem do `session_info` mais recente no fim do arquivo; sem nome, vale a primeira mensagem do usuário, no começo.
  - A pasta de sessões é calculada como o pi faz (`--<caminho com / \ : trocados por ->--`), só para leitura.
  - O `lastFolder` atual vira o primeiro recente.
- **Atalhos:** Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Shift+T e Ctrl+Shift+W, iguais aos do Windows Terminal. Conferi a tabela de atalhos do pi: o Ctrl+W e o Ctrl+T são dele; os quatro do WT estão livres.
  - O atalho tratado no terminal não sobe até a janela. No teste, o mesmo `keydown` era tratado duas vezes, porque a aba ativa já era outra quando ele chegava à janela, e com duas abas uma troca desfazia a outra.

### Fechar a aba e a janela (decisões de produto 9 e 10)

- **Quem decide se pergunta é a interface**, que sabe quais abas estão ocupadas. Ao fechar a janela, o Rust segura o pedido e avisa a interface (`close-requested`).
  - A interface responde na hora (`close_ack`): sem abas ocupadas, fecha direto; com abas ocupadas, mostra a lista com o motivo de cada uma.
  - Se a interface não responder em 3 s, travada por exemplo, o Rust pergunta sozinho, com o aviso genérico de antes.
- **Ao sair, o app encerra as árvores de todas as abas em paralelo** e espera no máximo ~3 s (`RunEvent::Exit`).
- **As abas vão para o `config.json`** (pasta e id da conversa, na ordem, com a ativa) a cada mudança, e não só ao sair. Assim um crash do app também não perde as abas.
- **Uma aba restaurada cuja pasta sumiu** volta com o "×" vermelho e o cartão "A pasta não existe mais", com "Fechar a aba".

## Chats do projeto

Vários chats no mesmo projeto, com troca fácil e soltura de memória como a do OhMyGame. A análise do OhMyGame e o modelo estão em [docs/CHATS.md](docs/CHATS.md).

- **Uma aba por projeto. Cada chat aberto é uma unidade** (`tabs` no JS), com o seu terminal, a sua PTY e o seu painel. O projeto (`projects`) guarda a ordem da barra e o chat à vista (`current`). O Rust e o painel continuam vendo só unidades: nada mudou em `fontes.rs`.
- **Seletor de conversas** ("💬 Título ▾", Ctrl+Shift+E) e **Novo chat** (Ctrl+Shift+N), ao lado do "+". O `app.session.new` do pi não tem tecla padrão. O Ctrl+Shift+O, que o pi usa na árvore, ficou de fora.
- **A lista vem do disco**, pelo `chat_list`: os 40 `.jsonl` mais recentes da pasta de sessões, com o id tirado do nome do arquivo e o título lido em 64 KB do começo e do fim, como no OhMyGame. Ela é lida ao abrir o seletor, ao trocar de projeto, no começo do primeiro turno de um chat e no fim de cada turno, com 1,5 s de espera entre leituras.
- **Sinais:** a aba do projeto mostra o sinal do chat à vista, a não ser que um chat de fundo esteja em precisa de você, teste visual, trabalhando ou terminou. O botão do seletor ganha um ponto com a cor desse estado. Na lista, cada chat aberto mostra o estado dele.
- **Soltura:** as mesmas regras, agora contando chats: a unidade à vista e as ocupadas ficam, e fica no máximo 1 ociosa de fundo, por até 10 min. **Um chat de fundo solto sai da aba**, e a conversa fica na lista. Se ele tinha terminado sem ser visto, o projeto guarda o id e a lista mostra "terminou". Um chat de fundo que saiu com código 0 (/quit) também sai, para não segurar o terminal.
- **Chat novo:** o id nasce no app (`crypto.randomUUID()`), e o estúdio abre com `--session-id <id>`. Ao retomar, `pty_start` procura `*_<id>.jsonl`. Se o arquivo existe, usa `--session`. Se não existe (chat vazio que foi solto), usa `--session-id`, que cria a conversa com o mesmo id. Assim o pi não sai com "No session found", o que contaria como queda.
- **`-c` sem id ainda:** o pi só informa o id (OSC 7577) depois que a conversa tem arquivo. Até lá, o nome mostrado é o título da conversa mais recente do projeto, ou "Novo chat" se não houver nenhuma.
- **Fechar a aba** encerra todos os chats do projeto. Se algum estiver ocupado, o diálogo lista cada um com o motivo. Fechar a janela usa "projeto · chat" quando o projeto tem mais de um chat aberto.
- **`config.json` não mudou de formato:** uma entrada por projeto, com o chat à vista.

## Esperando você

O aviso de que a IA espera uma decisão humana. O diagnóstico pelas skills ux-heuristics e design-everyday-things e as camadas do aviso estão em [docs/AVISOS.md](docs/AVISOS.md).

- **A fonte é o pi.** O estado `blocked` do OSC 7501 agora traz `kind` (question, permission ou auth) e `msg` (a primeira linha do diálogo, em base64). O Rust lê os dois (`Report::Blocked`), recusa um `kind` fora dessa lista e limpa a mensagem: uma linha, sem caracteres de controle, até 160 caracteres. A interface mostra a mensagem só como texto. O OSC 7501 não é assinado; por isso o pior que um texto forjado no terminal consegue é um aviso falso.
- **O `questionnaire` passa `blocked` ao `ctx.ui.custom`** (decisão de produto 14). Antes, durante a pergunta, o pi informava `working`.
- **Camadas:** aba (fundo e sublinhado amarelos, "!" com anel, dica com a pergunta e "há X"); aviso na barra ("! chats-b espera você", Ctrl+Shift+J leva ao que espera há mais tempo); título da janela com "⚠ "; ícone sobreposto na barra de tarefas enquanto espera, desenhado no Rust; botão da barra de tarefas piscando quando o aviso começa com a janela fora de foco (`request_user_attention`); linha "espera você" no seletor de conversas.
- **`needsSince`** marca quando cada chat começou a esperar. A partir dele saem o "há X" e a ordem do Ctrl+Shift+J. O comando `attention` só é chamado quando o número de chats esperando muda ou quando um novo começa a esperar.
- **A barra de abas só rola até a aba ativa quando a ativa muda.** As dicas com "há X" são redesenhadas a cada segundo enquanto alguém espera, e isso não pode tirar a barra do lugar.
- **Ctrl+Shift+J:** livre no pi. O Ctrl+J, sem Shift, continua sendo a nova linha do pi.

## Pasta do projeto

- **Substituído pelas abas** (seção "Abas de projeto"). O que continua: o seletor é o diálogo do sistema; nesta máquina, quem responde é o rustyfiles, que demora alguns segundos para abrir, então o botão mostra "Abrindo o seletor de pasta…". O seletor abre na pasta do projeto mais recente.
- Quando o estúdio termina normalmente, o terminal mostra uma mensagem, e Enter continua a conversa da aba. Códigos NTSTATUS aparecem em hexadecimal.
- Se o estúdio não é encontrado, o cartão da aba mostra o erro e oferece **Tentar de novo**.
- A janela abre com no máximo 92% da área útil do monitor principal, centralizada.

## Instalador

- NSIS, instalação por usuário (sem pedir administrador), em pt-BR. O instalador não embute o WebView2, porque o Windows 11 já tem.

## RAM

- Medição com `scripts/medir-ram.ps1` (`-ProcId` mede só uma instância, como a de teste ao lado do app instalado; o script também conta as abas com estúdio rodando): soma a árvore de processos e separa o app (exe, WebView2, OpenConsole) do estúdio (cmd e tudo abaixo dele). O script mostra três métricas: working set somado, working set privado e commit. O critério de 300 MB é o working set privado ou o commit (decisão de produto 1). Os números estão no RELATORIO.md.
- **No uso normal há uma webview só.** O visualizador do BgDesk, que antes ficava sempre aberto, renderizando miniaturas de todas as camadas, só existe durante o controle. No uso longo, o renderer dele crescia: medido de 60 para 76 MB em 10 min, e o app instalado do Jean chegou a 374 MB de commit depois de horas.
- **Quando o visualizador abre, as duas webviews dividem o mesmo ambiente WebView2:** um processo de navegador, uma GPU, um de rede e um de armazenamento; só os renderers são dois, porque a origem e o perfil (InPrivate) são diferentes. Juntar os renderers exigiria desligar o isolamento de sites e o InPrivate, piorando a segurança do token.
- **Quadros do painel:** a escolha do canvas na CPU, da memória compartilhada e do limite de 8 quadros/s está em "Quadros e memória", com os números.
- Flags testadas no WebView2 que **não** ajudaram (tarefa anterior):
  - `--disable-gpu`: o processo de GPU continua, e o working set não muda.
  - `--enable-features=NetworkServiceInProcess`: ignorada.
  - `--renderer-process-limit=1` com `--disable-site-isolation-trials`: as duas webviews continuam em renderers separados.
  - `--in-process-gpu`: faz o WebView2 falhar ao criar a webview (0x8007139F).

## Skills de código, fatos do projeto e juízes

Fica no perfil do estúdio (`%USERPROFILE%\.pi-estudio`), fora deste repositório. Analisamos o OhMyGame, o Genex (instalado neste PC), o Codex, o Claude Code, o Cursor e o Copilot. Nenhum deles ensina linguagem ao modelo. Os que tratam linguagens fazem duas coisas: ligam regras ou skills pelo tipo de arquivo da pasta e dão ao agente uma ferramenta que confere o código. O modelo seguido é o do Genex (`detect`/`facts` nos plugins e a skill `luau.md` do Roblox).

- **Fatos do projeto:** a extensão `extensions/fatos.ts` (carregada pelo `estudio.cmd`) olha a pasta antes de cada mensagem, da raiz até dois níveis abaixo, ignorando dependências e saídas de build. Os arquivos viram fatos: `package.json` → `javascript`, `Cargo.toml` → `rust`, `tauri.conf.json` → `tauri`, `CMakeLists.txt`/`.vcxproj`/`.cpp` → `cpp`, `pyproject.toml`/`requirements.txt`/`.py` → `python`. Skills com `metadata.facts` só aparecem quando um fato delas existe; as outras aparecem sempre. **Pasta sem nenhum fato mostra todas**, porque a escolha da tecnologia ainda está aberta e o primeiro turno de criação precisa delas. Isso foge do Genex, onde a primeira mensagem decide. O pi copia as opções do prompt a cada execução, então uma skill escondida volta na mensagem seguinte quando o fato aparece. Teste: `node %USERPROFILE%\.pi-estudio\extensions\fatos.check.ts`, além de uma execução real do `estudio.cmd` em pastas Tauri, Python e vazia.
- **Skill `codigo`:** a parte geral, curta. Traz o roteamento para a linguagem, a disciplina (com `references/code-complete.mini.md` de ciembor/agent-rules-books, MIT, lida só em construção que não é trivial) e o ciclo de verificação: rodar o verificador, corrigir todo erro, rodar de novo, e só então a `qa`. O Ponytail ficou de fora: a regra dele de entregar "a menor versão" para pedidos vagos conflita com a definição de entrega da `estudio`.
- **Skills de linguagem:** `javascript`, `rust` (com Tauri 2), `cpp` e `python`. Tratam do ambiente no Windows, das armadilhas e de uma seção "Verification" no fim, como a `luau.md`. Os comandos foram testados neste PC: `cmake -S . -B build` sem `-G` (acha o MSVC sozinho, `/utf-8` com acentos), `cargo check`/`clippy`/`fmt`, `uvx ruff`, `npx tsc --noEmit` e as opções `--debug --no-bundle` do `tauri build`. O teste derrubou uma instrução: chamar o `vcvars64.bat` inline com `cmd //c "call ..."` falha no Git Bash, porque as aspas são escapadas. A skill manda gravar um `.cmd` temporário.
- **Juízes:** quatro subagentes em `agent/agents/juiz-*.md`: apressado, novato, sabotador (erros, interrupções, perda de dados) e veterano (uso diário, teclado, volume de dados). Celular e acessibilidade ficaram de fora, a pedido do Jean, por não serem o foco dos projetos dele. **Só rodam quando o Jean pede, nunca sozinhos**, porque cada juiz é uma sessão inteira do pi, com app aberto e capturas de tela. Herdam o modelo do estúdio.
- **Escolha da tecnologia num projeto novo** (seção "Stack Defaults" da `estudio`; a `fundacoes` aponta para ela): o que o Jean pedir sempre vence. Senão, o agente decide pelo tipo de produto: navegador → TypeScript + Vite (React se tiver bastante estado); **programa de Windows → Tauri 2** (interface em TypeScript, núcleo em Rust), escolha do Jean; API → Node + TypeScript; linha de comando → linguagem do ecossistema, ou Node/Python; dados, automação, planilhas e IA local → Python; desempenho pesado, hardware e áudio/vídeo em tempo real → Rust (C++ só se uma biblioteca essencial existir só em C++). **Quando não dá para saber se é para o navegador ou para o Windows, o agente pergunta uma vez** (escolha do Jean) e segue sem outras paradas. A escolha e o motivo ficam no `docs/DESIGN.md`. Testado com o `estudio.cmd` em pasta vazia: "um aplicativo para receitas" → pergunta; "programa na bandeja do Windows" → Tauri, sem pergunta; "ler planilhas e gerar PDF" → Python, com a pergunta de onde roda.
- **Raciocínio do estúdio:** passa de alto para médio (`--thinking medium` no `estudio.cmd` e `defaultThinkingLevel` no `agent/settings.json`), a pedido do Jean. O padrão do OhMyGame também é médio (`defaultReasoningLevel` em `app.js`). Mas nas conversas do Jean nele as mensagens usaram mais máximo (1.352) e alto (849) do que médio (371). O Jean viu esse dado e manteve médio.
- **Revisão contra o OhMyGame** (o que poderia piorar a entrega):
  - **Trilha de etapas por conversa (Desktop 0.8.0).** O Desktop projeta o plano que o Pi já aceitou; não muda o prompt, a ferramenta do perfil nem as regras de QA. O widget original fica no terminal. A retomada lê somente o ramo selecionado, como registro e não como trabalho em curso; um plano não aprova testes nem abre ferramentas. A ponte local evita outra chamada ao modelo, um segundo banco e um segundo fluxo de imagem. [Funcionamento, prova nativa e limites](docs/acompanhamento/INTEGRACAO.md).
  - **Catálogo de complementos (Desktop 0.7.0).** O lugar da escolha é a pasta do projeto, não o prompt nem o perfil de outro aplicativo. A base continua selecionada inicialmente; desligá-la é uma escolha explícita com efeito explicado. O Desktop confere a revisão carregada pelo Pi e revoga novas chamadas geridas sem fingir que pode apagar contexto ou cancelar trabalho. As regras de uso de Playwright/BgDesk não mudam. A prévia do GitHub separa baixar de executar e não instala nada globalmente ou no editor. Preservamos a configuração 0.6 como entrada, sem voltar a gravar MCPs no Git. Provas de migração, credenciais, trust, subagente, conexão e recarga em [Complementos](docs/COMPLEMENTOS.md).
  - **Complementos por projeto (Desktop 0.6.0).** A biblioteca pessoal permite acrescentar skills e servidores MCP sem ampliar o contexto ou os processos de todos os chats. Cadastro e ativação são ações distintas; cada pasta usa os seus `--skill` explícitos e o mecanismo MCP nativo do Pi, com a confiança existente. Não mudam o perfil distribuído, as regras de QA, o prompt nem as conversas em execução. Extensões executáveis e catálogo público ficam fora desta versão. Fluxo e limites em [Complementos](docs/COMPLEMENTOS.md).
  - A frase "smallest complete change" da `codigo` agora vale só para projetos existentes. Em projeto novo, o escopo vem da definição de entrega da `estudio`, para não repetir a armadilha do Ponytail.
  - Tauri: o navegador com Playwright só serve para iterar telas que não chamam o Rust (fora do Tauri, todo `invoke` falha). A verificação final é sempre o executável no BgDesk (`rust` e `javascript`). No OhMyGame, o app cuidava da pré-visualização e esse risco não existia.
  - Voltou ao `minhas-instrucoes.md` a seção "Processo de desenvolvimento" das instruções do Jean no OhMyGame (`data/agent-instructions.json`), adaptada de jogos para apps: referências de qualidade, iniciante e experiente, interações repetidas, não estar pronto só porque funciona. Ela tinha sido cortada na adaptação.
  - Sem risco: a pergunta única "navegador ou Windows" corresponde à escolha do tipo de projeto na tela do OhMyGame; a detecção de fatos só esconde skills de linguagem; os juízes só rodam quando o Jean pede.
  - **2026-12-06, regra de sites com Cloudflare e automação no BgDesk** (pedido do Jean depois de uma sessão no coletor da outro projeto). Entrou um parágrafo no `prompt.md`, depois do parágrafo do BgDesk, e uma seção "Protected Sites And Real Input Automation" na `qa`, com as seis regras. A descrição da `qa` também mudou. Backups: `prompt.md.bak-2026-12-06` e `skills/qa/SKILL.md.bak-2026-12-06`.
    - **Alinhado ao OhMyGame:** a regra é a mesma "real input and screenshots; a successful build alone is not a playtest" e o mesmo "unverified behavior" do resumo, aplicados a um caso que o OhMyGame não tinha. Lá, o `game_use` era do app, e o agente não conseguia testar por fora nem esconder o teste. "Nunca pelo bash" e `desktop_stop` repetem o que o prompt já dizia. Perguntar antes de efeito colateral segue a confirmação de ações externas.
    - **Riscos de desvio encontrados** (corrigidos no mesmo dia, por escolha do Jean; veja o último item):
      1. **Ambiguidade com o Playwright.** "depends on a real browser" pode ser lido como "todo app web", porque o Playwright também usa um navegador real. Isso tiraria os apps web do caminho do Playwright. O certo é restringir ao produto que *automatiza* navegador, teclado, mouse ou área de transferência, ou que acessa site protegido.
      2. **Prompt mais pesado com um caso de nicho.** O `prompt.md` passou de 4.537 para 5.880 bytes (+30%) para um caso específico, contra o princípio de prompt curto e geral. O recomendado é deixar no prompt duas frases (BgDesk é o único caminho para esses casos, nunca pelo bash nem em área escondida, e teste simulado não verifica), com os detalhes só na `qa`.
      3. **Texto duplicado** entre o prompt e a `qa`. Vai divergir na próxima edição.
      4. **`NOTICE.md` do perfil sem o registro** do acréscimo, diferente das outras mudanças.
    - A entrega não fica pior. Os riscos são de aplicação indevida (1) e de peso no contexto (2 e 3). Ver `AGENTS.md`.
    - **Correção aplicada:** o parágrafo do prompt virou duas frases. Elas valem só quando o próprio projeto automatiza navegador, teclado, mouse ou área de transferência, ou acessa site protegido, e dizem que um app web comum continua no Playwright. As seis regras ficam só na `qa`, que repete a ressalva do Playwright. O acréscimo entrou no `NOTICE.md` (backup `NOTICE.md.bak-2026-12-06`). O `prompt.md` ficou com 4.910 bytes, contra 4.537 no original.
  - **2026-12-06, auditoria independente contra o OhMyGame instalado.** Extraí `dist/daemon/agent-prompts.js` do `app.asar` e li o `game-playtest` e o `web-game-studio` do plugin 0.1.2 e o `agent-instructions.json` do Jean. Comparei com o perfil atual.
    - **Alinhado:** as instruções comuns são as mesmas, uma por uma (conversa sem arquivos, comentários, `update_plan`, links, mudanças concorrentes, documento de projeto, verificação e resumo). O "Use questionnaire for choices or confirmations in any turn" também é do OhMyGame. A instrução de criar, a responsividade, a identidade visual, a verificação com entrada real e screenshots, a ponte de teste, "não instalar Playwright", o contrato `dev`/`build` e a ordem das instruções do usuário também batem. A `estudio` segue o `web-game-studio` passo a passo. A `qa` mantém o `game-playtest` inteiro, com acréscimos (Playwright, toque, BgDesk, juízes sob pedido, sites protegidos). A regra de 2026-12-06 é uma extensão do mesmo princípio: no OhMyGame, "an editor connection alone does not establish a successful playtest". O `game_use` nem aceitava sites externos, então não há regra original que ela contrarie.
    - **Corrigido nesta auditoria:** a seção nova da `qa` tinha entrado no meio da lista "Playwright Policy". Com isso, "Do not install Playwright…" e "If no visual runtime is available…", que no original valem para todo teste, ficaram sob o título dos sites protegidos. As duas voltaram para o fim da lista, e o arquivo voltou a usar CRLF. O `diff` com o backup agora só mostra acréscimos. O `AGENTS.md` também foi corrigido: ele agora cita o texto original, separa os princípios do OhMyGame das regras próprias do Estúdio e ganhou dois princípios que faltavam (autonomia sem pontos de aprovação e a ordem das instruções do usuário).
    - **Lacunas antigas, anteriores à regra de hoje e não corrigidas:**
      1. As instruções do Jean no OhMyGame têm "Princípio fundamental" (eliminar a dificuldade de entender e operar, preservar a fricção intencional) e "Diretrizes permanentes" (interação intuitiva, elementos que mostram o que fazem, ensinar pela ação, feedback claro, consistência, acessibilidade, sem burocracia). O `minhas-instrucoes.md` não adaptou essas duas seções para apps. Só manda aplicar `design-everyday-things` e `ux-heuristics`, que cobrem a maior parte delas, mas só quando a skill é carregada. A decisão é do Jean, porque o arquivo é dele. **Resolvido no mesmo dia, por escolha do Jean:** as duas seções entraram no `minhas-instrucoes.md`, adaptadas para apps, antes de "Processo de desenvolvimento", na ordem do OhMyGame (backup em `minhas-instrucoes.md.bak-2026-12-06`). A fricção intencional virou o esforço que protege ou dá valor a quem usa, como confirmar uma ação destrutiva. "Desenvolver habilidade pela prática" virou atalhos e caminhos eficientes para quem usa todos os dias. Saíram as diretrizes só de jogo (interfaces diegéticas, juiciness, equilíbrio de desafio). O `NOTICE.md` não muda, porque o texto é do Jean, e não código do OhMyGame.
      2. A entrega de "integrated production art" continua no prompt e na `estudio`, mas o Estúdio não tem as ferramentas do OhMyGame para gerar mídia nem `asset_search`. Na prática, vale o substituto coerente com a lacuna declarada. Isso já constava como remoção no `NOTICE.md`. A recomendação é copiar o `SOURCED_MEDIA` do OhMyGame na `estudio`, passo 4: procurar antes arte pronta com licença aberta (conjunto de ícones como Lucide, acervos de ilustrações), registrar o crédito em `CREDITS.md`, desenhar em SVG só o que for simples e declarar a lacuna. A geração de imagem fica de fora, porque exigiria chave paga e um servidor MCP novo. **O Jean escolheu não aplicar por enquanto.**
  - **2026-12-06, Session HUD.** O `estudio.cmd` carrega só a entrada visual de `@tmustier/pi-session-hud@0.9.0` (MIT), instalada e fixada em `extensions/session-hud` no perfil. Mantém `--no-extensions` e não carrega `rate-limit-retry.ts`. O `enabledModels: ["**"]` mantém todos os modelos disponíveis no menu clicável, sem mudar o modelo e o esforço padrão. A mudança é só na interface, sem regra nova no prompt, nas skills ou no fluxo de entrega.
  - **2026-12-07, Fast Mode no perfil local.** A pedido do Jean, o lançador instalado carrega `@pi-plugins/fast-mode@0.2.1` explicitamente, mantendo `--no-extensions`. `/fast` começa desligado e pede prioridade para modelos compatíveis só por opção do usuário na sessão. Não muda modelo, esforço, prompt, skills nem o setup do clone; a origem está no `NOTICE.md` do perfil local.
  - **Perfil reproduzível a partir do clone.** `npm run setup` instala o conteúdo de `perfil/` e as dependências travadas no lockfile privado. Mantém o contrato do Desktop com `estudio.cmd`, e o Pi usa os defaults do perfil em vez de receber um modelo fixo no launcher, para abrir sem login e respeitar a escolha da sessão. A ordem das instruções e as skills não mudaram. O runtime do clone fica separado de credenciais e conversas, e instalações existentes não são sobrescritas. CodeGraph e Playwright MCP usam caminhos locais gerados pelo setup; CLIProxyAPI, BgDesk e login continuam externos. Não há regra nova no prompt nem novo caminho de teste.
  - **2026-12-10, versão do Pi controlada pelo Estúdio.** O launcher do clone define `PI_SKIP_VERSION_CHECK=1`, porque a versão vem do lockfile de `runtime/` e não do aviso "Update Available". É o que fazem outros programas que embutem o Pi: os dois `pi-web` fixam os oito pacotes `@earendil-works/*` na versão exata, e o `pine`, que também roda o Pi com um diretório de perfil próprio, o abre com `PI_SKIP_VERSION_CHECK: "1"`. A versão exata é necessária, não só preferível: o preload de complementos exige o Pi `1.8.0` e se recusa a iniciar com outra versão. Na máquina do Jean, o `estudio.cmd` antigo, que chamava o `pi` global, foi trocado pelo do clone (backup `estudio.cmd.bak-2026-12-10-pi-global`). O `fast-mode` volta como acréscimo local, como na decisão de 2026-12-07. Saíram `--model` e `--thinking`, que o `settings.json` já define. O `mcp.json` local foi preservado e continua apontando para o Playwright MCP e o CodeGraph globais. Para atualizar o Pi: subir a versão em `perfil/runtime`, ajustar o preload e as extensões, rodar os checks e o `scripts/prova`, e rodar o setup de novo. Não muda prompt, skills nem caminho de teste.
  - **2026-12-10, `make-interfaces-feel-better` no clone.** A skill estava no perfil em uso desde 2026-12-08, mas não estava em `perfil/` nem no `NOTICE.md`. A conferência do instalador achou essa diferença, e o Jean escolheu incluí-la. É uma cópia sem alteração de jakubkrehel/make-interfaces-feel-better (commit 10f53d8, MIT), com a licença em `LICENSE-make-interfaces-feel-better.txt`, como nas outras skills de terceiros. Ficou de fora só `agents/openai.yaml`, um metadado do Codex. A skill só entra pelo `description`: o prompt e as outras skills não a citam, então não há regra nova nem duplicada (princípios 1 e 2). Ela detalha acabamento de interface e não muda o patamar de entrega da `estudio` nem os caminhos de teste.
  - **2026-12-06, receita do servidor de verificação no Git Bash** (pedido do Jean, a partir de uma prova sobre rigor adaptativo). Entraram frases no parágrafo do `prompt.md` que já mandava parar todo servidor. Subir o servidor em segundo plano numa porta livre, com log por porta, e trocar de porta se ela estiver ocupada. Quando o log mostrar a URL, gravar o PID que escuta a porta e a hora de início dele. Encerrar com `taskkill //PID <PID> //T //F` só enquanto esse PID tiver a mesma hora de início, e nunca outro processo. Saiu da `javascript` a dica de `taskkill //T`, para a regra ficar num lugar só. Mesma mudança em `perfil/`. Backups: `prompt.md`, `skills/javascript/SKILL.md` e `NOTICE.md` com o sufixo `.bak-2026-12-06-servidor`.
    - **Prova** (isolada, em `E:\tmp-rigor`, mesmo Opus 5.5 médio). Nenhuma das 36 sessões da primeira bateria leu a `javascript` ou a `qa`, então a dica antiga nunca chegava ao agente. Sem a receita, 17 de 47 sessões tiveram comando de servidor que falhou (sintaxe de PowerShell no bash, `pkill`, `kill $!` que deixa o node vivo). Com a versão por porta, 0 de 12, e a qualidade ficou igual (12/12 nas checagens ocultas). Não houve ganho de tokens sustentado: a queda de 23% da primeira leitura não se repetiu na réplica (item seguinte). Houve um caso de agente que matou o servidor de outra sessão na mesma porta, e seis tentativas de `taskkill //IM node.exe`.
    - **Interferência entre as baterias (corrigido em 2026-12-07).** A fila de uma bateria anterior (`bench/`), que eu tinha dado como parada, continuou rodando ao mesmo tempo que a bateria da receita (`bench2/`), das 23h39 às 00h08. Assim, a bateria da receita não foi sequencial: rodaram duas sessões por vez, e parte dos EADDRINUSE e das "portas que sobraram" pode ter vindo da outra fila. A fila extra também sobrescreveu as execuções A de T3 a T6 da primeira prova; os números originais ficaram só no `results.json` daquela pasta. Ela acabou servindo de réplica independente de A contra D (23 execuções). O efeito na falha de comandos se repetiu: A 2/11 contra D 0/12; somando as duas, 6/23 contra 0/24 (p ≈ 0,009). O efeito nos tokens não se repetiu: D gastou 12% a mais (t = 0,69). A receita fica pela falha de comandos, não por economia.
    - **Identidade antes de encerrar** (exigência do Jean). Encerrar só pela porta mataria o servidor de outra sessão se o nosso caísse e a porta fosse reaproveitada. O `winpid` do MSYS não serve, porque não aponta para a cadeia real (bash > npm > cmd > node). Teste direcionado (`bench2/kill-test/test.sh`, 15/15): encerra o próprio servidor e o filho, e os pais saem sozinhos. Recusa quando outra sessão assume a porta depois da queda e quando o PID é reaproveitado. Não grava nada se a porta já estava ocupada na partida, e funciona pelo `npm run dev` em chamadas separadas. O texto final, com identidade, não passou por nova bateria de sessões com IA.
    - **Contra o OhMyGame:** detalha, para o Windows, a regra existente de parar todo servidor iniciado antes do fim do turno, sem novo fluxo nem parada. O desvio é de peso no prompt (princípio 1): o prompt foi de 4.910 para cerca de 5.500 bytes. Ficou no prompt porque vale para toda verificação web neste Windows e porque as skills não eram lidas nessas tarefas.
  - **2026-12-07, infraestrutura de prova de instruções e skills** (pedido do Jean). `scripts/prova/` junta o que as provas de 2026-12-06 tinham improvisado em `E:\tmp-rigor`: o fixture de notas, as tarefas T1 a T6 com as checagens ocultas em `T*.check.mjs`, um runner (`rodar.sh`) e um analisador (`analisar.py`), além do roteiro do navegador (`navegador.js`) e do `servir.sh`, que sobe e derruba os servidores do lote conferindo PID e hora de início. O runner roda em sequência, alternando variantes, e grava no `meta.json` o hash da variante (prompt e skills) e o conjunto da tarefa (`tarefas` ou `reservadas`). Ele retoma pulando o que já existe, em vez de sobrescrever, recusa um segundo lote simultâneo e avisa quando a base ou o prompt `atual` diferem do perfil instalado. `base/`, `variantes/` e `lotes/` são locais e ficam fora do git. Nenhuma dependência nova (Python já estava no PC) e nenhuma mudança no app.
    - **Conferido sem IA:** o analisador reproduz exatamente a bateria da receita (tokens, tempo, turnos, ferramentas, falhas 4/0, EADDRINUSE 6/3, t = −1,70, 12/12 corretas) e as 28 execuções não sobrescritas da primeira prova, com as checagens ocultas. O runner foi testado com um `pi` falso. Esse teste pegou dois defeitos, já corrigidos: a segunda variante perdia o prefixo `reservadas/`, e o `servir.sh` travava com a entrada e a saída presas pelo `powershell` e pelos subshells. O hash da variante `atual` (`bd873ba8d3723833`) bate com o `prompt.md` instalado.
    - **Ganho e custo:** a montagem mecânica levou cerca de 42 chamadas na primeira prova e 25 na segunda; com a infraestrutura, a próxima avaliação deve caber em umas 8. São cerca de 210 linhas, mais o fixture. O custo contínuo é manter `base/` em dia com o perfil. O fixture só cobre apps web pequenos; Tauri ou CLI exigiriam um fixture novo.
  - **2026-12-07, limite de tempo do BgDesk no Pi** (pedido do Jean). O Pi corta cada chamada MCP em 60 s, a não ser que o servidor mande progresso. O `ask_user` do BgDesk espera 300 s por padrão e não manda progresso. Quando o Pi desistia, o BgDesk continuava esperando o usuário e não atendia mais nada da sessão até o fim da espera. Isso explica 13 dos 15 timeouts das sessões reais: login na outro projeto, com cerca de 12 min parado, e "feche o GravadorTV", com cerca de 3 min. Todo `ask_user` com mais de 60 s falhou (2 de 2). Teste direcionado: com 75 s de espera, o `list_windows` seguinte só respondeu no segundo 75.
    - **Correção:** o Pi não tem limite por ferramenta, só por servidor. O servidor `bgdesk` ganhou `"timeout": 330` no `agent/mcp.json` e no modelo do `scripts/setup.mjs` (com um teste novo no `setup.test.mjs`). Para pedidos acima desse limite, entrou uma frase na descrição do servidor, que já aparece no prompt: "O ask_user espera até 300 s por chamada; para esperar mais, chame de novo". O próprio BgDesk responde "call ask_user again to keep waiting" quando a espera acaba. Instalações existentes não são sobrescritas pelo setup; neste PC, o `mcp.json` foi editado à mão (backup `mcp.json.bak-2026-12-07-timeout`).
    - **Validado** numa sessão `pi -p` isolada, só com o BgDesk: `ask_user` de 80 s voltou sem erro em 80,1 s com "No answer yet". Depois, `list_windows` (0,0 s), `launch` (6,9 s) e `desktop_stop` funcionaram normalmente. Custo aceito: uma chamada que trave de verdade só aparece depois de 330 s, em vez de 60 s (nos registros, 1 vez em cerca de 1.300 chamadas, no caso do `launch` logo depois de `desktop_stop`, que não foi investigado). A solução na origem seria o BgDesk mandar progresso durante a espera ou respeitar o cancelamento.
  - **2026-12-07, skill `repositorio` (README e preparação do repositório)**, a partir de oil-oil/beautify-github-readme (MIT, commit ef7d9da), a pedido do Jean. Até aqui, o Estúdio não tinha nada sobre README nem repositório. A skill original só redesenha o README (ordem do texto, prova real antes de promessa, hero e diagramas em SVG próprios do projeto, GIF opcional), não cria repositório.
    - **Adaptações:** o escopo vem do pedido, sem as três perguntas de modo, de SVG puro ou híbrido e de GIF, nem a aprovação antes de inserir imagens (princípio 5). Saíram a assinatura "README MADE WITH" e o PR para o `SHOWCASE.md` da autora. Entrou a preparação do repositório: o que vai ser publicado, `.gitignore`, segredos, licença e `gh`. Criar o repositório, a visibilidade, o push e a licença viram uma pergunta só, no fim, e só quando o Jean pedir para publicar. O `render_motion_gif.py` exigia `rsvg-convert` ou o `sips` do macOS; agora usa o Edge ou o Chrome headless (o `msedge.exe` devolve o controle antes de gravar, então o script espera o arquivo). A dependência da skill `imagegen` do Codex virou "a ferramenta de imagem configurada", e sem ela o padrão é SVG puro com material real. Na `estudio`, uma frase no fim de "Workspace Contract": projeto novo sai com um README curto (o que é, como rodar, testar e compilar), e o resto fica na `repositorio`. A skill não tem `metadata.facts`, então aparece em todo projeto; o custo fixo é só a descrição.
    - **Prova** (`scripts/prova`, lote `readme1`, Opus 5.5 médio, 1 repetição; T7 "quero publicar no GitHub" e T8 "README bonito, com imagens", com checagem oculta; `gh` deslogado por um `GH_CONFIG_DIR` vazio, para nada ser publicado). As 4 execuções passaram em tudo: README com comandos, sem caminho pessoal, `.gitignore`, imagens existentes, SVG seguro, texto alternativo e testes. No T7, as duas ficaram parecidas (captura real e texto). A variante fez um `.gitignore` mais completo e uma seção de limites, com custo igual (591 mil contra 562 mil tokens de entrada, 114 s contra 123 s). No T8, a variante fez um hero SVG nascido do app (a ação "Comprar pão #mercado → nota com etiqueta") e um quadro com as capturas de computador e celular. Conferido no renderizador do GitHub (`gh api markdown`) a 1012 px, nos temas claro e escuro, e a 390 px. A atual fez emojis, uma captura centralizada e uma tabela de paleta. A variante custou 5,7 vezes mais (2,38 milhões contra 415 mil tokens de entrada, quase todos em cache; 276 s contra 74 s). O custo só aparece quando o Jean pede um README visual.
    - **Compatibilidade com o Windows:** o `audit_readme.py` rodou sem mudança. O GIF de exemplo do próprio repositório saiu igual ao original (1200×390, 150 quadros, 1,71 MB, em 14,6 s), sem processo headless sobrando. A única diferença é a fonte, que vira Segoe UI, como no GitHub aberto no Windows.
    - **Não verificado:** a frase do README curto num projeto novo, porque não houve prova de criação, que é cara. A pergunta única de publicação, que entrou depois da prova: no T7, a variante parou para perguntar a licença no meio do trabalho, e a pergunta falhou no modo não interativo. O GIF e o modo híbrido não foram pedidos em nenhuma tarefa. O hash testado é `7c1ebd67f9b6bbf8`. O instalado, com o ajuste da pergunta, é `31056bb4698e537b`.
    - **Contra o OhMyGame:** a regra fica numa skill de domínio, com uma frase de roteamento na `estudio` e nada no prompt (princípios 1 e 2). Não cria parada nova: só pergunta o que tem efeito externo ou é decisão do Jean (licença), numa pergunta só (princípio 5). A frase da `estudio` só aumenta a entrega de projeto novo (princípio 4). A verificação usa o Playwright, o caminho dos apps web, sem ambiguidade com o BgDesk. Backup: `skills/estudio/SKILL.md.bak-2026-12-07-readme`. Mesma mudança em `perfil/`.

  - **BgDesk opcional no NSIS e vínculo de sessão (0.5.0).** A instalação do Desktop continua por usuário e o setup do Pi é independente. O NSIS leva uma publicação x64 dos fontes MIT do BgDesk v2.0.0 com o commit local de “Encerrar sessão”; origem e alterações em [components/bgdesk/ORIGEM.md](components/bgdesk/ORIGEM.md). Reutiliza por impressão digital as versões conhecidas, não mistura arquivos com uma pasta preexistente, não executa o atualizador upstream, não habilita sessões do Windows e não desinstala o host compartilhado. A configuração MCP só ganha a entrada ausente por escolha do usuário; a especificação é a mesma do setup.
    - **Painel:** um ID aleatório novo da PTY, independente do chat e dos tokens, vai no ambiente dos filhos. A lista do agente e o cabeçalho dos quadros carregam a associação. A conexão começa só com sessão aberta e host pronto, sem pedir quadros até haver uma fonte assistida. O protocolo legado continua pela detecção anterior; no novo não se lê a memória do MCP nem se amostram os novos PIDs para descobrir áreas. A árvore continua necessária para Playwright e encerramento das abas.
    - **Contra o OhMyGame:** sem mudança em prompt, skills ou escolha da ferramenta de teste. Reaproveita a infraestrutura e a vista já aprovadas, com verificação real do instalador em destino descartável. Credenciais continuam com o Windows e o agente só liga o BgDesk sob demanda.
  - **2026-12-08, frase do CodeGraph no prompt.** Na prova do ICM Architect, nenhuma das 4 sessões A/B chamou o CodeGraph, embora ele estivesse indexado, declarado (`exposure: direct`), respondendo em 0,5 s e funcionando quando pedido (a sessão do mapa o usou). A causa estava na decisão do agente, induzida pelo texto. A frase começava por `run codegraph init … if missing`, e o agente cumpria só isso (`ls .codegraph`) e seguia com grep/read. Como o `estudio.cmd` já cria o índice em repositórios Git, essa parte quase nunca exige ação. Nas sessões reais recentes com edição de código em projeto indexado, o CodeGraph foi usado em 7 de 9 sessões que leram a skill `codigo`, contra 1 de 8 que não leram. **Correção:** a mesma frase foi reescrita para começar pelo `codegraph_explore` em mudanças e perguntas sobre código existente, deixar o `init` como caso de índice ausente e dispensar o uso em arquivo já conhecido ou mudança sem código. É uma frase só, sem regra nova (5.501 → 5.586 bytes). Mesma mudança em `perfil/` (backup `prompt.md.bak-2026-12-08-codegraph`). **Teste único** (I1 da prova, mesmo snapshot, Opus 5.5 médio): `codegraph_explore` foi a 1ª chamada, nenhum `read`; 6/6 checagens ocultas e 57 testes passaram; 379 mil tokens de entrada contra 395 mil e 400 mil nas sessões A/B, 83 s. Uma amostra mostra que a frase é seguida, não mede taxa. **Contra o OhMyGame:** a frase continua no lugar da regra do Estúdio, sem parada nova nem obrigação sem exceção (princípios 1, 2 e 5). Os `codegraph serve --path` que pareciam órfãos depois das sessões `pi -p` não são defeito: são o daemon compartilhado por projeto do CodeGraph 1.6.2, desacoplado de propósito para servir sessões seguidas, que encerra sozinho 300 s depois do último cliente (`CODEGRAPH_DAEMON_IDLE_TIMEOUT_MS`; teto de 30 min para cliente fantasma). Os `daemon.log` da prova mostram `Shutting down (idle timeout; clients=0)` cerca de 5 min após cada sessão; só não aparece nos que encerrei antes disso. Custo: cerca de 100 MB por projeto durante esses minutos. Nada a corrigir.

  - **2026-12-09, XERJ como complemento ao CodeGraph — evidência insuficiente para adoção.** Na [prova pareada de Reference Coding e diagnóstico](scripts/prova/xerj/RELATORIO.md), os dois braços passaram nos 16 grupos ocultos. O XERJ recuperou trechos úteis e reduziu a saída e o tempo com índice pronto, mas a exposição direta acrescentou 25.701 tokens já na primeira requisição de ambas as tarefas; no agregado, os tokens totais subiram 27,5% e o custo equivalente, 5,7%. Sem ganho consistente de qualidade que compense o adicional. Mantidos o perfil, a base de ferramentas e o fluxo de verificação; nenhum requisito de indexação novo.

  - **2026-12-09, XERJ apenas pela CLI e skill mínima — evidência insuficiente para adoção.** Na [última prova, com GPT-6.2-Astra `medium`](scripts/prova/xerj/cli/RELATORIO.md), dois braços independentes mantiveram as mesmas 50 ferramentas e passaram nos 12/12 grupos ocultos. A CLI trouxe três passagens úteis com apenas 83 tokens extras na primeira entrada, mas não resolveu nenhum comportamento que o Estúdio atual perdesse. A economia foi de 9,8% em tokens totais e 2,0% em custo equivalente, abaixo dos 25% pré-definidos; os 3,3 s poupados com índice pronto não compensaram a preparação no primeiro uso. Sem nova rodada, complemento instalado ou mudança no perfil, no prompt ou no fluxo de QA.

## Decisões de produto (respondidas)

1. **RAM:** o critério é o working set privado ou o commit, os dois abaixo de 300 MB. O relatório informa as três métricas e compara com o PI-Desktop.
2. **BgDesk desligado ao abrir:** o app nunca liga o BgDesk sozinho. Com o painel da sessão (decisões 6 a 8), o botão "Ligar o BgDesk" saiu: quem liga o BgDesk é o agente, quando usa a ferramenta. Sem nada visual, o painel diz "Nada visual agora".
3. **Foco no visualizador:** só com clique do usuário. Nenhum script é injetado na página do BgDesk. O atalho funciona com o foco no painel pelo gancho nativo descrito acima.
4. **Teste do BgDesk desligado:** feito numa área de trabalho Win32 separada e oculta (`scripts/desktop-oculto.ps1`), porque `bgdesk down` encerra tudo que roda nas camadas do BgDesk.
5. **Atalho do painel:** Ctrl+Shift+B.
6. **Painel abre e fecha sozinho?** Abre sozinho quando começa um teste visual ou quando o agente pede ajuda, e nunca fecha sozinho. Se o usuário o fechar, só um pedido de ajuda o reabre, até a próxima sessão.
7. **Controle da camada:** híbrido. A vista própria do app, em português, é só para assistir, tanto o BgDesk quanto o Playwright. "Assumir o controle" e o pedido de ajuda abrem o visualizador original direto na camada desta sessão, e ele fecha quando o usuário devolve.
8. **Playwright ao vivo:** o app define `PLAYWRIGHT_MCP_CONFIG` nas sessões que ele abre, sem mudar o `mcp.json` nem o `.pi-estudio`.

Das abas (TAREFA-ABAS.md). As decisões 1 a 3 da tarefa continuam valendo: ao abrir um projeto, a última conversa dele continua (`estudio.cmd -c`); vários projetos abertos em abas, todos rodando; aba parada sai da memória, como no OhMyGame.

9. **Fechar uma aba ou a janela com algo em andamento:** pede confirmação só quando há algo em andamento (agente trabalhando, teste visual aberto, texto digitado e não enviado, servidor do projeto rodando), dizendo o motivo. Aba parada fecha direto e a conversa fica salva.
10. **Reabrir o app:** todas as abas voltam, na mesma ordem. Só a ativa liga o estúdio; as outras voltam soltas e ligam ao serem abertas.
11. **Limite de abas:** nenhum. A barra rola quando as abas não cabem.
12. **Conversa exata:** uma aba solta, restaurada ou que caiu reabre a conversa exata com `estudio.cmd --session <id>`, usando o id que o pi informou (OSC 7577). **Isto substitui a decisão 1 da tarefa nesse caso.** O `-c` continua para abrir um projeto pelo seletor ou pelos recentes, e também quando a aba ainda não tem id (uma conversa nova, antes da primeira mensagem).

13. **Vários chats no mesmo projeto:** ficam dentro da aba do projeto, com um seletor de conversas e "Novo chat", como no OhMyGame. Cada chat não vira uma aba. Trocar de chat não interrompe o anterior. A escolha foi do Jean.

14. **Detectar o `questionnaire`:** mudar o `%USERPROFILE%\.pi-estudio\extensions\questionnaire.ts` para passar `blocked: { kind: "question", message: <a pergunta> }` ao `ctx.ui.custom`. A escolha foi do Jean. O original está em `%TEMP%\estudio-avisos\questionnaire.ts.orig`.

## Achados das revisões que ficaram de fora (e por quê)

- **Porta de depuração via `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`.** Quem consegue definir variáveis de ambiente no mesmo usuário também lê o `web.token` direto, então o ganho seria nulo. Além disso, os testes usam essa porta.
- **Atalho de teclado para trocar de pasta.** Ctrl+Shift+O já é do pi (filtro da árvore). A troca fica no botão da barra.
- **Job Object para matar a árvore do estúdio.** O teste de troca de pasta mostrou zero processos órfãos só com o fechamento do ConPTY. Um Job Object poderia também matar o host do BgDesk quando o estúdio o liga. Reavaliado nas abas, com medição de crash: continua descartado (ver "Abas de projeto").
- **Zerar o token da memória (`zeroize`).** O valor também fica na memória do WebView2, onde o app não alcança.

Da revisão do painel da sessão (segurança e robustez):

- **Conferir o dono da porta do BgDesk antes de mandar o cookie.** O visualizador escuta pelo http.sys, então o dono da porta é o processo System (PID 4), não o `bgdeskw.exe`: a conferência não diria nada. No lugar, o token só é usado com `host_up` (PID do `host.json` vivo e sendo `bgdeskw.exe`) e é apagado quando o host cai.
- **`catch_unwind` no ciclo do painel.** O perfil de release usa `panic = "abort"`, então não haveria o que capturar. O código evita `unwrap` em dados externos, e as travas toleram envenenamento.
- **Clicar "Take over" pelo usuário.** O visualizador é do BgDesk, e a decisão de produto 3 proíbe injetar script nele. A barra de controle explica o segundo passo.
- **Tentar de novo sozinho um pedido de ajuda cujo visualizador falhou ao abrir.** Repetir a cada segundo encheria a tela de erros. O pedido continua no painel com o botão "Abrir o pedido", e o erro aparece.
