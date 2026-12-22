# Otimização de RAM e atualizações (passagem entre sessões)

Iniciada em 2026-12-21. Decisões e medições completas em `DECISOES.md` (entradas de 2026-12-21).

## Medições de base (2026-12-21)

- Estúdio sem projeto: 7 processos, cerca de 373 MB (só o app e o WebView2).
- Com um projeto: cerca de 918 MB. O acréscimo de cerca de 545 MB vem do Pi (160 MB), do CodeGraph MCP (187 MB, 4 processos), do Playwright MCP (103 MB), do BgDesk MCP (36 MB) e do WebView (+44 MB).
- Cada subagente subia os 3 MCPs: cerca de 474 MB por subagente.
- Script existente: `scripts/medir-ram.ps1`.

## Feito

- CodeGraph 1.6.7 no `perfil/runtime`, no runtime instalado e no global (`%APPDATA%\npm`). Os 10 projetos indexados foram reindexados.
- F15: a extensão `subagent` passa `--no-mcp` quando a lista `tools` do agente não alcança MCP (`perfil/extensions/subagent/sem-mcp.ts`, check `sem-mcp.check.ts`). Isso vale para o planner, o reviewer e o scout. O worker e os juízes continuam com MCP. No Desktop, o `preload.cjs` respeita o `--no-mcp` (linhas 90 e 94) e não liga a ponte MCP no subagente.

## Próximas tarefas, na ordem

1. **O1 e O2, servidores MCP sob demanda.** Decidido pelo Jean em 2026-12-21 ("O1 e O2 na ponte"). Implementado e provado com os servidores reais nos dois caminhos. Instalado (Desktop 0.8.1):
   - `components/complementos/sob-demanda.js` é um transporte MCP. Um servidor stdio só sobe na primeira chamada de verdade. O `initialize` e o `tools/list` vêm de um cache gravado na última conexão real com a mesma definição, a mesma pasta e o mesmo pedido de `initialize`. Sem cache, a conexão é a de sempre e grava o cache.
   - Desktop: a `createTransport` da ponte (`bridge.js`) usa o transporte, com o cache em `ESTUDIO_ADDON_STORE\mcp-sob-demanda`. A seleção do painel é conferida de novo na hora de subir.
   - Terminal: o `estudio.cmd` troca `-e builtin:mcp` por `-e extensions\mcp-sob-demanda\index.ts`, que monta o MCP do Pi com o mesmo transporte (cópia do módulo em `perfil/extensions/mcp-sob-demanda/`, com teste de igualdade). O cache fica em `agent\mcp-sob-demanda`. O `preload.cjs` trata essa extensão como `builtin:mcp`, e ela se desliga com `--no-mcp`.
   - A O1 ficou coberta pelo mesmo mecanismo: sem índice, o CodeGraph também só sobe se for chamado.
   - R1 resolvido: as ferramentas existem desde o início da sessão (vêm do cache), então `tool_search` e `tool_call` as encontram.
   - Limites: a primeira sessão de cada servidor numa pasta sobe o processo para gravar o cache. Depois de subir, o servidor fica até o fim da sessão. As notificações do servidor antes de ele subir não existem. Se a lista de ferramentas mudar, o cliente recebe `notifications/tools/list_changed` e o cache é atualizado.
   - Testes: `scripts/prova/sob-demanda.test.mjs` (em `test:complementos`) e o caso novo em `bridge.test.cjs`.
2. **Instalação feita em 2026-12-21:** o Jean instalou o NSIS 0.8.1. Depois, o lançador instalado `%USERPROFILE%\.local\bin\estudio.cmd` trocou `-e builtin:mcp` pela extensão `mcp-sob-demanda` (backup `estudio.cmd.bak-2026-12-21-sob-demanda`). Provado com o preload instalado (nenhum servidor sobe sem uso, e só o Playwright sobe quando chamado) e no terminal puro (chamada ao BgDesk respondeu). Em outra máquina, instale o NSIS antes de trocar o lançador: um Desktop antigo com o lançador novo fica sem MCP.
   - **Cópias das conversas (0.8.2):** a cópia usa o cache MCP da pasta equivalente no projeto original. Instalado pelo Jean em 2026-12-21. Medido depois: uma conversa aberta, só o Pi (84 MB privados no estúdio), nenhum servidor MCP de pé.
3. **Q4 resolvida em 2026-12-21:** aviso diário (`extensions/atualizacoes.ts`) e atalho `/atualizar` (`prompts/atualizar.md`), sem aplicar nada sozinho. Detalhes no `DECISOES.md`.
4. **F20 e atualizações feitas em 2026-12-21:** o `agent/mcp.json` instalado executa o Playwright e o CodeGraph do runtime. Playwright MCP 0.0.88 (runtime e global), session-hud 0.11.1 e fast-mode 0.2.3, provados em sessão real, com o painel ao vivo e num PTY. Detalhes no `DECISOES.md`.
5. **Pi 1.10.0 feito em 2026-12-21 (commit `c6fc032`):** o repositório, o preload (`PI_VERSION`) e os testes estão na 1.10.0, provados com um runtime de teste, e o app está na 0.8.3. O runtime do perfil foi trocado (o 1.8.0 está em `runtime.bak-2026-12-21-pi18`). O Jean instalou o NSIS 0.8.3 no mesmo dia, e a conversa abriu com "motor Pi 1.10.0". Detalhes no `DECISOES.md`.
6. **Resolvido em 2026-12-21, sem mudança de código:** o `codegraph serve --mcp --path` que sobrava é o daemon compartilhado do CodeGraph. Ele sai sozinho 300 s depois do último cliente (provado: 305 s), e o Desktop o encerra ao fechar a aba. Detalhes no `DECISOES.md`.

## Cuidados

- Toda mudança no perfil entra no `perfil/NOTICE.md`, e a decisão entra no `DECISOES.md`. Preserve o CRLF dos dois.
- O perfil instalado (`%USERPROFILE%\.pi-estudio`) recebe cópia do que muda em `perfil/`. Faça backup antes de sobrescrever.
- Desde 2026-12-21 o Estúdio usa o CodeGraph e o Playwright do runtime (F20). Os globais são do Claude Code e de outras ferramentas, e atualizá-los exige encerrar os processos dessas sessões.
