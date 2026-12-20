# Tarefa: vários projetos em abas e conversa retomada ao abrir

> **Histórico.** Pedido original desta etapa, já cumprido. Não é instrução atual: o estado do projeto está em [ESTADO.md](../ESTADO.md) e as decisões em [DECISOES.md](../../DECISOES.md).

O Estúdio Desktop já funciona com um projeto por vez (veja `RELATORIO.md`, `DECISOES.md` e `docs/PAINEL.md`). Esta tarefa troca o modelo de uma pasta por vez por abas de projeto e faz cada projeto retomar a última conversa. Use as skills `ux-heuristics` e `design-everyday-things` nas escolhas de interface e cite os princípios que sustentam cada uma.

Você roda em turnos. Escolha técnica com resposta certa você decide e registra em `DECISOES.md`. Escolha de produto ou trade-off sem resposta técnica certa: encerre o turno com a pergunta numerada, as opções e a sua recomendação, e pare. Não pergunte o que dá para descobrir lendo, rodando ou medindo.

## Decisões do Jean (já tomadas)

1. **Ao abrir um projeto, a última conversa dele continua.** O app chama `estudio.cmd -c`. O `estudio.cmd` repassa os argumentos ao pi (`%*`), então ele continua sem alteração. Para começar do zero, o usuário usa `/new` dentro do estúdio. Confirme o que o pi faz com `-c` numa pasta sem conversa anterior.
2. **Vários projetos abertos ao mesmo tempo, em abas.** Cada aba tem o seu terminal e a sua sessão do estúdio, e todas continuam rodando quando não estão visíveis.
3. **Aba parada sai da memória, igual ao OhMyGame.** O Jean quer o mesmo comportamento e o mesmo tempo do OhMyGame. No daemon do OhMyGame (`dist/daemon/agent.js`, `#releaseIdleSessions`, por volta da linha 2179, e `IDLE_SESSION_MS = 15 * 60_000` na linha 2297), a cada minuto, a conversa parada há 15 minutos é descartada da memória e recarregada do arquivo na próxima mensagem. A conversa só conta como parada se não estiver ocupada: sem turno ativo, sem mensagem na fila e sem mudança em andamento. Ocupada, o relógio dela recomeça. Para agentes que rodam como processo externo (Claude Code, Codex, OpenCode), o OhMyGame usa outro relógio: `agent-runtimes/native-session.js:20`, `IDLE_PROCESS_MS = 10 * 60_000`, e o comentário em :410-415 diz que o processo parado é encerrado e o próximo "resumes the same native session". O estúdio numa aba é esse caso, então vale 10 minutos. Aqui, o equivalente é encerrar a árvore do estúdio da aba parada há 10 minutos e reabrir com `estudio.cmd -c` quando o usuário voltar a ela. Defina "ocupada" para o estúdio pelo que dá para observar e registre em `DECISOES.md`: agente trabalhando, teste visual aberto, texto digitado e não enviado, e o que mais você achar. O código extraído do OhMyGame está em `%USERPROFILE%\AppData\Local\Temp\claude\371f4f34fd2069c8\a77562a1-c2de-4e13-88e2-46ac70819332\scratchpad\omg-asar\dist\daemon` (Apache 2.0). Mostre na aba que ela foi solta, e meça quanto a reabertura demora.

## Otimizações do OhMyGame para aplicar no app

O Jean quer copiar o máximo das otimizações do OhMyGame. Estas valem para o app e entram nesta tarefa. Os caminhos são relativos a `%USERPROFILE%\AppData\Local\Temp\claude\371f4f34fd2069c8\a77562a1-c2de-4e13-88e2-46ac70819332\scratchpad\omg-asar\dist`. Leia o trecho citado antes de implementar e registre em `DECISOES.md` o que copiou, o que adaptou e por quê.

