# Relatório: Estúdio Desktop

App Tauri 2 para Windows 11.

- **Abas de projeto.** Cada aba é um projeto com o seu terminal real (xterm.js com ConPTY) rodando `estudio.cmd` sem alteração, e a última conversa de cada projeto continua.
- **Painel recolhível, à direita.** Mostra a tela que o agente da aba ativa está usando: o navegador do Playwright ou a camada do BgDesk dela, ao vivo.

As escolhas técnicas e as decisões de produto estão em [DECISOES.md](DECISOES.md). As análises com as skills de UX estão em [docs/ABAS.md](docs/ABAS.md) e [docs/PAINEL.md](docs/PAINEL.md).

## 0.5.0 — BgDesk opcional e associação explícita

**Instalador NSIS x64 (35,00 MiB):** `npm run build` gerou `src-tauri/target/release/bundle/nsis/Estudio Desktop_0.5.0_x64-setup.exe` (saída local, não versionada). O pacote foi aberto no BgDesk até a página inicial; não foi instalado sobre o Desktop em uso. Para ativação e migração, ver [Ferramentas de teste visual](README.pt-BR.md#ferramentas-de-teste-visual).

- **Instalador com entrada real:** [o assistente descartável](src-tauri/installer/test-component.nsi) compila o mesmo hook NSIS com outros destinos e sem registro de desinstalação/atalhos. “Não” deixou o perfil e a pasta de programas intactos. “Sim” instalou o kit, preservou o outro servidor MCP e o texto de um número JSON extenso; os quatro binários conferiram com a publicação. A repetição não reescreveu o perfil. A cópia de teste da versão anterior com “Encerrar sessão” foi reconhecida mesmo mantendo a DLL aberta com escrita e substituição negadas durante toda a instalação (exit 0, bloqueio ainda ativo, data da DLL e hash do perfil intactos). A mensagem final corrigida foi relida na tela, com acentos.
- **Desktop real:** release pelo BgDesk, com perfil e lançador de prova isolados. Clique em duas abas, novo chat em uma delas e entrada de texto na outra: três execuções, três marcas distintas; os processos filhos herdaram as marcas. A CLI distribuída respondeu ao handshake MCP e listou 13 ferramentas nas três execuções, sem iniciar a sessão de fundo.
- **Regressões automatizadas:** `cargo check`, Clippy e 28 testes Rust; quatro testes de setup Node; prova C# `dotnet run --project tests/SessionTags.csproj` a partir de `components/bgdesk`. Os testes verificam área MCP, subagente, área nomeada, conflito, ausência de marca, protocolo legado e separação do cache de quadros. O build manteve o aviso já existente de chunk do front-end acima de 500 kB.
- **Limites:** não foi feita uma primeira autenticação de sessão filha em Windows limpo, nem a troca do host compartilhado para validar ponta a ponta quadros reais e assumir/devolver nas duas abas. A prova das abas é de herança e descoberta MCP, não desse streaming. Para fechar a lacuna em uma máquina de teste: instalar o kit, habilitar sessões, abrir um teste de app Windows em cada projeto, alternar/assumir/devolver e fechar uma aba verificando que a outra continua. A instalação e as sessões pessoais não foram alteradas.

## Histórico — entrega das abas (0.3.0)

**Instalador:** `src-tauri\target\release\bundle\nsis\Estudio Desktop_0.3.0_x64-setup.exe` (1,9 MB, NSIS, por usuário, pt-BR). Para gerar de novo: `npm install` e `npm run build`.

**Ainda não foi instalado.** O app 0.2.0 do Jean (`%LOCALAPPDATA%\Estudio Desktop\estudio-desktop.exe`, PID 65452) estava aberto durante toda a sessão, então o teste do instalador fica pendente (ver o fim).

## O que mudou nesta entrega (abas)

| Antes (0.2.0) | Agora (0.3.0) |
|---|---|
| Uma pasta por vez; trocar de projeto encerrava o agente | **Abas**: cada projeto tem o seu estúdio, e todos continuam rodando quando a aba não está à vista |
| O estúdio começava uma conversa nova | **A última conversa continua.** Ao abrir um projeto, `estudio.cmd -c`. Aba solta, restaurada ou que caiu volta à conversa exata, `estudio.cmd --session <id>`, com o id informado pelo próprio pi (decisão de produto 12). |
| Só a última pasta era lembrada | **Recentes**, até 10, no "+" e na tela inicial, com o título da conversa (lido em 64 KB do começo e do fim do arquivo) e "há 2 h" |
| Fechar a janela sempre perguntava | **Pergunta só se alguma aba estiver ocupada**, dizendo o motivo: agente trabalhando, teste visual aberto, texto não enviado, processo do projeto rodando. O mesmo vale para fechar uma aba (decisão 9). |
| — | **As abas voltam ao reabrir o app**, na mesma ordem. Só a ativa liga o estúdio; as outras voltam soltas (decisão 10). Sem limite de abas: a barra rola (decisão 11). |
| — | **Aba parada sai da memória, como no OhMyGame.** Aba de fundo parada há 10 min é solta, e só uma aba de fundo ociosa continua viva. Ao abrir uma aba solta, o estúdio volta à mesma conversa em ~0,7–0,9 s. |
| — | **Sinal em cada aba**: trabalhando, teste visual, precisa de você, terminou sem você ver, solta, caiu. Nada troca de aba sozinho. |
| — | **Limite de quedas**: uma queda reabre sozinha a mesma conversa, até 3 vezes em 5 min; depois a aba para e mostra o erro com "Tentar de novo". |
| O painel parava com a janela minimizada | Para também com a janela **escondida**, e o ciclo do painel roda a cada 60 s com a janela oculta |
| — | Atalhos do Windows Terminal: Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Shift+T (abrir projeto), Ctrl+Shift+W (fechar aba); clique do meio fecha a aba |

O estado de cada aba vem do próprio pi, pelo Program Status (OSC 7501, ligado por `PI_PROGRAM_STATUS=1`). O id da conversa vem do Program Resume (OSC 7577), assinado com um token aleatório por sessão. Os dois são ajustes documentados do pi; nada no pi nem no `.pi-estudio` mudou.

## Como foi testado

- **Exe de release, de verdade.** Cada instância rodou numa área de trabalho Win32 oculta (`scripts/desktop-oculto.ps1`), com o perfil de teste próprio (`ESTUDIO_DESKTOP_PERFIL`) e a porta de depuração do WebView2. Três projetos de teste ficaram em `%TEMP%\estudio-abas\abas-a|b|c`.
- **Entrada real.** Cliques e teclas pelo DevTools (`Input.dispatchMouseEvent`/`dispatchKeyEvent`). Os diálogos nativos foram lidos com UI Automation e respondidos com `TDM_CLICK_BUTTON` por um auxiliar rodando dentro da própria área oculta. Fechar a janela foi um `WM_CLOSE` mandado de lá, como o clique no X.
- **O agente real de cada aba fez o trabalho:** comandos bash, `browser_navigate` do Playwright e `ask_user` do BgDesk.
- **O app instalado do Jean e a árvore dele não foram tocados.** Antes de cada passo que mexia em processos, conferi o PID dele, e só encerrei PIDs abertos pelos testes, sempre conferidos pela hora de criação.
- Uma ponte só para os testes (`globalThis.__TEST_BRIDGE__`: estado das abas, texto do terminal, relógio de soltura encurtado). O uso normal não depende dela.
- 19 testes de unidade no Rust: leitura dos relatórios do pi cortados entre pedaços, `mac` e id inválidos recusados, migração da config, recentes, título da conversa. Clippy sem avisos.

## Testes obrigatórios

| Item | Resultado | Evidência |
|---|---|---|
| **Duas abas trabalhando ao mesmo tempo**, cada uma com a sua conversa | **Passou** | A e B rodaram `sleep 12` ao mesmo tempo. As duas ficaram em `working` juntas, com ids de sessão diferentes (`01a24639-fce0…` e `01a24639-b062…`). Cada terminal terminou com a sua resposta ("feito A", "feito B"). A, de fundo, ficou marcada "terminou" ([captura](docs/evidencias/abas-duas-trabalhando.png)). |
| **Fechar e reabrir o app**: cada projeto retoma a última conversa | **Passou** | Janela fechada com `WM_CLOSE`, sem aba ocupada: fechou direto. As 3 abas voltaram na ordem. A ativa ligou sozinha e as outras voltaram soltas. Cada uma reabriu com `estudio.cmd --session <id dela>` (conferido na linha de comando do `cmd.exe`), e o terminal mostrou a conversa certa ("oi C", "pronto-A", "feito B"). |
| **Fechar uma aba** não deixa órfão e não afeta as outras | **Passou** | Árvore do app fotografada antes e depois (PID e hora de criação). Aba parada: 11 processos encerrados, 0 órfãos. Aba com o Chromium aberto (confirmando no diálogo): 19 processos, 8 deles do Chromium, 0 órfãos. Aba com pedido de ajuda do BgDesk: 12 processos, 0 órfãos, e o visualizador fechou. Nas três vezes, a outra aba continuou viva, com o navegador dela. |
| **Aba com teste visual enquanto outra está ativa**: o painel não troca de sessão | **Passou** | O agente de A abriu o navegador com A de fundo. B continuou ativa, com "Nada visual agora". A ganhou o ícone de tela ([captura](docs/evidencias/abas-teste-visual-de-fundo.png)). Ao abrir A, o painel, que estava fechado em B, abriu sozinho com "Navegador · ao vivo" ([captura](docs/evidencias/abas-painel-segue-a-aba.png)). O mesmo com o `ask_user` do BgDesk: B de fundo ficou com o "!" amarelo, sem trocar de aba ([captura](docs/evidencias/abas-ajuda-de-fundo.png)); ao abrir B, o visualizador abriu na camada dela. |
| **Token do BgDesk** fora de logs, arquivos e interface | **Passou** | Busca pelo valor real de `web.token` (passado por substituição de processo, sem imprimir), com 0 ocorrências em: repositório (fora `target`/`node_modules`), histórico do git, exe de release e instalador 0.3.0 finais, pasta de teste inteira (perfis do WebView2 com as instâncias fechadas, `config.json`, registros, capturas, projetos) e conversas dos projetos de teste. Controle positivo: o mesmo grep acha o `web.token`. A URL do visualizador exposta pelo DevTools é `/#/layer/<chave>`, sem o `?t=`. |
| **Instalador** | **Pendente** | Gerado (0.3.0). Não instalado: o app 0.2.0 do Jean estava aberto (ver o fim). |

## Outros testes

| Item | Resultado |
|---|---|
| `-c` numa pasta sem conversa | Abriu uma conversa nova (abas-c), e o arquivo só apareceu depois da primeira mensagem. Reabrir pelo menu um projeto com conversa (`-c`) retomou a conversa dele. |
| Uma aba de fundo ociosa no máximo | Com A ativa, B e C paradas de fundo, a de `idleSince` mais antigo foi solta na hora da troca (primeiro C, depois A). Abas com texto não enviado não contaram. |
| Relógio de soltura | Com o relógio encurtado para 15 s pela ponte de teste (o normal é 10 min), a única aba de fundo ociosa foi solta em 10 s, na varredura seguinte. A dica diz "Solta às 09:53 para liberar memória. Clique para continuar a conversa." ([captura](docs/evidencias/abas-soltas.png)). |
| Reabrir uma aba solta | Pronta (primeiro relatório do pi) em **693, 701, 741, 775, 786, 838 e 886 ms**. A conversa já está desenhada nesse momento. "Continuando a conversa…" aparece enquanto isso. |
| Limite de quedas | Matei à força o pi de uma aba (processo de teste) 3 vezes. Nas duas primeiras, a aba reabriu sozinha a mesma conversa. Na terceira, parou, com o "×" vermelho e o cartão "O estúdio desta aba caiu" ([captura](docs/evidencias/abas-caiu.png); a mensagem cortada no terminal foi corrigida depois da captura). Nenhum servidor MCP ficou órfão. |
| Crash do app | Matei à força só o processo do app (sem `/t`), com o Chromium aberto numa aba: os 26 processos da árvore terminaram em menos de 3 s. |
| Fechar a janela com aba ocupada | O diálogo listou só a aba ocupada, com o motivo ("abas-a: há um teste visual aberto"). "Cancelar" manteve o app, e o diálogo de reserva do Rust não apareceu. "Fechar o Estúdio" fechou: 40 processos, 0 órfãos. |
| Janela minimizada | Quadros do painel: ~8/s com a janela à vista, **0** minimizada, e voltaram ao restaurar. `document.visibilityState` muda com o minimizar. |
| Janela escondida (`SW_HIDE`) | **0** quadros escondida; voltaram sozinhos ao mostrar. Precisou de duas correções, descritas abaixo. |
| Atalhos | Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Shift+T (o menu abre com o foco em "Abrir pasta…", com setas e Esc) e Ctrl+Shift+W (com o diálogo quando a aba está ocupada). |
| Tela inicial e menu | Recentes com "aberta" para as abas abertas ([início](docs/evidencias/abas-inicio.png), [menu](docs/evidencias/abas-menu.png)). |

## RAM

Critério: **o app sozinho até 300 MB** (WS privado ou commit) com 3 abas. Valores em MB, com `scripts/medir-ram.ps1 -ProcId <PID de teste>`. "App" é o exe, o WebView2 e os OpenConsole; "Estúdios" é a soma das árvores dos `cmd.exe` das abas.

| Situação | App: WS privado | App: commit | Estúdios: WS privado | Estúdios: commit |
|---|---|---|---|---|
| 1 aba | 99,6 | 222,4 | 192,5 | 308,8 |
| 2 abas | 106,5 | 226,6 | 382,9 | 607,0 |
| 3 abas vivas (antes da correção do WebGL) | 110,0 | 229,8 | 576,5 | 911,8 |
| **3 abas vivas, build final** (cada uma com o seu WebGL) | **112,5–114,3** | **267,2–269,9** | 574,6–575,2 | 906–915 |
| 3 abas, 2 soltas, build final, depois de 20 trocas e 5 ciclos de soltar e reabrir | 111,0 | 233,6 | 193,1 | 308,5 |
| 2 abas (1 solta), parado 6 min, build final | 103,4–109,3 | 240,4–257,0 | — | — |

**Resultado:** o app ficou dentro do limite em todas as medições da build final; o pior caso medido foi 270 MB de commit, com 3 abas vivas. Cada estúdio custa ~190 MB privados parado (mais ~235 com o Chromium aberto), e soltar uma aba devolve isso. Sem a soltura, 3 abas somariam 576 MB privados de estúdios; com 2 soltas, 193.

## Encontrado e corrigido nos testes

- **WebGL trocado a cada aba vazava memória.** O plano era dar WebGL só à aba ativa. Medido: 10 trocas levaram a GPU do WebView2 de 214 para 366 MB de commit, e o app chegou a 286 MB. Agora cada aba viva fica com o seu contexto, e ele é devolvido na hora (`WEBGL_lose_context`) quando a aba é solta ou fechada. Depois da correção, 20 trocas: GPU estável em 157. Cinco ciclos de soltar e reabrir: baixou para 118.
- **"Texto não enviado" sem ninguém digitar.** As respostas do terminal às consultas do pi (OSC 11, atributos) passam pelo `onData`. Agora tudo o que começa com ESC fica fora, menos a colagem.
- **O limite de quedas nunca dispararia**, porque nada relançava sozinho depois de uma queda. Agora uma queda reabre a mesma conversa, até 3 vezes em 5 min.
- **Janela escondida:** o `is_visible()` do Tauri não vê uma janela escondida por fora, e os quadros continuavam (47 em 6 s). Agora o Rust pergunta ao Windows (`IsWindowVisible`). E, como esconder não dispara o `visibilitychange`, a visibilidade é conferida a cada segundo: antes, os quadros demoravam até 60 s para voltar.
- **Atalho tratado duas vezes** (terminal e janela): com duas abas, Ctrl+Tab parecia não fazer nada.
- **Título da conversa com o `<editor-context>`** que a extensão do estúdio cola na mensagem: cortado.

## Incidente durante os testes

Numa tentativa de responder o diálogo nativo, usei por engano `SendKeys` (que usa `SendInput`) dentro do auxiliar. Isso manda a tecla para a área de trabalho de entrada, ou seja, a tela do Jean, não a oculta. **Um Enter pode ter chegado à janela que estava em primeiro plano na tela do Jean por volta das 09:47 (entre 09:46:34 e 09:47:58).** Assim que percebi, troquei por `TDM_CLICK_BUTTON` mandado só para a janela do diálogo, e o auxiliar não usa mais nenhuma entrada global.

## Pendências e limitações

- **Teste do instalador 0.3.0 pendente.** O `estudio-desktop.exe` de `%LOCALAPPDATA%\Estudio Desktop` (0.2.0, PID 65452) estava rodando, e por isso não instalei. Quando o Jean fechar o app:
  1. Rodar `Estudio Desktop_0.3.0_x64-setup.exe`.
  2. Abrir pelo Menu Iniciar. O `lastFolder` da 0.2.0 vira a primeira aba e o primeiro recente.
  3. Abrir um segundo projeto pelo "+".
  4. Fechar e reabrir o app, e conferir que as conversas voltam.
  5. Medir com `scripts/medir-ram.ps1 -ProcId <PID>`.
- **Com muitas abas, a barra rola.** Uma aba fora da vista que precisa de você só aparece rolando a barra (o leitor de tela anuncia).
- **Estúdio aberto fora do app na mesma pasta:** o app não detecta. Abrir esse projeto pelo seletor ou pelos recentes usa `-c`, que pode pegar a conversa que o outro estúdio está usando. As abas soltas e restauradas não têm o problema, porque voltam pelo id.
- **Depois de `/new`**, enquanto a conversa nova não tem mensagem, o pi ainda não informou o id dela, e a aba volta à conversa anterior se for solta nesse intervalo. É o mesmo que o `-c` faria.
- **Texto não enviado** é uma regra conservadora: digitar e apagar tudo deixa a aba marcada como ocupada até o próximo Enter ou Ctrl+C. Isso só adia a soltura e faz o fechamento perguntar.
- Os testes foram numa área de trabalho oculta, não na tela do Jean.

---

# Entrega anterior: painel da sessão (0.2.0)

## O que mudou (painel da sessão)

| Antes | Agora |
|---|---|
| O painel mostrava o visualizador do BgDesk com as camadas de **todas** as sessões, sempre aberto, mesmo quando o agente testava com o Playwright | Mostra só as telas **desta sessão**: a camada do BgDesk (achada pela chave do `bgdesk.exe mcp` da sessão) e o navegador do Playwright (pelo DevTools). Uma por vez, com abas quando há mais de uma. |
| O navegador do Playwright não aparecia | Aparece ao vivo, no máximo 8 quadros por segundo e só quando a página muda. É só para assistir. |
| A segunda webview ficava sempre ligada | Sem nada visual, o painel diz "Nada visual agora" e não há webview nenhuma além da interface. O visualizador original só abre para **assumir o controle** ou responder a um **pedido de ajuda**, já na camada desta sessão, e fecha sozinho quando o usuário devolve. |
| O painel não reagia ao agente | **Abre sozinho** quando começa um teste visual e nunca fecha sozinho. Se o usuário o fechar, só um pedido de ajuda o reabre, até a próxima sessão. |
| Interface do painel em inglês | Português: "Navegador", "Área de trabalho", estado ("trabalhando", "parada", "precisa de você", "com você"), última ação traduzida e "Sem mudanças há 40 s" quando a imagem está parada |

## Como foi testado

- **Exe de release, de verdade:**
  - Até seis instâncias ao mesmo tempo, cada uma numa área de trabalho Win32 oculta própria (`scripts/desktop-oculto.ps1`, na mesma sessão do Windows do Jean).
  - Cada instância com um perfil de teste próprio (`ESTUDIO_DESKTOP_PERFIL`). Assim nada foi dividido com o app instalado: nem o `config.json`, nem o processo do WebView2.
  - A interface foi lida, clicada (eventos reais de mouse do CDP) e digitada pela porta de depuração do WebView2. Nada tomou o mouse nem o teclado do Jean.
- **O agente real de cada sessão fez os testes visuais.** Pedidos digitados no terminal do app levaram o pi a usar as ferramentas do BgDesk (`launch`, `type`, `screenshot`, `ask_user`) e do Playwright (`browser_navigate`).
- **Imagens compostas** (interface e visualizador nativo juntos) por `PrintWindow`, em [docs/evidencias](docs/evidencias).
- **O app instalado do Jean e a sessão dele não foram tocados.** Durante os testes, uma camada "pi" de outra sessão estava trabalhando ao mesmo tempo, e ficou fora dos painéis de teste. Nenhum `bgdesk down`, e só foram fechadas camadas criadas pelos testes.
- **Memória** com `scripts/medir-ram.ps1` e um registro por minuto de cada processo do WebView2.

## Itens da verificação

| Item pedido | Resultado | Evidência |
|---|---|---|
| Painel abre sozinho num teste visual do **BgDesk** | **Passou** | Sessão com o painel escondido. O agente abriu o Notepad com `launch`, e o painel abriu sozinho com "Área de trabalho · trabalhando" e a imagem ao vivo ([captura](docs/evidencias/painel-area-de-trabalho.png)). O teclado continuou no terminal. |
| Painel abre sozinho num teste do **Playwright** | **Passou** | Sessão B, com o painel escondido. `browser_navigate` para example.com fez o painel abrir sozinho, em cerca de 6 s, com "Navegador · ao vivo · Example Domain — example.com". |
| **Só a camada desta sessão**, com duas sessões abertas | **Passou** | Com duas instâncias do app (A e B), mais a minha sessão de trabalho e uma sessão "pi" de fora dos testes (provavelmente a do app do Jean) trabalhando ao mesmo tempo, cada painel mostrou só a própria camada (`agent-3852e770` em A, `agent-0dd55157` em F). A camada "pi" em uso (`agent-fca2c776`) e a camada `main` da CLI não apareceram em nenhum. B, sem camada, mostrou só o próprio navegador. |
| **Quadro ao vivo do Playwright** | **Passou** | Uma página com um relógio avançou no painel (06:49:46 → 06:49:48 em 2 s). Uma página a 60 fps chegou a 7,4–7,6 quadros/s, o limite ([captura](docs/evidencias/painel-navegador.png)). Uma página parada aparece e depois mostra "Sem mudanças há…". |
| **"Assumir o controle"** abre o visualizador na camada certa | **Passou** | O visualizador abriu em `#/layer/<chave desta sessão>`, sem a query do token na URL, com o teclado no terminal. A barra explica "Clique em Take over…" ([captura composta](docs/evidencias/painel-controle.png)). Com "Take over", o botão vira "Devolver ao agente", e clicar nele fecha o visualizador e devolve a camada. "Hand back" no visualizador também o fecha sozinho, em cerca de 2 s. |
| A trava não deixa ver outras sessões | **Passou** | O botão "voltar" do visualizador e `location.hash = ''` voltaram para a camada desta sessão. |
| **Pedido de ajuda** reabre o painel | **Passou** | O usuário fechou o painel (clique real no botão). Um navegador novo **não** o reabriu. Depois, o `ask_user` do agente reabriu o painel já com o visualizador na camada e o texto do pedido ([captura](docs/evidencias/painel-pedido-de-ajuda.png)). Com "Take over" e "Hand back", o agente recebeu "The user took over and has handed the screen back", e o visualizador fechou sozinho. |
| **Painel sem webview** quando não há nada visual | **Passou** | Sem fonte, a lista de alvos do WebView2 tem só a `ui` ([captura](docs/evidencias/painel-vazio.png)). O visualizador só existe enquanto há controle e some ao fechar (conferido a cada passo pela lista de alvos do CDP). |
| **Token** fora de logs, arquivos e interface | **Passou** | Grep pelo valor real de `web.token`, passado por substituição de processo, sem imprimir. Zero ocorrências em: repositório (fora `target`/`node_modules`), histórico do git, exe de release, instalador 0.2.0, pasta de teste (perfis do WebView2 com as instâncias fechadas, registros, capturas, CSVs) e pastas dos projetos de teste. Controle positivo: o mesmo grep acha o token no `web.token`. Na interface: zero no DOM, no `localStorage`, no `sessionStorage`, no título e nos cookies da `ui` e do visualizador, e nas URLs e títulos expostos pelo DevTools. Depois do redirecionamento, o visualizador fica em `/` sem query. |
| Imagem volta ao reabrir uma tela parada | **Passou** | Esconder e mostrar o painel com a área de trabalho parada mostra a imagem na hora (o último quadro fica guardado). |
| Console da interface | **Passou** | Sem erros nem avisos durante a troca de abas, o controle e a volta. |
| IPC em repouso | **Passou** | Zero chamadas em 30 s com o painel mostrando uma tela parada. Antes da correção eram cerca de 12. |

## RAM (uso longo, antes e depois)

Critério combinado: **WS privado ou commit até 300 MB**. Os valores estão em MB e são só do app (exe, WebView2, OpenConsole); a árvore do estúdio fica de fora.

| Medição | Duração | Commit | WS privado | Observação |
|---|---|---|---|---|
| **Antes, uso real**: app 0.1.0 instalado do Jean, com uma sessão dele trabalhando | 70 min | 245 → 350 (máx. **366**) | 130 → 174 (máx. 186) | O crescimento está no renderer da **interface** (73 → 159 MB nos dois renderers). Ele estabiliza depois de cerca de 40 min, perto de 345–350. A GPU fica em ~115. |
| Antes, equivalente: build nova com o visualizador completo aberto (o painel antigo) | 16 min | 241 → 260 | 116 → 131 | O renderer do visualizador cresce de 60 para 76 MB. |
| **Depois, ocioso**: nada visual | 30 min | 207 → 213 (máx. **214**) | 93 → 100 | Estável. |
| **Depois, ativo**: navegador transmitindo uma página a 60 fps sem parar (pior caso) | 30 min | 257 → 250 (máx. **272**) | 112 → 122 (máx. 125) | Sobe nos primeiros minutos e estabiliza. |
| Depois, ativo, **build final** (instalador 0.2.0), o mesmo pior caso | 15 min | 238 → 245 (máx. 265) | 112 → 118 (máx. 120) | Estável. |
| Depois, uso real de terminal: o agente escrevendo e revisando um app (diffs, markdown) | 8 min | renderer da interface 49 → 43 | — | O renderer não cresceu. O heap JS ficou em 4 MB. |
| App novo recém-aberto | — | 231 | 106 | Antes, 254 com o visualizador. |

**Resultado:** dentro do limite nas duas métricas em todas as medições da build nova. O pior caso medido foi 272 MB de commit (animação contínua por 30 min). O WS privado nunca passou de 125.

O que levou a isso, medido:

| Escolha | Medição |
|---|---|
| Sem o visualizador fixo | −30 a −50 MB no uso normal. O renderer do visualizador crescia com o tempo (60 → 76 MB em 10 min). |
| Canvas 2D **na CPU** para os quadros | Processo de GPU com quadros contínuos: **127 MB** com o canvas na CPU, 376 com `bitmaprenderer`, 378 com o canvas acelerado e 462 com `<img>`. A primeira build, com o canvas acelerado, chegou a 308 MB de commit. |
| Quadros por **memória compartilhada** do WebView2, não pelo `Channel` | Pelo `Channel`, cada quadro grande era uma busca HTTP do IPC. A 60 quadros/s, o processo *browser* foi de 36 para 63 MB e o renderer de 56 para 82 MB em 16 min, subindo sem parar. Pela memória compartilhada, cerca de 10 mil quadros deixaram o *browser* parado em 38 e o renderer em 53. |
| Máximo de 8 quadros/s, um a caminho por vez | A interface desenhou 7,4–7,6 quadros/s com fonte a 60. O app inteiro usou cerca de 13,5% de um núcleo durante a animação contínua. |

**O que fica em aberto sobre o uso longo.**
- No app antigo do Jean, o renderer da **interface** cresceu cerca de 85 MB em 40 min de uso real e depois estabilizou. Isso não foi reproduzido nos testes. O terminal com o agente trabalhando ficou estável, e o pi usa a tela alternativa, então o histórico de 9001 linhas não pesa.
- A suspeita mais forte é o atlas de glifos do WebGL do xterm: ele cresce com a variedade de glifo, cor, fundo e estilo, e passou de 1 para 2 páginas com conteúdo variado. O app agora limpa o atlas quando ele passa de ~32 MB. Essa proteção não chegou a disparar nos testes.
- Se o mesmo crescimento acontecer na build nova, a conta fica: o ocioso de 213 MB, mais os ~85 MB do terminal, dá **~300 MB de commit**. O WS privado ficaria perto de 185, dentro do critério. Vale medir no uso real do Jean depois da instalação: `scripts/medir-ram.ps1`.

## Revisões independentes

Dois subagentes revisaram o código do painel: um de segurança, outro de robustez e uso. Nenhum achou vazamento do token. Corrigi os achados confirmados. Os que ficaram de fora, e o motivo, estão no fim de [DECISOES.md](DECISOES.md).

- **Travas e congelamento:** o ciclo do painel segurava a trava do estado durante a leitura de memória, o HTTP e o `print_link`. Agora são duas travas: uma curta para os comandos e a âncora, outra só da thread do painel. Os comandos passaram a ser assíncronos.
- **O app ligando o BgDesk numa corrida:** o `workplace --print` só roda com o host ligado de fato (PID do `host.json` vivo e sendo `bgdeskw.exe`). O token só é pedido de novo depois de 401/403, com espera crescente.
- **Visualizador órfão ou que não fecha:** cada abertura tem um id. O visualizador fecha quando a camada deixa de ser desta sessão, quando a sessão acaba ou quando o BgDesk desliga, e não entra em laço de redirecionamento.
- **Trava da âncora:** só a primeira carga pode ter `/?t=`; depois, só `/`, sem query e com a âncora da camada, usando a porta guardada.
- **Fonte de chave errada:** só o `bgdesk.exe mcp` instalado conta, com exatamente uma chave por processo. Os argumentos são lidos com `CommandLineToArgvW`.
- **Caminho de rede:** a pasta de perfil do Chrome só é lida se for local.
- **`unsafe`:** buffer alinhado para `UNICODE_STRING`, nova tentativa com o tamanho certo e limites conferidos.
- **Quadros:** contrapressão, um por vez; o último quadro fica guardado; nada de quadros com a janela minimizada nem durante o arrasto do divisor.
- **Troca de sessão:** geração da sessão nos retratos e controle zerado em toda sessão nova.
- **URL do navegador** nos eventos sem query nem âncora; `data:` aparece como "página gerada".
- **Uso:**
  - "Abrindo…" no botão;
  - a aba escolhida é respeitada;
  - números fixos para as telas;
  - "Devolver ao agente" quando o controle está com o usuário;
  - aviso de outra tela pedindo ajuda;
  - o motivo quando o navegador não pode aparecer (variável já definida ou Playwright sem `--isolated`).
- **Encontrado no teste final:** com `everyNthFrame: 2`, uma página parada nunca aparecia. Voltou para 1.

## Da primeira entrega (continua valendo)

O terminal (pi 1.8 com digitação, acentos, redimensionamento, Ctrl+C/Ctrl+V como no WT), a troca de pasta sem processos órfãos, a confirmação ao fechar, o ConPTY atual junto com o app, as três barreiras de IPC da webview remota e o seletor de pasta foram testados na primeira entrega. Nada disso mudou nesta entrega, e a regressão do terminal passou nos testes acima: o pi abriu, recebeu e executou todos os pedidos digitados. As capturas `bgdesk-desligado.png` e `bgdesk-ligando.png` são da versão anterior: aquele estado do painel deixou de existir.

## Pendências e limitações

- O instalador 0.2.0 foi instalado pelo Jean depois desta entrega.
- **A porta de depuração do navegador do agente**, sem senha, fica aberta em 127.0.0.1 enquanto ele está aberto. Qualquer programa local, de qualquer usuário desta máquina, pode comandá-lo. Esse risco foi aceito na decisão 8 e está detalhado em DECISOES.md. O app só abre a porta se o Playwright do estúdio usar `--isolated`.
- **Só sessões abertas pelo app aparecem no painel.** Um estúdio aberto no Windows Terminal não tem `PLAYWRIGHT_MCP_CONFIG` e não é descendente do app.
- **O controle pelo visualizador do BgDesk é em inglês e pede um segundo clique ("Take over")**, porque a página é do BgDesk e a decisão 3 proíbe injetar script nela. A barra do app explica o passo.
- **Testado numa área de trabalho oculta**, não na tela do Jean: o uso de GPU com a janela visível num monitor grande pode ser um pouco maior.
- O seletor de pasta, os atalhos que dependem de tecla física (Shift+Enter) e a mudança de DPI entre monitores continuam como na primeira entrega.
