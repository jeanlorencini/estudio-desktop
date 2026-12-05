# Decisões

Escolhas técnicas do Estúdio Desktop, com o motivo de cada uma. As decisões de produto respondidas estão em "Decisões de produto", no fim.

## Pilha

- **Tauri 2 (WebView2) + xterm.js 6 + portable-pty 0.9 (ConPTY).** Foi o ponto de partida sugerido na tarefa. Nenhuma outra pilha foi medida como melhor. O visualizador do BgDesk precisa de um navegador de verdade, e o WebView2 já vem no Windows 11, então o instalador não leva um Chromium próprio.
- **Duas webviews na mesma janela** (`tauri` com a feature `unstable`, `Window::add_child`): `ui`, local, com terminal e barra, e `bgdesk`, que carrega o visualizador como página de nível superior. Iframe não serve por causa da CSP do BgDesk (`frame-ancestors 'none'`).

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

## Painel do BgDesk

- **O link vem de `bgdesk workplace --print`**, capturado em memória pela saída padrão, sem janela de console. A porta é lida do `%LOCALAPPDATA%\BgDesk\host.json` (`webPort`), com 47631 como padrão.
- **O token só existe na memória do processo Rust.** Ele vai direto para a webview `bgdesk` e nunca passa pela interface, por eventos, por logs, pelo `config.json` nem por mensagens de erro, que nunca incluem a saída do bgdesk. `ViewerLink` tem um `Debug` que esconde a URL.
- **A webview do painel é InPrivate** (`incognito(true)`). O cookie de sessão e o histórico, que contém o link `/?t=`, não vão para o disco.
- **A webview do painel não tem permissão de IPC.** São três barreiras:
  1. O ACL do app (`build.rs` com `AppManifest::commands`) exige permissão explícita para cada comando, e só a capability `ui`, que vale apenas para a webview `ui`, tem essas permissões.
  2. O Tauri 2.13 nega IPC a origens remotas sem a opção `remote` na capability. A dependência está fixada em `2.13`.
  3. Todo comando confere `webview.label() == "ui"`.
- **Filtros no painel:** a navegação fica presa a `http://127.0.0.1:<porta>`, e o `on_page_load` fecha o painel se a página sair de lá. Novas janelas e downloads são negados, as ferramentas de desenvolvedor e os atalhos do navegador ficam desligados.
- **Filtros na `ui`:** a navegação fica presa a `tauri.localhost` e os atalhos do navegador (F5, Ctrl+R, Ctrl+P) ficam desligados. A CSP inclui `object-src`, `base-uri`, `form-action` e `frame-src 'none'`.
- **`open_url`** só abre `http(s)` que não seja local. Um link do visualizador, com token, impresso no terminal não vai parar no histórico do navegador padrão. O destino dos links aparece numa dica antes do Ctrl+clique.
- **Estados:** conectando, ligando, ao vivo, desligado e falhou. Um vigia testa a porta a cada 2 s. Depois de **duas falhas seguidas**, o app fecha a webview do painel, o que libera o processo de renderização, e mostra "O BgDesk está desligado" com o botão **Ligar o BgDesk**, que roda `workplace --print` e recarrega.
- **Reconexão automática só na transição** de porta morta para viva, por exemplo quando um agente liga o BgDesk. Depois de um erro, o app não tenta de novo em laço; espera o botão. Se a porta não responde depois do `--print`, o app mostra o erro em vez de navegar para uma página vazia.
- Ao abrir o app com o BgDesk desligado, ele **não** é ligado automaticamente (decisão de produto 2).
- **Ligar o host leva cerca de 36 s** (medido). Por isso o botão mostra um estado "Ligando…" com animação, e o tempo limite é de 120 s.
- **Foco:** criar, recarregar, mostrar ou esconder o painel e arrastar o divisor sempre devolvem o teclado ao terminal. Os botões da barra não pegam foco. Clicar dentro do visualizador dá o teclado a ele, porque é uma ação explícita (decisão 3). O app nunca puxa o foco de outro programa: só devolve o teclado ao terminal se a janela já estiver em primeiro plano.
- **Ctrl+Shift+B com o foco no visualizador** funciona por um gancho nativo do WebView2 (`AcceleratorKeyPressed` do controller, em `panel_native.rs`). Nada é injetado na página do BgDesk, como pedia a decisão 3.
- **Painel escondido:** o WebView2 recebe `MemoryUsageTargetLevel = Low` e volta ao normal quando o painel reaparece.
- **Largura e visibilidade do painel** ficam em `%APPDATA%\br.estudio.desktop\config.json`, junto com a última pasta, sem token. Clique duplo no divisor volta à largura padrão (560 px).

