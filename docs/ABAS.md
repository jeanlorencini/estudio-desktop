# Abas de projeto e conversa retomada

Análise da tarefa [TAREFA-ABAS.md](historico/TAREFA-ABAS.md), com as skills `ux-heuristics` (Nielsen, Krug) e `design-everyday-things` (Norman). As decisões técnicas estão em [DECISOES.md](../DECISOES.md), na seção "Abas de projeto".

**Situação:** implementado e testado (versão 0.3.0). As respostas do Jean estão na seção 6 (1a, 2a, 3a, 4a) e nas decisões de produto 9 a 12 do DECISOES.md. Os testes e a RAM estão no [RELATORIO.md](../RELATORIO.md). A seção 7 diz o que mudou em relação a este plano por causa dos testes.

## 1. Diagnóstico do modelo atual

Hoje o app trabalha com uma pasta por vez. Trocar de projeto encerra a sessão, e a conversa só volta se o usuário souber usar `/resume`.

| # | Problema | Princípio violado | Gravidade (0–4) |
|---|---|---|---|
| 1 | Trocar de projeto mata o agente que estava trabalhando no outro | **Nielsen 3, controle e liberdade:** não dá para deixar um trabalho rodando e ir ver outro. **Norman, modelo conceitual:** o modelo do Jean ("cada projeto tem o seu agente") não bate com o do app ("existe um agente, que muda de pasta"). | 3 |
| 2 | Ao abrir, o estúdio começa uma conversa nova | **Nielsen 6, reconhecer em vez de lembrar:** é preciso lembrar que existe `/resume` e qual conversa era a certa. | 3 |
| 3 | Só a última pasta é lembrada | **Nielsen 6 e 7:** sem lista de recentes, cada troca passa pelo seletor do sistema, que nesta máquina demora alguns segundos para abrir. | 2 |

## 2. O que foi verificado (medido, não suposto)

### O `-c` do pi (decisão 1 do Jean)

O pi instalado é o 1.8.0. Li o código e testei de verdade num ConPTY sem janela (sonda em `%TEMP%\estudio-abas`), usando o `estudio.cmd` sem nenhuma alteração.

- **Pasta sem conversa anterior:** `SessionManager.continueRecent` não acha arquivo e cria uma sessão nova, como se não houvesse `-c`. O pi cria só a pasta da sessão, e o `.jsonl` só nasce com a primeira mensagem (`_persist` espera a primeira mensagem do usuário ou da resposta). Testado: a pasta ficou vazia depois de abrir e sair, e o arquivo apareceu depois da primeira mensagem.
- **Pasta com conversa:** o `-c` abriu a mesma sessão (`01a2460a-…`) e desenhou o histórico.
- **Qual conversa o `-c` escolhe:** a de `mtime` mais recente na pasta de sessões do projeto. Os subagentes do estúdio rodam com `--no-session` e não entram nessa disputa.
- **Caso de borda:** depois de `/new`, enquanto a conversa nova não tem mensagem, ela não existe no disco. Se o estúdio for reaberto nesse intervalo, o `-c` volta para a conversa anterior.

### O pi informa o próprio estado

Isto não estava previsto na tarefa e muda o desenho.

- **OSC 7501, Program Status** (documentado em `docs/terminal-setup.md` do pi): o pi informa `working` (turno, compactação ou ferramenta esperando, inclusive `questionnaire` e `ask_user`), `blocked` (um diálogo ou login esperando por você), `done`, `error` e `idle`.
  - Ele só manda os relatórios se o terminal responder à consulta ou se `PI_PROGRAM_STATUS=1` estiver definida, o mesmo tipo de ajuste documentado que o app já usa com `PI_HYPERLINKS=1`.
  - Medido: `idle` chegou em 0,73–0,92 s depois de abrir, `working` 9 ms depois do Enter e `done` no fim do turno.
  - Os relatórios não levam o conteúdo da conversa.
- **OSC 7577, Program Resume:** com `OSC7577_TOKEN` no ambiente, o pi informa o comando exato para voltar à sessão: `pi --agent-dir … --session <id> …`, mais o PID dele. Ele manda isso ao abrir, ao retomar e depois da primeira mensagem de uma sessão nova, e apaga ao sair.

### Tempo de reabertura (pi sozinho, sem o app)

| Conversa | Pronto (`idle`) | Histórico desenhado | `/quit` até sair |
|---|---|---|---|
| 48 KB | 0,73–0,80 s | ≈ 1,0 s | 1,4 s |
| 26 MB (cópia de uma conversa real, feita pelo `--fork` do pi) | 0,82–0,92 s | ≈ 1,5 s | 2,1 s |

