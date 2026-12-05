# Relatório: Estúdio Desktop

App Tauri 2 para Windows 11. À esquerda fica um terminal real (xterm.js com ConPTY) que executa `estudio.cmd` sem alteração. À direita, um painel recolhível mostra **a tela que o agente desta sessão está usando agora**: o navegador do Playwright ou a camada do BgDesk desta sessão, ao vivo. As escolhas técnicas e as decisões de produto estão em [DECISOES.md](DECISOES.md). A análise do painel, com as skills de UX, está em [docs/PAINEL.md](docs/PAINEL.md).

**Instalador:** `src-tauri\target\release\bundle\nsis\Estudio Desktop_0.2.0_x64-setup.exe` (1,8 MB, NSIS, por usuário, pt-BR). Para gerar de novo: `npm install` e `npm run build`. **Ainda não foi instalado.** O Jean estava usando a versão 0.1.0 instalada, e o teste do instalador fica pendente (ver o fim deste relatório).

## O que mudou nesta entrega (painel da sessão)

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

- **Teste do instalador 0.2.0 pendente.** Pedido do Jean: o app 0.1.0 está em uso, com uma sessão do estúdio, e não foi instalado por cima nem desinstalado. Quando ele fechar o app:
  1. Rodar `Estudio Desktop_0.2.0_x64-setup.exe`.
  2. Abrir pelo Menu Iniciar.
  3. Pedir ao agente um teste com o Playwright e um com o BgDesk, e conferir que o painel abre sozinho.
  4. Medir com `scripts/medir-ram.ps1`.
- **A porta de depuração do navegador do agente**, sem senha, fica aberta em 127.0.0.1 enquanto ele está aberto. Qualquer programa local, de qualquer usuário desta máquina, pode comandá-lo. Esse risco foi aceito na decisão 8 e está detalhado em DECISOES.md. O app só abre a porta se o Playwright do estúdio usar `--isolated`.
- **Só sessões abertas pelo app aparecem no painel.** Um estúdio aberto no Windows Terminal não tem `PLAYWRIGHT_MCP_CONFIG` e não é descendente do app.
- **O controle pelo visualizador do BgDesk é em inglês e pede um segundo clique ("Take over")**, porque a página é do BgDesk e a decisão 3 proíbe injetar script nela. A barra do app explica o passo.
- **Testado numa área de trabalho oculta**, não na tela do Jean: o uso de GPU com a janela visível num monitor grande pode ser um pouco maior.
- O seletor de pasta, os atalhos que dependem de tecla física (Shift+Enter) e a mudança de DPI entre monitores continuam como na primeira entrega.