## Painel da sessão (tarefa do painel, em andamento)

A análise, as medições e as opções estão em [docs/PAINEL.md](docs/PAINEL.md). Decisões técnicas já fechadas (as de produto aguardam as perguntas 1 a 3 de lá):

- **A camada desta sessão é achada pela chave, nunca pelo nome.** O BgDesk dá a toda sessão do estúdio o nome "pi" (o `clientInfo.name`), e às vezes nome nenhum (camada criada por `ask_user`). A chave `agent-xxxxxxxx` é aleatória, gerada por cada processo `bgdesk.exe mcp`, e só existe na memória dele e no BgDesk.
- **Como o app descobre a chave:** percorre a árvore de processos a partir do `cmd.exe` da sessão, acha os `bgdesk.exe` descendentes (o do pi e os dos subagentes) e lê, só para leitura, a memória privada de cada um procurando `agent-` + 8 hexadecimais em UTF-16. Fica com as chaves que também estão em `/api/state`. Medido com duas sessões reais: uma chave por processo, sempre batendo com uma camada viva, em 39–53 ms por processo. A leitura é feita uma vez por processo, com cache por PID e hora de criação. Não existe outro caminho determinístico sem mudar o BgDesk: `/api/state` não traz PID, e o pipe do agente não é exposto. Um `bgdesk call` rodado pelo agente via bash também é descendente, mas não tem chave `agent-`: usa a camada `main` e é ignorado. Se o formato da chave mudar numa versão futura do BgDesk, nada é achado, e o painel diz isso e oferece o visualizador completo, em vez de adivinhar.
- **Camadas de subagentes contam como desta sessão:** cada subagente é um pi filho, com o seu próprio `bgdesk.exe mcp`, e portanto a sua própria camada.
- **A camada `main` (da CLI) nunca é desta sessão.** Ela não tem dono e fica viva até `bgdesk down`. É a "Agent 2" das capturas.
- **BgDesk ao vivo sem a webview:** o Rust se conecta ao `/ws` como cliente nativo, com o cookie e o `Origin` da própria porta, e pede `watch` só da nossa chave, no modo `focus`. O `/ws` manda um quadro só quando ele muda e traz a lista de camadas a cada segundo (estado, `doing`, `last`, `help`). O token continua só na memória do Rust.
- **Playwright ao vivo, se a pergunta 3 for respondida com sim:** `Page.startScreencast` por um segundo cliente CDP no Rust. A porta vem do `DevToolsActivePort`, na pasta de perfil que aparece na linha de comando do Chrome descendente da sessão. A prova de conceito com o 0.0.86 está em docs/PAINEL.md. O app só define `PLAYWRIGHT_MCP_CONFIG` se a variável ainda não existir no ambiente.
- **Playwright só para assistir:** nenhum clique ou tecla do Jean vai para o navegador do agente. Uma ação humana ali mudaria a página entre um snapshot e a ação seguinte do agente, e as referências do snapshot deixariam de valer.
- **O BgDesk instalado (1.0.0, `e2773e7`) foi conferido contra o repositório baixado:** os arquivos da página são idênticos, e as rotas e operações usadas estão na DLL.