Cinco medições. A conversa original não foi alterada: o tamanho e a data dela ficaram iguais. Com o app, entram o ConPTY e o xterm, e o tempo final vai ser medido na implementação.

### RAM de uma sessão (o que soltar uma aba devolve)

WS privado / commit, em MB, sem navegador aberto:

| Processo | Conversa de 48 KB | Conversa de 26 MB |
|---|---|---|
| pi (node) | 58,9 / 99,7 | **144,6 / 193,3** |
| codegraph (3 nodes) | 71,9 / 98,3 | 72,9 / 100,1 |
| Playwright MCP | 48,9 / 56,8 | 49,6 / 56,6 |
| bgdesk mcp, cmd, conhost | 9,3 / 17,9 | 9,3 / 17,6 |
| **Total** | **189 / 273** | **276 / 368** |

Com o Chromium do Playwright aberto, a sessão gasta cerca de 235 MB a mais (medição da tarefa). **Soltar uma aba devolve de 190 a 510 MB.** O pi guarda a conversa inteira na memória, como diz o comentário do OhMyGame.

### Crash do app: sobram órfãos?

Simulei a queda do app: matei à força (`taskkill /f`, sem `/t`) o processo dono do ConPTY com uma sessão aberta.

- Sem navegador, os 10 processos da árvore terminaram em menos de 6 s.
- Com o Chromium do Playwright aberto, os 18 processos terminaram em menos de 8 s.

Fechar o pseudoconsole derruba os clientes do console. Os servidores MCP, que têm console próprio, saem quando o stdin fecha, e o Chromium sai quando o pipe do Playwright fecha. O teste com o exe do app (OpenConsole próprio) vai ser repetido na implementação.

### O host do BgDesk pode nascer dentro da árvore de uma aba

O `bgdesk.dll` tem `StartHost` com `Process.Start`. Quando uma sessão usa o BgDesk desligado, o `bgdeskw.exe` nasce como descendente do `bgdesk.exe mcp` daquela aba. Isso decide o Job Object (ver DECISOES.md) e a limpeza ao fechar uma aba: **o `bgdeskw.exe` nunca é encerrado pelo app**, porque ele leva as camadas de todas as sessões.

### Janela minimizada e `document.visibilityState`

Testado com o exe de release numa área de trabalho oculta, usando `ShowWindow` e o DevTools:

- **Minimizar** muda `document.visibilityState` para `hidden` e dispara `visibilitychange`. Restaurar volta para `visible`.
- **Esconder** (`SW_HIDE`) não muda nada: a página continua `visible`. O wry não mexe no `IsVisible` do controller (conferido no código do wry 0.58.2).

Conclusão: o `updateWatch()` atual já para os quadros com a janela minimizada, porque ele já olha `document.hidden` desde o commit caddc10. A tarefa citava só `panelVisible`. Para a janela escondida, o Rust passa a consultar `is_visible()` e `is_minimized()` (ver DECISOES.md).

### Custo de um terminal por aba

O pi usa a tela alternativa (`?1049h`), então o histórico de 9001 linhas quase não enche. Medido no Chromium com o xterm 6, 140 colunas:

| Conteúdo | Memória das linhas (ArrayBuffers) |
|---|---|
| Saída real do pi (tela alternativa) | **0,13 MB** |
| Histórico normal cheio, 9001 linhas | 14,5 MB |
| Histórico normal cheio, 1000 linhas | 1,7 MB |

Cada terminal também custa cerca de 1,3 MB de heap JS. O que pesa de verdade é o renderizador WebGL: cada instância tem o seu contexto e o seu atlas de glifos, limitado a cerca de 32 MB pelo app. A decisão está em DECISOES.md.

## 3. Desenho proposto

**Modelo conceitual, em uma frase para o Jean:** "Cada aba é um projeto com o seu estúdio. Ele continua trabalhando quando você troca de aba, e a conversa volta quando você reabre."

### Barra de cima

```
[■ meu-app ●] [■ outro-app ◐] [☾ loja] [+]            ● Navegador ao vivo  [Painel Ctrl+Shift+B]
```

- **As abas ficam onde hoje está o botão da pasta**, com o nome da pasta. A dica mostra o caminho completo, o nome da conversa e o estado numa frase.
  - **Krug, nomes claros:** o nome da pasta é o nome que o Jean dá ao projeto.
  - **Nielsen 6:** o projeto é reconhecido pelo nome, não lembrado pelo caminho.
