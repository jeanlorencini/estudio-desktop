# Estado atual

Atualizado em 2026-12-20. O histórico das decisões está em [DECISOES.md](../DECISOES.md), seção "Revisão contra o OhMyGame".

## Feito por último

- Pastas do projeto (2026-12-20): seção "Pastas deste projeto" no painel Complementos, recusa do subagente que explica, ferramenta `add_project_folder` que pergunta e inclui, e linha oculta ao agente. Provado no Desktop real (build de depuração no BgDesk). Detalhes em DECISOES.md e [COMPLEMENTOS.md](COMPLEMENTOS.md). Vale só depois de gerar e instalar o NSIS novo.
- Memória entre projetos (2026-12-20): `extensions/memoria*.ts` põe no contexto o índice do vault de notas do Jean, configurado em `%USERPROFILE%\.pi-estudio\memoria.json` (pessoal, fora do repositório). O `/passagem` grava no vault. Prova T11: 0 de 3 sem o índice, 3 de 3 com ele.
- `prompt.md` (2026-12-20): frase para conferir o computador antes de perguntar ou supor; prova `conferir1`, 0 de 3 contra 3 de 3.
- Armadilhas das sessões reais (2026-12-20, ver DECISOES.md): seção "Ritmo e conversa" no `minhas-instrucoes.md`, "Gotchas" na `qa` e o atalho `/passagem`. O que falta decidir está em [RASCUNHO-MELHORIAS.md](RASCUNHO-MELHORIAS.md), temporário.
- Do `claude-code-best-practice` (2026-12-20, ver DECISOES.md): a compactação após pausa usa a próxima mensagem como foco, o `reviewer` foi reescrito, e há os atalhos `/revisar`, `/prove`, `/elegante` e `/entrevista` em `perfil/prompts/`. Os `TAREFA*.md` foram para `docs/historico/`. A prova `scripts/prova/explorar` derrubou a ideia de mandar um scout antes de explorar, e a `scripts/prova/revisor` compara definições do `reviewer` numa mudança com defeitos plantados.
- Tudo de 2026-12-20 está no disco, sem commit. Itens anteriores: [historico/ESTADO-ate-2026-12-15.md](historico/ESTADO-ate-2026-12-15.md).

## Não verificado

- `/entrevista`: nunca rodou com a interface de perguntas. `/elegante`: só a expansão do texto.
- Compactação com foco e memória depois de uma compactação real em conversa longa.
- O que o `/passagem` grava no vault em trabalho de verdade (um teste em cópia; a primeira gravação real foi feita à mão em 2026-12-20, nesta conversa, que não tinha a extensão carregada).
- Efeito da seção "Ritmo e conversa" e da frase de conferir o computador fora dos casos testados e em outros modelos.

## Próximo passo

1. Decidir o commit das mudanças de 2026-12-20 (ação do Jean).
2. Gerar e instalar o NSIS com as pastas do projeto (ação do Jean) e ver em trabalho real no outro projeto.
3. Worktree por conversa: desenho, usando a lista de pastas do projeto (a cópia isolada vira uma pasta extra criada pelo Desktop).
4. Poda do `prompt.md` por modelo (prova tirando um parágrafo por vez) e atalho `/depurar`.
5. Menores: exemplos de uso nas ferramentas próprias, conferência contra o changelog do Pi a cada atualização, limpeza dos `.bak` do perfil.
6. Quando o rascunho estiver esgotado, apagar `docs/RASCUNHO-MELHORIAS.md`.
- Acompanhar em sessões reais o `details.backend` e o `details.fallback` do `web_search` (limite gratuito da Exa), a frequência do 429 do YouTube e o `details.youtube` (quantas vezes a reserva respondeu).
- O `/revisar` custa caro (858 mil tokens de entrada numa mudança pequena): usar em mudança de risco. O `/passagem` com gravação no vault custou 594 mil no teste.
