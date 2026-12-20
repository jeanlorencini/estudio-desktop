# Estado atual

Atualizado em 2026-12-20. O histórico das decisões está em [DECISOES.md](../DECISOES.md), seção "Revisão contra o OhMyGame".

## Feito por último

- Cópias das conversas (2026-12-20, sem commit): worktree por conversa no desenho do Cezar 0.22, fechado com o Jean pergunta a pergunta. Desenho em [COPIAS.md](COPIAS.md), decisão e prova em DECISOES.md.
  - Arquivos novos: `src-tauri/src/copias.rs`, `components/complementos/copia.js`, `src/copias.js` e `src/copias.css`.
  - Arquivos alterados: `lib.rs`, `pty.rs`, `preload.cjs`, `bridge.js` e `main.js`.
  - Provado no Desktop real (build de depuração no BgDesk). Vale só depois de gerar e instalar o NSIS novo.
- Pastas do projeto (2026-12-20): seção "Pastas deste projeto" no painel Complementos, recusa do subagente que explica, ferramenta `add_project_folder` que pergunta e inclui, e linha oculta ao agente. Provado no Desktop real (build de depuração no BgDesk). Detalhes em DECISOES.md e [COMPLEMENTOS.md](COMPLEMENTOS.md). Vale só depois de gerar e instalar o NSIS novo.
- Memória entre projetos (2026-12-20): `extensions/memoria*.ts` põe no contexto o índice do vault de notas do Jean, configurado em `%USERPROFILE%\.pi-estudio\memoria.json` (pessoal, fora do repositório). O `/passagem` grava no vault. Prova T11: 0 de 3 sem o índice, 3 de 3 com ele.
- `prompt.md` (2026-12-20): frase para conferir o computador antes de perguntar ou supor; prova `conferir1`, 0 de 3 contra 3 de 3.
- Armadilhas das sessões reais (2026-12-20, ver DECISOES.md): seção "Ritmo e conversa" no `minhas-instrucoes.md`, "Gotchas" na `qa` e o atalho `/passagem`. O que falta decidir está em [RASCUNHO-MELHORIAS.md](RASCUNHO-MELHORIAS.md), temporário.
- Do `claude-code-best-practice` (2026-12-20, ver DECISOES.md): a compactação após pausa usa a próxima mensagem como foco, o `reviewer` foi reescrito, e há os atalhos `/revisar`, `/prove`, `/elegante` e `/entrevista` em `perfil/prompts/`. Os `TAREFA*.md` foram para `docs/historico/`. A prova `scripts/prova/explorar` derrubou a ideia de mandar um scout antes de explorar, e a `scripts/prova/revisor` compara definições do `reviewer` numa mudança com defeitos plantados.
- Commit `cb6da67` (2026-12-20) com tudo acima, menos o que fica fora do Git de propósito: `perfil/prompts/`, `perfil/extensions/memoria*`, `scripts/prova/explorar/` e `scripts/prova/revisor/`. O `LICENSE.txt` (MITNC, de 19/12) também ficou fora: não é deste trabalho, falta o Jean decidir. Itens anteriores: [historico/ESTADO-ate-2026-12-15.md](historico/ESTADO-ate-2026-12-15.md).

## Não verificado

- Cópias das conversas:
  - o NSIS e o outro projeto real (subpasta `laboratorio`);
  - "Criar PR" e "Atualizar com";
  - a varredura com cópias velhas;
  - o script "antes de remover";
  - outros modelos.
- `/entrevista`: nunca rodou com a interface de perguntas. `/elegante`: só a expansão do texto.
- Compactação com foco e memória depois de uma compactação real em conversa longa.
- O que o `/passagem` grava no vault em trabalho de verdade (um teste em cópia; a primeira gravação real foi feita à mão em 2026-12-20, nesta conversa, que não tinha a extensão carregada).
- Pastas do projeto: outros modelos, trabalho real no outro projeto e o instalador NSIS (só a build de depuração foi testada). Um subagente aninhado recebe a mesma recusa, mas não tem a ferramenta; quem pede a pasta é o agente principal.
- Efeito da seção "Ritmo e conversa" e da frase de conferir o computador fora dos casos testados e em outros modelos.

## Próximo passo

1. Jean: revisar as cópias das conversas e pedir o commit. Depois, gerar e instalar o NSIS (que leva as pastas do projeto e as cópias) e ver em trabalho real no outro projeto.
4. Poda do `prompt.md` por modelo (prova tirando um parágrafo por vez) e atalho `/depurar`.
5. Menores: exemplos de uso nas ferramentas próprias, conferência contra o changelog do Pi a cada atualização, limpeza dos `.bak` do perfil.
6. Quando o rascunho estiver esgotado, apagar `docs/RASCUNHO-MELHORIAS.md`.
- Acompanhar em sessões reais o `details.backend` e o `details.fallback` do `web_search` (limite gratuito da Exa), a frequência do 429 do YouTube e o `details.youtube` (quantas vezes a reserva respondeu).
- O `/revisar` custa caro (858 mil tokens de entrada numa mudança pequena): usar em mudança de risco. O `/passagem` com gravação no vault custou 594 mil no teste.