## Pasta do projeto

- Ao abrir, o app usa a última pasta, se ela ainda existir. Se não, mostra a tela "Escolha a pasta do projeto". Para trocar de pasta, clique no caminho na barra. O app pede confirmação antes de encerrar a sessão atual. O seletor é o diálogo do sistema; nesta máquina, quem responde é o rustyfiles, que demora alguns segundos para abrir, então o botão mostra "Abrindo o seletor…".
- Quando o estúdio termina, o terminal mostra uma mensagem, e Enter reinicia na mesma pasta. Códigos NTSTATUS aparecem em hexadecimal.
- **Fechar a janela com o estúdio rodando pede confirmação**, o mesmo cuidado da troca de pasta, porque mata o que o agente estiver fazendo.
- A barra mostra o nome da pasta, com o caminho completo na dica. Se o estúdio não é encontrado, a tela inicial oferece **Tentar de novo**, já que a pasta não é o problema.
- A janela abre com no máximo 92% da área útil do monitor principal, centralizada.

## Instalador

- NSIS, instalação por usuário (sem pedir administrador), em pt-BR. O instalador não embute o WebView2, porque o Windows 11 já tem.

## RAM

- Medição com `scripts/medir-ram.ps1`: soma a árvore de processos e separa o app (exe, WebView2, OpenConsole) do estúdio (cmd e tudo abaixo dele). O script mostra três métricas: working set somado, working set privado e commit. O critério de 300 MB é o working set privado ou o commit (decisão de produto 1). Os números estão no RELATORIO.md.
- **As duas webviews já dividem o mesmo ambiente WebView2.** Há um único processo de navegador, uma GPU, um processo de rede e um de armazenamento; só os dois renderers são separados, porque a origem e o perfil (InPrivate) são diferentes. Por isso a "redução barata" sugerida já estava em vigor. Juntar os renderers exigiria desligar o isolamento de sites e o InPrivate, piorando a segurança do token, e não foi feito.
- Flags testadas no WebView2 que **não** ajudaram: `--disable-gpu` (o processo de GPU continua, o working set não muda), `--enable-features=NetworkServiceInProcess` (ignorada) e `--renderer-process-limit=1` com `--disable-site-isolation-trials` (as duas webviews continuam em renderers separados). `--in-process-gpu` faz o WebView2 falhar ao criar a webview (0x8007139F).

## Decisões de produto (respondidas)

1. **RAM:** o critério é o working set privado ou o commit, os dois abaixo de 300 MB. O relatório informa as três métricas e compara com o PI-Desktop.
2. **BgDesk desligado ao abrir:** o painel mostra "desligado" com o botão. O app nunca liga o BgDesk sozinho.
3. **Foco no visualizador:** só com clique do usuário. Nenhum script é injetado na página do BgDesk. O atalho funciona com o foco no painel pelo gancho nativo descrito acima.
4. **Teste do BgDesk desligado:** feito numa área de trabalho Win32 separada e oculta (`scripts/desktop-oculto.ps1`), porque `bgdesk down` encerra tudo que roda nas camadas do BgDesk.
5. **Atalho do painel:** Ctrl+Shift+B.

## Achados das revisões que ficaram de fora (e por quê)

- **Porta de depuração via `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`.** Quem consegue definir variáveis de ambiente no mesmo usuário também lê o `web.token` direto, então o ganho seria nulo. Além disso, os testes usam essa porta.
- **Atalho de teclado para trocar de pasta.** Ctrl+Shift+O já é do pi (filtro da árvore). A troca fica no botão da barra.
- **Job Object para matar a árvore do estúdio.** O teste de troca de pasta mostrou zero processos órfãos só com o fechamento do ConPTY. Um Job Object poderia também matar o host do BgDesk quando o estúdio o liga.
- **Zerar o token da memória (`zeroize`).** O valor também fica na memória do WebView2, onde o app não alcança.
