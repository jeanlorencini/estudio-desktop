# Prova de instruções e skills

Avaliação pareada, com o mesmo modelo e um perfil isolado, de uma mudança no `prompt.md` ou nas skills do Estúdio.

0. Uma vez, ou quando o perfil mudar: `base/` com uma cópia de `%USERPROFILE%\.pi-estudio` (`skills/`, `extensions/`, `minhas-instrucoes.md` e `agent/` com `settings.json`, `models.json`, `auth.json`, `agents/` e um `mcp.json` sem o BgDesk). O runner avisa quando ela fica para trás. `base/`, `variantes/` e `lotes/` não vão para o git.
1. `variantes/<nome>/prompt.md` (e `skills/`, se a mudança for numa skill). `variantes/atual/prompt.md` é uma cópia do prompt instalado. Argumentos extras do Pi, um por linha, vão em `variantes/<nome>/args` (por exemplo, `-e` e `builtin:codemode`).
2. `./rodar.sh <lote> <repetições> atual,<nome> T3 T4 ...`: roda em sequência, alternando as variantes. **Nunca rode dois lotes ao mesmo tempo.** Para retomar, repita o mesmo comando; ele pula o que já existe.
3. `python analisar.py lotes/<lote>`: tokens, tempo, turnos, skills lidas, MCP usado, falhas de comando de servidor, `npm test`/build e a checagem oculta de cada tarefa. Use `--filtro` para um subconjunto.
4. Navegador: `./servir.sh up <lote>` e cole o mapa em `navegador.js` no Playwright MCP. Depois, `./servir.sh down <lote>`.

- **Tarefas:** `tarefas/T*.txt`, com checagem em `T*.check.mjs`. Uma pasta `tarefas/<T>.fixture/` é copiada sobre a fixture só naquela tarefa (U1 e U2 trazem o painel de catálogo; a U2 precisa de uma base com o BgDesk no `mcp.json`, como `BASE=base-bgdesk`). Uma tarefa cujo resultado você já viu serve para desenvolver, não para decidir.
- **Reservadas:** ponha em `reservadas/` (mesmo formato) tarefas que só rodam na decisão final, com `reservadas/R1`. Depois de vistas, passam para `tarefas/`.
- **Aprovação:** registre no `DECISOES.md` o hash que o analisador mostra para a variante aprovada. Para conferir o que está instalado, copie o `prompt.md` (e `skills/`) para uma pasta vazia e rode `find . -type f | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-16`.
- **Repositório grande:** `explorar/rodar.sh <lote> <repetições> atual,<nome> E1 E2` roda as variantes numa cópia deste repositório no commit atual, para medir custo de exploração; `python explorar/analisar.py lotes/<lote>` mostra entrada, pico de contexto, tokens de subagentes e a checagem (`explorar/checar.mjs`).
- **Revisor:** `revisor/rodar.sh <lote> <repetições> antigo=<reviewer.md> novo=<reviewer.md>` aplica na fixture uma mudança com 4 defeitos plantados (`revisor/plantar.py`) e roda cada definição como o subagente roda; `python revisor/analisar.py lotes/<lote>` conta os plantados achados e os itens relatados. Leia os `final.md`: a contagem é por expressão regular.
- **Variáveis:** `BASE` (padrão `base/`), `PI`, `MODELO` e `ESFORCO`.
