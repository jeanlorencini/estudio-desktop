# Chat estilo Tern

Decidido com o Jean em 2026-12-21. Cada conversa passa a abrir num chat com a mesma aparência e o mesmo movimento do chat nativo do Tern (stencil-hq/tern, MIT) quando ele roda o Codex. O motor continua sendo o Pi, com o mesmo perfil, as mesmas skills e extensões e o mesmo arquivo de conversa. O terminal clássico continua a um clique na mesma aba.

## Decisões do Jean

1. **O chat é o padrão e o terminal fica a um clique.** Opções recusadas: ficar só com o chat, ou só trocar o tema do terminal.
2. **O motor continua sendo o Pi.** O Estúdio roda o Pi em modo RPC (`estudio.cmd --mode rpc`) e desenha a conversa. O Tern faz o mesmo com o Codex via ACP.
3. **Uma conversa, um processo.** Chat e terminal leem o mesmo arquivo de sessão, um de cada vez. Trocar de modo encerra um processo e abre o outro com `--session <arquivo>`. Os dois nunca rodam juntos, porque o Pi não trava o arquivo.
4. **Nada fica para "depois".** As perguntas (`questionnaire`) e o controle de modelo e esforço (que hoje vêm do Session HUD) são refeitos dentro do chat na mesma entrega.

## Referência visual

- O que vale são as medidas do código-fonte do Tern, não uma estimativa pelo print. Os arquivos que guardam isso:
  - [chat/tern-visual-a.md](chat/tern-visual-a.md): paleta, fontes, movimento, cabeçalho, coluna, mensagens, linhas de ferramenta e cartão do Bash.
  - [chat/tern-visual-b.md](chat/tern-visual-b.md): linha "Processando", esmaecimento atrás da base, campo de mensagem, botões, rolagem, cartão de pergunta e seletor de modelo/esforço.
- **Tema:** **titanium escuro**, o padrão do Tern no estilo de leitura "Reader". Os pixels dos prints do Jean confirmam:

  | Elemento | Cor medida |
  |---|---|
  | Fundo | `#111319` |
  | Texto | `#e8ecf4` |
  | Erro/falha | `#ff5963` |
  | Barra de sucesso | `#00ff88` |
  | Campo de mensagem | `#1e212a` |
  | Cartão do Bash | `#1c1f27` |

  A parte B traz tons dos padrões Geist e precisa ser convertida para o titanium da parte A. Em caso de dúvida, vale o pixel medido.
- **Fontes:** Geist na interface e Ioskeley Mono Term no código. As duas estão em `public/fonts/chat/`, com o OFL de cada uma.
- **Cabeçalho:** onde o Tern mostra "Codex 2.16.1", o Estúdio mostra a própria marca, a versão do aplicativo e a do Pi ("versão 0.9.2 · motor Pi 1.10.0"), com as mesmas medidas e animação.
- **Origem:** o CSS foi reescrito a partir do Tern. A licença está em [chat/TERN-LICENSE.txt](chat/TERN-LICENSE.txt) e a origem também entra no `NOTICE` do app.

## Peças da tela

1. **Cabeçalho de boas-vindas.**
2. **Coluna central de 880 px**, que se adapta a janelas estreitas. A mensagem do Jean fica num balão à direita. A resposta aparece em prosa com markdown e trechos de código em destaque. Cada bloco novo entra com desfoque de 3 px.
3. **"Processou por Xs ›"** dobra o raciocínio e as ferramentas de cada resposta. Dentro dele há linhas de 26 px com ícone, nome, comando e duração. Uma falha deixa o ícone vermelho. O "+N" agrupa as linhas extras.
4. **Cartão do Bash aberto.** A barra lateral é roxa e pulsa enquanto o comando roda. No fim, fica verde ou vermelha com o código de saída. O comando vem colorido. O pill "Expandir" e a saída aparecem com máscara de esmaecimento.
5. **"Interrompido"** em vermelho quando o Jean para a resposta.
6. **Base flutuante.**
   - **Linha "Processando":** ícone girando, tempo decorrido e brilho que varre o texto.
   - **Comandos em execução:** um por linha, com o tempo de cada um.
   - **Medidor de contexto:** uma linha de 1 px no topo do campo, com os rótulos de tokens e de porcentagem.
   - **Fundo:** o transcript esmaece e desfoca atrás da base.
7. **Campo de mensagem.**
   - Tem 736 px, cantos de 22 px e vidro desfocado. O texto de exemplo vai em itálico, entre aspas.
   - Os botões ficam embaixo: modelo com seta, esforço e acesso. Enviar e parar ocupam o mesmo lugar.
   - Enquanto o Pi trabalha, Enter manda a mensagem como orientação (`steer`). Esc limpa a fila e para.
   - Imagens coladas ou arrastadas vão junto, em base64.
8. **Pergunta e aprovação.** Aparecem como um cartão encaixado sobre o campo de mensagem. Uma escolha usa opções de rádio e várias escolhas usam caixas de marcar. Também há "Escrever outra coisa" e atalhos de teclado.
9. **Seletor de modelo e esforço.** Abre para cima a partir do campo, com busca, lista e controle de esforço.
10. **Botões auxiliares:**
    - chip de trabalhos em segundo plano;
    - botão redondo de voltar ao fim;
    - barra de rolagem fina, com marcas nas mensagens do Jean.
