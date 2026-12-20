# Tarefa: painel que mostra só o que o agente desta sessão está usando

> **Histórico.** Pedido original desta etapa, já cumprido. Não é instrução atual: o estado do projeto está em [ESTADO.md](../ESTADO.md) e as decisões em [DECISOES.md](../../DECISOES.md).

O Estúdio Desktop já funciona (veja `RELATORIO.md` e `DECISOES.md`). Esta tarefa muda o painel da direita. Use as skills `ux-heuristics` e `design-everyday-things` para analisar o problema e decidir o desenho, e cite na análise as heurísticas e princípios que sustentam cada escolha.

Você roda em turnos. Escolha técnica com resposta certa você decide e registra em `DECISOES.md`. Escolha de produto ou trade-off sem resposta técnica certa: encerre o turno com a pergunta numerada, as opções e a sua recomendação, e pare. Não pergunte o que dá para descobrir lendo, rodando ou medindo.

## O problema, nas palavras do Jean

1. Quando o agente testa com Playwright, o painel continua mostrando o Agent workplace do BgDesk sem nada relevante. Isso atrapalha a experiência e talvez gaste RAM à toa.
2. Quando o agente usa o BgDesk, o painel mostra todas as camadas, inclusive camadas paradas que não são desta sessão. Deveria mostrar só a camada que o agente desta sessão usa.
3. O painel existe para acompanhar ao vivo o que o agente está testando visualmente. Por isso o navegador do Playwright também deveria aparecer nele.

## Fatos já verificados

- A camada "Agent 2" das capturas do Jean era resto de teste: um Notepad aberto por `bgdesk call launch`. Já foi fechada. O problema geral continua: o visualizador original lista todas as camadas.
- A camada criada pelo MCP do BgDesk do estúdio aparece como "pi" (Layer 1). Lançamentos pela CLI aparecem como "Agent N". Confirme como o BgDesk nomeia e identifica camadas quando há mais de uma sessão do estúdio aberta.
- O servidor do visualizador (código em `%USERPROFILE%\AppData\Local\Temp\claude\371f4f34fd2069c8\a77562a1-c2de-4e13-88e2-46ac70819332\scratchpad\dl-bgdesk\repo\src\bgdeskw\WebHub.cs`, que pode diferir da versão instalada; confira contra a instalada) tem estas rotas:
  - `/api/state`;
  - `/api/layer/<camada>/windows` e `/api/layer/<camada>/activity`;
  - `/frame/<camada>.jpg?w=&q=` (quadro atual de uma camada);
  - `/thumb/<camada>/<id>.jpg`;
  - `/ws`.
- O Playwright do estúdio é configurado em `%USERPROFILE%\.pi-estudio\agent\mcp.json`, hoje com `@playwright/mcp@0.0.86 --headless --isolated`.

## O que entregar

1. Uma análise curta do problema com as duas skills e as opções de desenho, por exemplo:
   - painel que se adapta à ferramenta em uso (BgDesk, Playwright ou nada) e fica vazio ou recolhido quando o agente não está testando nada visual;
   - como mostrar só a camada desta sessão: o visualizador original numa rota ou estado que filtre, ou uma vista própria do app sobre `/frame/<camada>.jpg` e `/api/state`;
   - como mostrar o navegador do Playwright ao vivo: por exemplo, o Playwright rodando com janela dentro de uma camada do BgDesk, ou o app mostrando o navegador por CDP/screencast.
2. RAM medida: quanto custa uma camada parada e quanto custa o painel ligado sem nada útil nele.
3. As perguntas de produto, se houver, antes de implementar o que depender delas.
4. Depois das respostas: implementação, testes reais com o app rodando (como na tarefa anterior), commits locais sem push e sem coautor, e `RELATORIO.md` e `DECISOES.md` atualizados.

## Restrições que continuam valendo

- Não modifique `estudio.cmd`, o pi, nem a instalação ou o código do BgDesk.
- `%USERPROFILE%\.pi-estudio` só muda se a pergunta de produto correspondente for respondida com sim. Se a solução do Playwright exigir mudar o `mcp.json`, isso é pergunta.
- Token do BgDesk: nunca em log, arquivo do projeto ou interface.
- RAM do app: working set privado ou commit até 300 MB.
- Não use o anode. Ele está reservado para outro processo do Jean.
- Testes de interface sem tomar o mouse e o teclado do Jean.
- Uma build do cargo por vez, com `-j 4`, e feche cada instância de teste assim que terminar.