- **A aba ativa tem destaque e uma linha de acento** ("você está aqui", o teste do porta-malas de Krug). O título da janela continua "projeto — Estúdio".
- **O "×" fica sempre visível na aba ativa e na aba com foco**, e nas outras aparece ao passar o mouse. O clique do meio também fecha, como em navegadores e no WT. Diagnóstico de `ux-heuristics`: "funciona sem hover?".
- **"+" abre um menu** com "Abrir pasta…" e os projetos recentes, até 10:
  - cada recente mostra o nome, o caminho, o título da conversa e "há 2 h";
  - um projeto já aberto aparece como "aberta", e clicar nele vai para a aba dele.
  - **Nielsen 6 e 7:** recentes em vez do seletor do sistema, que é lento.
  - **Norman, restrição:** o mesmo projeto não abre em duas abas (ver DECISOES.md).
- **Sem nenhuma aba aberta**, a tela inicial mostra "Abrir pasta do projeto" e a mesma lista de recentes.
- **Atalhos iguais aos do Windows Terminal do Jean** (Nielsen 4, consistência externa):
  - Ctrl+Tab e Ctrl+Shift+Tab alternam;
  - Ctrl+Shift+T abre o menu do "+";
  - Ctrl+Shift+W fecha a aba.
  - Ctrl+W e Ctrl+T ficam com o pi, que usa os dois. Conferi a tabela de atalhos dele: os quatro do WT estão livres.

### Estado de cada aba (um sinal por vez, na ordem)

| Estado | Sinal na aba | Fonte |
|---|---|---|
| Precisa de você | "!" na cor de alerta (a mesma do painel) e a frase na dica | `ask_user` do BgDesk ou `blocked` do pi |
| Teste visual | Ícone de tela | Fontes do painel na árvore da aba |
| Trabalhando | Ponto pulsante (parado com movimento reduzido) | `working` do pi |
| Terminou e você não viu | Ponto cheio | `done` ou `error` numa aba de fundo, até ela ser aberta |
| Solta | Nome esmaecido, ícone de lua e a dica "Solta às 14:32 para liberar memória. Clique para continuar a conversa." | Relógio de 10 min ou limite de uma aba ociosa |
| Caiu | "×" vermelho e a dica com o erro | 3 quedas em 5 min |

- **Nielsen 1, visibilidade do estado:** o Jean vê de longe qual aba trabalha, qual terminou e qual precisa dele, sem abrir nenhuma.
- **Jean, decisão 3:** nada troca de aba sozinho.
- **Norman, feedback dosado:** um sinal por aba, não um painel de alertas.
- O anúncio para leitor de tela usa `aria-live`, só para "precisa de você".

### Voltar a uma aba solta

O estúdio reabre sozinho ao abrir a aba (decisão do Jean). Por cerca de 1,5 s, o terminal mostra "Continuando a conversa…".

- **Norman, tempos de resposta:** acima de 1 s, mostrar que algo está acontecendo.
- Se a aba caiu 3 vezes em 5 min, ela não reabre sozinha. Mostra o que aconteceu e o botão "Tentar de novo" (Nielsen 9).

### Painel

O painel segue a aba ativa: mostra as fontes da sessão dela, e o "abre sozinho" vale para ela.

- Uma aba de fundo que começa um teste visual ou pede ajuda só ganha o sinal na própria aba (decisão 3 do Jean).
- Ao abrir uma aba com um teste visual que começou enquanto ela estava de fundo, o painel abre como se o teste começasse agora. A trava "o usuário fechou o painel" passa a valer por aba.

## 4. "Ocupada" (a aba nunca é solta enquanto está assim)

Tudo é observável pelo app, sem mudar o pi nem o estúdio:

1. **O pi diz `working` ou `blocked`** (OSC 7501). Isso cobre:
   - o turno do agente, a compactação e os subagentes;
   - ferramenta esperando o usuário (`questionnaire` e `ask_user` mantêm o turno ativo);
   - diálogos e logins.
2. **O estúdio está abrindo ou reabrindo**, antes do primeiro relatório.
3. **Teste visual aberto:** a aba tem uma fonte no painel (navegador do Playwright ou camada do BgDesk da árvore dela), ou o visualizador do BgDesk está aberto para ela.
4. **Texto digitado e não enviado.**
   - Qualquer entrada do usuário depois do último envio marca a aba. Enter, Ctrl+C ou o pi passar a `working` desmarcam.
   - É uma regra conservadora: um falso positivo, como uma seta para cima que trouxe um texto do histórico, só adia a soltura e nunca apaga texto.
