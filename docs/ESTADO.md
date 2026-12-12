# Estado atual

Atualizado em 2026-12-12. O histórico das decisões está em [DECISOES.md](../DECISOES.md), seção "Revisão contra o OhMyGame".

## Feito por último

- `extensions/compactar-pausa*.ts`: compacta antes da primeira mensagem depois de mais de 1 h parado, com contexto acima de 150 mil tokens.
- `extensions/pesquisa-web*.ts`: ferramenta `web_search`, numa chamada à parte ao Opus 5.5 medium via CLIProxyAPI. Ela busca pela Exa e lê páginas pelo Jina Reader, as fontes do canal web do Agent-Reach, e recorre à busca da Anthropic quando a Exa falha. Só a resposta e as fontes entram na conversa. A regra de quando pesquisar fica nos `promptGuidelines` da própria ferramenta.
- `prompt.md`: uma frase sobre chamadas paralelas. `minhas-instrucoes.md`: as skills de UX passaram a valer pela tarefa, não pelo projeto.
- `estudio.cmd` (no perfil e em `~/.local/bin`) carrega as duas extensões novas. `scripts/setup.test.mjs` confere.
- `scripts/prova`: `variantes/<v>/args`, `tarefas/<T>.fixture/` e as tarefas U1, U2, W2 e W4.
- Codemode do Pi avaliado e descartado.

- Agent-Reach avaliado (2026-12-12, ver DECISOES.md). Nas perguntas abertas, a busca pela Exa e pelo Jina foi a melhor resposta em 12 de 12 julgamentos e custou menos. Nas factuais, o resultado empatou. Por isso essas fontes entraram no `web_search`. A CLI do Agent-Reach não entrou, porque traria de 17 a 26 mil tokens brutos por pergunta à conversa. A instalação de teste, isolada, está em `%USERPROFILE%\.pi-estudio\agent-reach`, e o script é `scripts/prova/pesquisa/reach.py`.

## Próximo passo

Acompanhar em sessões reais o `details.backend` e o `details.fallback` do `web_search`, para ver se o limite gratuito da Exa aparece. A pasta `.pi-estudio\agent-reach` só serve para repetir a comparação e pode ser apagada.
