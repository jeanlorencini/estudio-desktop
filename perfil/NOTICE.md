# Aviso de origem

Este perfil adapta o modo de trabalho do OhMyGame, distribuído sob a Apache License 2.0 (`LICENSE-ohmygame.txt`).

- `prompt.md`: adaptado de `dist/daemon/agent-prompts.js` (COMMON_AGENT_INSTRUCTIONS e WEB_GAME_INSTRUCTIONS).
- `skills/estudio`, `skills/fundacoes`, `skills/qa`, `skills/ui`: adaptadas de `web-game-studio`, `web-game-foundations`, `game-playtest` e `game-ui-frontend` (plugin ohmygame/web-game-studio 0.1.2).
- `extensions/plan.ts` e `plan-core.ts`: adaptados da ferramenta `update_plan` (`dist/daemon/agent-tools.js`).
- `extensions/design-context.ts`: adaptado de `dist/daemon/game-design-context.js` e `prompt-context.js`.

- `skills/design-everyday-things` e `skills/ux-heuristics`: cópias sem alteração de wondelai/skills (commit 436074a), licença MIT (`LICENSE-wondelai.txt` em cada pasta). Escolhidas pelo usuário e acionadas por `minhas-instrucoes.md`.

Modificações em 2026-12-04: troca do domínio de jogos para aplicações web, APIs e CLIs; troca do canvas por `docs/DESIGN.md`; troca de `game_use` pelas ferramentas do Playwright MCP (navegador) e do BgDesk (apps de desktop Windows); remoção do que depende de serviços do OhMyGame (plugins, salvamento na nuvem, multiplayer, geração de mídia, pré-visualização própria).

- `extensions/subagent` (index.ts, agents.ts) e `agent/agents/*.md`: copiados do exemplo `examples/extensions/subagent` do pi 1.8.0 (MIT). Única mudança: removida a linha `model:` dos agentes, para herdarem o modelo do estúdio. Acréscimo pedido pelo usuário, fora do clone.
- Servidor MCP `codegraph` em `agent/mcp.json`: acréscimo pedido pelo usuário, fora do clone.
- `extensions/questionnaire.ts`: cópia sem alteração do exemplo `examples/extensions/questionnaire.ts` do pi 1.8.0 (MIT). Repõe a ferramenta `questionnaire` do OhMyGame, que fazia parte do servidor de ferramentas dele, com a mesma instrução do prompt ("Use questionnaire for choices or confirmations in any turn"). Acréscimo pedido pelo usuário em 2026-12-05.
- `extensions/session-images.ts` e `extensions/session-images-core.ts`: adaptados de `dist/daemon/session-images.js` do OhMyGame (Apache-2.0). Mesmos limites (corta acima de 20 MB, 64 imagens ou 32 MB por requisição, até 10 MB e 32 imagens), mesmas proteções (última mensagem do usuário e as 2 últimas respostas de ferramenta com imagem), corte gravado na sessão, JPEG 80 via photon para PNG grande e a ferramenta `recall_image`. Adaptações: o corte age nas mensagens do pi (hook `context_with_system`), e não no payload de cada provedor; as capturas do Playwright e do BgDesk fazem o papel das capturas de jogo; quando o corte não basta, a requisição segue, sem o erro local `ImageBudgetError`. Pedido pelo usuário em 2026-12-05.
- `extensions/fatos.ts`, `fatos-core.ts` e `fatos.check.ts`: ideia do Genex 0.2.13 (`harness-seed/loop/folder-facts.ts`, `loop/skills.ts` e o `detect`/`facts` dos `plugin.json` dos plugins), reescrita do zero, sem código copiado. Os arquivos da pasta viram fatos (`javascript`, `rust`, `tauri`, `cpp`, `python`), e as skills com `metadata.facts` só aparecem quando um fato delas existe. Pedido pelo usuário em 2026-12-05.
- `skills/codigo`: escrita para o estúdio. `skills/codigo/references/code-complete.mini.md` é cópia sem alteração de ciembor/agent-rules-books (commit 893a88a), licença MIT (`LICENSE-agent-rules-books.txt`).
- `skills/javascript`, `skills/rust`, `skills/cpp`, `skills/python`: escritas para o estúdio, no formato da skill `luau.md` do plugin Roblox do Genex (ambiente, regras e uma seção de verificação no fim).
- `agent/agents/juiz-*.md` (apressado, novato, sabotador, veterano): escritos para o estúdio a partir da ideia dos juízes do plugin Roblox do Genex (`judges/*.md`). Os focos do Genex (celular, trapaça, multijogador) foram trocados por focos de apps desktop, web e linha de comando, a pedido do usuário. Só rodam quando o usuário pede.
- `prompt.md` (frase sobre BgDesk para automação e sites com Cloudflare) e `skills/qa` (seção "Protected Sites And Real Input Automation"): escritos para o estúdio, fora do clone, a pedido do usuário em 2026-12-06. Estendem a regra do OhMyGame "real input and screenshots" a projetos que automatizam navegador, teclado, mouse ou área de transferência. O prompt traz a regra curta, e os detalhes ficam na `qa`.
- `extensions/session-hud`: pacote npm `@tmustier/pi-session-hud@0.9.0` (Thomas Mustier, MIT; licença no pacote), instalado sem alterações a pedido do usuário. O `estudio.cmd` carrega apenas `pi-session-hud.ts`, a interface de modelo e esforço, sem a extensão de novas tentativas por limite de uso.

## Distribuição pelo repositório

O instalador reproduz o perfil acima a partir de `perfil/`, sem importar estado do computador. Os textos do perfil e os arquivos de execução das extensões são cópias dos que já estavam em uso; os checks foram ajustados para rodar sem caminhos pessoais. A licença dos exemplos do Pi 1.8.0 está em `LICENSE-pi.txt` (tag `v1.8.0` de earendil-works/pi). Na instalação pelo clone, o Session HUD e as demais dependências npm são obtidos pelo lockfile de `runtime/`, mantendo as licenças e atribuições dos pacotes. O launcher continua carregando só a entrada visual do HUD. As entradas que dizem “fora do clone” descrevem a origem histórica.