5. **Um processo do projeto rodando na árvore da aba**, como um servidor de desenvolvimento que o agente deixou ligado.
   - Conta tudo o que não for o conjunto conhecido: `cmd`, pi, codegraph, Playwright MCP, `bgdesk.exe mcp`, conhost/OpenConsole e o Chromium do Playwright.
   - Soltar a aba mataria esse processo.

Não contam como ocupada: `done`, `error`, `idle` e estúdio encerrado.

**Os relógios (copiados do OhMyGame):**
- Enquanto a aba está ativa ou ocupada, o "último uso" dela é agora.
- Uma aba de fundo parada há **10 min** é solta.
- **Uma aba de fundo ociosa no máximo:** ao sair de uma aba e a cada 10 s, se houver duas ou mais abas de fundo ociosas com o estúdio rodando, a que ficou ociosa há mais tempo é solta na hora.

## 5. Otimizações do OhMyGame: o que entra

| Item | No OhMyGame | Aqui |
|---|---|---|
| 1. Uma ociosa no máximo | `preview.js` `MAX_UNUSED_PREVIEWS = 1`; `collectIdle` ordena por `idleSince` e para a mais antiga; roda a cada 10 s e ao sair de um projeto | **Copiado**, com a mesma ordem e os mesmos momentos. "Sem lease" vira "aba de fundo e não ocupada". |
| Relógio de 10 min | `native-session.js` `IDLE_PROCESS_MS`; `#releaseIdleSessions` faz `lastUsed = now` enquanto está ocupada | **Copiado.** A varredura é a mesma de 10 s, e não de 60 s, para a soltura não atrasar até 1 min depois da hora. |
| 2. Parar o painel com a janela minimizada | `browser-views.js`: `visible` exige `!parent.isMinimized()` e `isVisible()` | **Já acontece** com a janela minimizada (`document.hidden`, medido acima). Falta a janela escondida: o Rust consulta `is_visible()` e `is_minimized()` e corta os quadros. |
| 3. Encerrar a árvore inteira | `process-lifecycle.js`: `taskkill /t`, espera 3 s, depois `/t /f`; `process-recovery.js`: identidade pela hora de início e pelo executável | **Adaptado:** fecha o pseudoconsole, que equivale ao pedido educado (`CTRL_CLOSE` para os clientes), espera até 3 s e encerra os descendentes que sobraram, conferidos pelo PID, pela hora de criação e pelo executável, **exceto o `bgdeskw.exe`**. Job Object: avaliado e descartado (DECISOES.md). |
| 4. Limite de quedas | `extension-hosts.js`: 3 quedas em 5 min desligam o plugin até religar | **Copiado.** Depois de 3 quedas em 5 min, a aba não relança sozinha, mostra o erro e oferece "Tentar de novo". |
| 5. Buffers com limite | `playtest-driver.js` `MAX_LOGS = 100`; `plugin-logs.js` 500 entradas de até 2.000 caracteres | **Adaptado:** o terminal de uma aba solta é descartado. As abas vivas mantêm as 9001 linhas do WT, que custam 0,13 MB com o pi. No Rust, os quadros guardados e os relatórios do pi são por aba e saem quando ela é solta ou fechada. |
| 6. Título sem ler o arquivo inteiro | `conversation-cache.js`: 64 KB do começo e 64 KB do fim | **Copiado** para a lista de recentes e a dica da aba. O começo dá o cabeçalho e a primeira mensagem; o fim dá o `/name` mais recente e a data. Arquivos reais chegam a 26 MB. |
| 7. Menos trabalho com a janela oculta | Renderer só atualiza ao ficar visível, no máximo a cada 60 s | **Copiado:** com a janela minimizada ou escondida, o ciclo do painel roda a cada 60 s e não a cada 1 s, e acorda na hora quando a janela volta. Os relatórios do pi chegam pelo próprio terminal e não dependem desse ciclo. |

## 6. Perguntas de produto (respondidas: 1a, 2a, 3a, 4a)

1. **Fechar uma aba (ou a janela) com algo em andamento.** "Em andamento" é a definição de ocupada da seção 4.
   - (a) Confirma só quando a aba está ocupada e diz o motivo ("O agente está trabalhando", "Há texto não enviado", "Um servidor do projeto está rodando"). Aba parada fecha direto, e a conversa fica salva.
   - (b) Confirma sempre.
   - (c) Nunca confirma.
   - **Recomendação: (a).** Nielsen 5 (prevenção de erro) onde há perda real. A skill `ux-heuristics` também lembra que confirmações que aparecem sempre passam a ser clicadas sem ler. Na janela, o diálogo lista só as abas ocupadas.