11. **Botão "Terminal" na barra do chat.** Troca a aba para o terminal clássico, e outro botão volta ao chat. A troca espera o Pi ficar parado ou pede confirmação. Quando o chat não consegue abrir (sem login ou modelo), ele diz o motivo e oferece abrir no terminal para o `/login`.

## Arquitetura

O mapa completo, com linhas de código e protocolo, está em [chat/mapa-rpc.md](chat/mapa-rpc.md).

- **Rust (`pty.rs`):** o RPC entrou na própria sessão da aba, e não num `rpc.rs` à parte. Assim a geração, o encerramento, os relatórios OSC e os eventos `pty-exit`, `pty-status` e `pty-session` servem aos dois modos sem duplicar nada.
  - `pty_start` ganhou `mode: "rpc"`. Nesse modo, `spawn_rpc` roda o mesmo `estudio.cmd`, com os mesmos argumentos e ambiente (o `configure()` é compartilhado pelos dois modos), mais `--mode rpc`, sem janela e com pipes.
  - A saída vai pelo mesmo `Channel`, em linhas JSON. O stderr é lido atrás dos relatórios OSC, e cada linha de texto entra no fluxo como `{"type":"estudio_stderr"}`, para o chat explicar uma falha na abertura.
  - No RPC, `pty_write` só aceita um objeto JSON por chamada e acrescenta a quebra de linha.
  - `fontes`, `copias`, `celular` e recentes continuam ligados ao PID, como hoje.
  - O `init` passou a devolver a versão do Pi, mostrada nas boas-vindas do chat.
- **`preload.cjs` e `bridge.js`:** passam a tratar o processo RPC como principal, para manter:
  - as confirmações dos complementos;
  - o plano no painel;
  - o commit automático das cópias;
  - a ferramenta `add_project_folder`.

  Os relatórios saem pelo stderr. Mudar esses arquivos exige um NSIS novo.
- **`questionnaire.ts` (perfil):** ganha um caminho para o modo RPC. O original do OhMyGame continua inteiro, com CRLF, e a mudança entra no NOTICE e no DECISOES.
- **Interface (`src/chat.js` e `src/chat.css`):** um chat por aba, ao lado do terminal, criado só quando a aba está no modo chat. Na abertura, a conversa vem do `get_entries`; depois, os eventos atualizam a tela.
  - Os sinais da aba usam os mesmos campos de hoje: trabalhando, esperando você, pronto e erro.
  - O ID da conversa vem do `get_state` e vai para o `identifyChat()`.
  - **Troca de modo** (botão "Terminal"/"Chat" na barra da conversa, ou Ctrl+Shift+M): encerra um processo, espera ele sair e abre o outro com `--session <id>`. Nunca há dois processos na mesma conversa. Se o agente estiver trabalhando ou esperando resposta, ou se houver texto não enviado no terminal, o app pergunta antes. O texto do campo do chat vai para o editor do terminal; se a pessoa voltar antes de ele chegar lá, ele volta ao chat.
  - A rolagem acompanha o fim só enquanto a pessoa não subiu por conta própria. Redimensionar, minimizar ou trocar de aba não tira do fim.
  - Os comandos `/model`, `/new`, `/compact`, `/name`, `/copy`, `/reload` e `/resume` são traduzidos para comandos RPC. Os que só existem no terminal (`/login`, `/settings`, `/mcp`, `/trust`) oferecem abrir o terminal.
  - **Menu da barra (`/`):** mostra tudo o que dá para chamar, em grupos: Atalhos do Estúdio, Conversa e ajustes, Extensões e Skills. O comando selecionado (setas ou mouse) mostra embaixo quando usar, um exemplo e o que o Enter faz. Os textos ficam em `src/chat.js`; um atalho, extensão ou skill sem texto lá aparece com a descrição do próprio arquivo. `/hud`, `/status` e `/header` ficam de fora porque só mexem na barra do terminal. As skills também são achadas sem o prefixo (`/qa`).
  - Partes que podem ser reaproveitadas da versão do celular: `celular/app.js` (`htmlItem`, `md`) e `celular-core.ts` (`transcricao`).

## Aceitação

- Comparação lado a lado no BgDesk, com o Tern rodando o Codex e o Estúdio rodando o Pi, na mesma largura e com uma conversa parecida: Bash com sucesso e com falha, cartão aberto, "Processando", pergunta e seletor. Cores, medidas, fontes e animações devem bater.
- Retomar uma conversa antiga no chat, trocar para o terminal e voltar, sem perder nem bifurcar o histórico.
- Pergunta com uma escolha, várias escolhas e "outra coisa". Trocar o modelo e o esforço pelo campo. Parar uma resposta no meio. Colar uma imagem.
- Cópia de conversa: o commit automático ao fim de cada resposta continua. Complementos: a confirmação continua aparecendo.
- Janela estreita sem rolagem horizontal. Respeitar `prefers-reduced-motion`.