1. **Uma aba de fundo ociosa no máximo.** `daemon/preview.js:20` `MAX_UNUSED_PREVIEWS = 1` e `collectIdle` (:158-189): além do relógio, só uma sessão sem uso sobrevive, e a mais antiga é encerrada na hora. Aba ativa e aba ocupada nunca contam como ociosas.
2. **Painel parado com a janela minimizada ou oculta.** `desktop/main.js:1240-1241` e `desktop/browser-views.js:436-447`: as vistas param de desenhar quando a janela é escondida ou minimizada. Aqui, `updateWatch()` (`src/main.js`) olha só `panelVisible`. Faça parar o screencast do Playwright e o acompanhamento do BgDesk também com a janela minimizada, e confira se o WebView2 informa isso em `document.visibilityState`. Se não informar, use o evento de janela do Tauri.
3. **Encerrar a árvore inteira, sem órfãos, mesmo depois de crash.** `daemon/process-lifecycle.js:14-48`: `taskkill /t`, espera 3 s, depois `/t /f`. `daemon/agent-runtimes/process-recovery.js:9-14`: identifica processo pela hora de início mais o executável, para não matar um PID reaproveitado. Avalie também um Job Object do Windows com `KILL_ON_JOB_CLOSE`, para que um crash do app não deixe estúdios órfãos (ideia nossa, não vem do OhMyGame).
4. **Limite de quedas.** `daemon/extension-hosts.js:35-36` e :890-897: 3 quedas em 5 minutos desligam o plugin em vez de relançar sem fim. Se o estúdio de uma aba cair 3 vezes em 5 minutos, não relance sozinho e mostre o erro na aba.
5. **Buffers com limite.** `desktop/playtest-driver.js:9-17` e `daemon/plugin-logs.js:4-6`. Com abas, o scrollback de cada xterm multiplica. Meça quanto custa uma aba solta e escolha se o xterm dela é descartado ou mantido com menos linhas.
6. **Título da conversa sem ler o arquivo inteiro.** `daemon/conversation-cache.js:159-160` lê só 64 KB do começo e do fim do arquivo. Se a aba ou a lista de recentes mostrar o nome da conversa, leia assim.
7. **Menos trabalho com a janela oculta.** O renderer do OhMyGame só atualiza ao ficar visível, no máximo a cada 60 s (`renderer/assets/games-*.js`, `visibilityState`). O tracker do app roda a cada 1 s (`src-tauri/src/lib.rs`, por volta da linha 217). Reduza a frequência com a janela oculta ou minimizada.

Fora desta tarefa: `backgroundThrottling: false` (no OhMyGame serve só para janelas de jogo escondidas que precisam continuar desenhando) e `disableHardwareAcceleration()` (é só um modo de recuperação depois de 3 quedas do processo de GPU).

## Fatos já verificados

- O pi grava cada conversa em `%USERPROFILE%\.pi-estudio\agent\sessions\<pasta codificada>\*.jsonl`. Dentro do estúdio existem `/resume`, `/new`, `/name`, `/tree` e `/fork`.
- Hoje o app chama `estudio.cmd` sem argumentos (`src-tauri/src/pty.rs`, por volta da linha 78) e grava só a última pasta (`lastFolder` em `config.json`).
- RAM por sessão do estúdio, medida em 2026-12-05 em MB privados:
  - sem navegador aberto: cerca de 280 (pi cerca de 110 a 120, codegraph cerca de 80, Playwright MCP cerca de 60 parado, BgDesk MCP 6, processos `cmd` cerca de 20);
  - durante um teste com o Chromium do Playwright aberto: mais cerca de 235.

  O Playwright agora é chamado direto pelo `node`, sem `npx`, que custava mais 147 MB por sessão.
- Referência: o OhMyGame com um projeto aberto soma 1.730 MB privados.

## O que entregar

1. Abas de projeto: abrir um projeto numa aba nova (com o seletor de pasta e com uma lista de projetos recentes), alternar entre abas sem perder o estado do terminal e fechar uma aba, encerrando só a árvore do estúdio dela.
2. A lista de projetos recentes, gravada em `config.json`.
3. O painel lateral, da tarefa `TAREFA-PAINEL.md`, segue a aba ativa: mostra a camada do BgDesk e o navegador do Playwright da sessão daquela aba, e o comportamento de abrir sozinho vale para a sessão da aba ativa. Quando outra aba pedir ajuda ou começar um teste visual, mostre isso na própria aba, sem trocar de aba sozinho.
4. Medição de RAM com 1, 2 e 3 abas, separando o app das sessões do estúdio. O app sozinho continua até 300 MB (WS privado ou commit) com 3 abas. Se não couber, mostre a medição e o motivo.
5. As perguntas de produto que aparecerem. Exemplos: o que acontece ao fechar uma aba com o agente trabalhando; se as abas abertas voltam ao reabrir o app; se existe um limite de abas.
6. Depois das respostas: implementação, testes reais com o app rodando, commits locais sem push e sem coautor, e `RELATORIO.md` e `DECISOES.md` atualizados.

## Testes obrigatórios

- Duas abas de projetos diferentes trabalhando ao mesmo tempo, cada uma com a sua conversa.
- Fechar e reabrir o app: cada projeto retoma a última conversa dele.
- Fechar uma aba não deixa processo órfão e não afeta as outras.
- Uma aba com teste visual enquanto outra está ativa: o painel não troca de sessão sozinho.
- Token do BgDesk fora de logs, arquivos e interface.
- Instalador gerado e testado de ponta a ponta, desde que o app instalado esteja fechado. Confira antes se há algum `estudio-desktop.exe` rodando de `%LOCALAPPDATA%\Estudio Desktop`. Se houver, não instale e deixe isso registrado como pendente.

## Restrições que continuam valendo

- Não modifique `estudio.cmd`, `%USERPROFILE%\.pi-estudio`, o pi, nem a instalação ou o código do BgDesk.
- Não use `bgdesk down` nem feche camadas que não foram criadas pelos seus testes.
- Não use o anode. Ele está reservado para outro processo do Jean.
- Testes de interface sem tomar o mouse e o teclado do Jean.
- Uma build do cargo por vez, com `-j 4`, e feche cada instância de teste assim que terminar.