2. **As abas voltam ao reabrir o app?**
   - (a) Voltam todas, na mesma ordem e com a mesma aba ativa. Só a ativa liga o estúdio; as outras voltam soltas e abrem ao clicar.
   - (b) Voltam todas, cada uma com o seu estúdio ligado.
   - (c) Não voltam: só o último projeto abre, como hoje, e os outros ficam nos recentes.
   - **Recomendação: (a).** É o modelo de abas de navegador e do WT (Nielsen 4). Com (b), o limite de uma ociosa soltaria quase todas logo em seguida.
3. **Limite de abas.**
   - (a) Sem limite fixo: as abas soltas custam só o espaço na barra, e a barra rola quando não cabe.
   - (b) Limite fixo, por exemplo 8.
   - **Recomendação: (a).** A memória já é controlada pela soltura: ficam vivas a ativa, as ocupadas e uma ociosa. Um limite fixo só barraria o Jean sem economizar nada. Cada aba ocupada ao mesmo tempo custa de 190 a 510 MB; isso fica visível no estado de cada aba.
4. **Ao reabrir uma aba solta ou restaurada, voltar exatamente à conversa que estava nela?**
   - (a) Sim: o app guarda o id da sessão que o próprio pi informa (OSC 7577) e reabre com `estudio.cmd --session <id>`. O `-c` fica para quando não há id, como ao abrir um projeto pelo seletor ou pelos recentes.
   - (b) Sempre `estudio.cmd -c`, como está escrito na tarefa.
   - **Recomendação: (a).** É o que o OhMyGame faz: o processo novo "resumes the same native session". O `-c` pega a conversa mais recente da pasta, e erra a aba em dois casos que acontecem aqui:
     - outro estúdio, no Windows Terminal por exemplo, conversou na mesma pasta depois;
     - o Jean usou `/resume` para voltar a uma conversa antiga e ainda não mandou mensagem nela.
     - O `estudio.cmd` continua sem alteração, porque ele repassa `%*`.

## 7. O que mudou em relação ao plano (achado nos testes)

- **WebGL só na aba ativa vazava memória.** Descartar e recriar o contexto a cada troca deixava a GPU do WebView2 crescendo: de 214 para 366 MB de commit em 10 trocas. Agora cada aba viva tem o seu contexto, e ele é devolvido na hora (`WEBGL_lose_context`) quando a aba é solta ou fechada. Detalhes em DECISOES.md.
- **Uma queda reabre sozinha a mesma conversa**, até 3 vezes em 5 minutos. Sem isso, o limite de quedas do OhMyGame nunca teria efeito, porque nada relançava sozinho.
- **Janela escondida:** o `is_visible()` do Tauri não vê uma janela escondida por fora. O Rust pergunta ao Windows (`IsWindowVisible`) e confere a cada segundo, para os quadros voltarem assim que a janela reaparece.
- **Texto não enviado:** as respostas do terminal às consultas do pi passavam por "texto digitado". Agora tudo o que começa com ESC fica fora da conta, menos a colagem.
- **Atalhos:** o mesmo `keydown` era tratado no terminal e de novo na janela, e com duas abas Ctrl+Tab parecia não fazer nada.

### Diagnóstico rápido depois da implementação

- **ux-heuristics: 9/10.**
  - Nielsen 1: cada aba mostra o estado dela (trabalhando, teste visual, precisa de você, terminou, solta, caiu), e a dica diz em palavras.
  - Nielsen 3: fechar aba parada não pergunta; com algo em andamento, pergunta e diz o motivo.
  - Nielsen 4: atalhos do Windows Terminal e clique do meio para fechar.
  - Nielsen 6: recentes com o título da conversa, no "+" e na tela inicial.
  - Nielsen 9: o cartão da queda diz o que houve e oferece "Tentar de novo".
  - O ponto que falta: com muitas abas, a barra rola, e uma aba fora da vista que precisa de você só aparece rolando. O anúncio para leitor de tela cobre só quem usa leitor de tela.
- **design-everyday-things: 9/10.**
  - Modelo conceitual: cada aba é um projeto com o seu estúdio, e a conversa volta.
  - Feedback: "Continuando a conversa…" enquanto reabre, cerca de 0,7 s.
  - Restrição: o mesmo projeto não abre em duas abas; o recente aparece como "aberta" e leva à aba.
  - Mapeamento: o painel é sempre da aba à vista.
  - O mesmo ponto da barra rolando tira 1.

