# Estado atual

Atualizado em 2026-12-22. O histórico das decisões está em [DECISOES.md](../DECISOES.md), seção "Revisão contra o OhMyGame".

## Em andamento: chat estilo Tern (2026-12-21)

- Decisão do Jean: o chat é o padrão, o terminal fica a um clique e o motor continua sendo o Pi em modo RPC. Está em [CHAT.md](CHAT.md), [DESIGN.md](DESIGN.md) e [DECISOES.md](../DECISOES.md).
- Investigação pronta:
  - [chat/tern-visual-a.md](chat/tern-visual-a.md) e [chat/tern-visual-b.md](chat/tern-visual-b.md): medidas, cores e animações do código-fonte do Tern. A parte B está nos tons Geist e precisa ser convertida para o titanium, conferindo os pixels medidos no CHAT.md.
  - [chat/mapa-rpc.md](chat/mapa-rpc.md): abas atuais, protocolo RPC do Pi e o que muda.
  - Fontes e licenças em `public/fonts/chat/` e `docs/chat/TERN-LICENSE.txt`.
- Implementado e no master (2026-12-22), no instalador 0.9.1:
  - Rust: modo RPC em `pty.rs` (`pty_start` com `mode: "rpc"`) e versão do Pi no `init`.
  - Ponte: `preload.cjs`, `bridge.js` e `trail.cjs` tratam o RPC como processo principal.
  - Perfil: `questionnaire-chat.ts`. A extensão instalada foi sincronizada, e a anterior está em `%USERPROFILE%\.pi-estudio\backup-chat-tern\`.
  - Interface: `src/chat.js`, `src/chat.css` e a integração no `main.js`. O chat é o padrão, e o botão "Terminal"/"Chat" (Ctrl+Shift+M) troca o modo.
  - Arquitetura final em [CHAT.md](CHAT.md); decisões em DECISOES.md.
- Provado no BgDesk com o Pi real (build de depuração, perfil de teste em `%TEMP%\chat-prova-perfil`):
  - Bash com sucesso e com falha (barra verde e vermelha, "Código de saída 3").
  - Comando longo ao vivo e o botão de parar com Esc ("Interrompido").
  - Pergunta respondida pelo teclado.
  - Seletor de modelo e esforço (mouse, `/model` e setas).
  - Menu de comandos.
  - Troca chat → terminal → chat na mesma conversa, sem bifurcar o arquivo, com o rascunho indo e voltando e o aviso quando há texto no terminal.
  - Reabrir o app no fim da conversa.
- O clone do Tern está em `%TEMP%\tern-src`, um checkout esparso. Se sumir, clonar de novo de `github.com/stencil-hq/tern`.

## Feito por último

- Conversas vazias e cópias sem necessidade (2026-12-22, Desktop 0.9.2): uma conversa vazia por projeto, cópia decidida na primeira mensagem e só com outra conversa trabalhando, limpeza das cópias nunca usadas e versão do Estúdio à vista. Detalhes em [CHATS.md](CHATS.md), [COPIAS.md](COPIAS.md) e DECISOES.md. Falta instalar o NSIS e provar pelo celular, no modo terminal e com o script "depois de criar" falhando na primeira mensagem.
- Cópias das conversas (2026-12-20, sem commit): worktree por conversa no desenho do Cezar 0.22, fechado com o Jean pergunta a pergunta. Desenho em [COPIAS.md](COPIAS.md), decisão e prova em DECISOES.md.
  - Arquivos novos: `src-tauri/src/copias.rs`, `components/complementos/copia.js`, `src/copias.js` e `src/copias.css`.
  - Arquivos alterados: `lib.rs`, `pty.rs`, `preload.cjs`, `bridge.js` e `main.js`.
  - Provado no Desktop real (build de depuração no BgDesk). Vale só depois de gerar e instalar o NSIS novo.
- Pastas do projeto (2026-12-20): seção "Pastas deste projeto" no painel Complementos, recusa do subagente que explica, ferramenta `add_project_folder` que pergunta e inclui, e linha oculta ao agente. Provado no Desktop real (build de depuração no BgDesk). Detalhes em DECISOES.md e [COMPLEMENTOS.md](COMPLEMENTOS.md). Vale só depois de gerar e instalar o NSIS novo.
- Memória entre projetos (2026-12-20): `extensions/memoria*.ts` põe no contexto o índice do vault de notas do Jean, configurado em `%USERPROFILE%\.pi-estudio\memoria.json` (pessoal, fora do repositório). O `/passagem` grava no vault. Prova T11: 0 de 3 sem o índice, 3 de 3 com ele.
- `prompt.md` (2026-12-20): frase para conferir o computador antes de perguntar ou supor; prova `conferir1`, 0 de 3 contra 3 de 3.
- Armadilhas das sessões reais (2026-12-20, ver DECISOES.md): seção "Ritmo e conversa" no `minhas-instrucoes.md`, "Gotchas" na `qa` e o atalho `/passagem`. O que falta decidir está em [RASCUNHO-MELHORIAS.md](RASCUNHO-MELHORIAS.md), temporário.
- Do `claude-code-best-practice` (2026-12-20, ver DECISOES.md): a compactação após pausa usa a próxima mensagem como foco, o `reviewer` foi reescrito, e há os atalhos `/revisar`, `/prove`, `/elegante` e `/entrevista` em `perfil/prompts/`. Os `TAREFA*.md` foram para `docs/historico/`. A prova `scripts/prova/explorar` derrubou a ideia de mandar um scout antes de explorar, e a `scripts/prova/revisor` compara definições do `reviewer` numa mudança com defeitos plantados.
- Commit `cb6da67` (2026-12-20) com tudo acima. O que tinha ficado fora (`perfil/prompts/`, `perfil/extensions/memoria*`, `scripts/prova/explorar/` e `scripts/prova/revisor/`) entrou em 2026-12-22, a pedido do Jean. O `LICENSE.txt` (MITNC, de 19/12, em nome de outro titular) foi retirado. O `LICENSE` é a MIT com uma exceção: proíbe o uso para treinar IA. Itens anteriores: [historico/ESTADO-ate-2026-12-15.md](historico/ESTADO-ate-2026-12-15.md).

## Não verificado

- Chat estilo Tern:
  - a comparação lado a lado com o Tern: a primeira rodada (pergunta, fim da resposta e cartão do Bash) está em [chat/comparacao-tern.md](chat/comparacao-tern.md); as 8 diferenças foram corrigidas e conferidas no BgDesk; faltam o seletor, o menu de comandos e a janela estreita;
  - pergunta com várias escolhas e "Escrever outra coisa", imagem colada ou arrastada, `/compact` e `/resume`;
  - commit automático de cópia e confirmação de complementos no modo chat;
  - janela estreita, movimento reduzido e o NSIS.
  - Na área do BgDesk, o WebView pausa as animações sem entrada, e as capturas mostram quadros parados até o mouse mexer. Isso é da área de teste, não do chat.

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

0. Chat estilo Tern: fechar o que está em "Não verificado" (seletor, menu de comandos, janela estreita, imagens, `/compact` e `/resume`).
1. Jean: revisar as cópias das conversas e pedir o commit. Depois, gerar e instalar o NSIS (que leva as pastas do projeto e as cópias) e ver em trabalho real no outro projeto.
4. Poda do `prompt.md` por modelo (prova tirando um parágrafo por vez) e atalho `/depurar`.
5. Menores: exemplos de uso nas ferramentas próprias, conferência contra o changelog do Pi a cada atualização, limpeza dos `.bak` do perfil.
6. Quando o rascunho estiver esgotado, apagar `docs/RASCUNHO-MELHORIAS.md`.
- Acompanhar em sessões reais o `details.backend` e o `details.fallback` do `web_search` (limite gratuito da Exa), a frequência do 429 do YouTube e o `details.youtube` (quantas vezes a reserva respondeu).
- O `/revisar` custa caro (858 mil tokens de entrada numa mudança pequena): usar em mudança de risco. O `/passagem` com gravação no vault custou 594 mil no teste.
