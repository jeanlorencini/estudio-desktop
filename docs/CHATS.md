# Vários chats por projeto

Pedido: começar um chat novo no mesmo projeto e alternar entre os chats com facilidade, sem pesar na RAM. Referência: o OhMyGame.

## Como o OhMyGame faz

- **A lista vem do disco.** `conversations.js` e `conversation-cache.js` leem as conversas do projeto direto dos `.jsonl` do pi, guardando no máximo 32 numa cache LRU. Para isso, conversa nenhuma precisa estar carregada.
- **Uma conversa só vai para a memória quando é usada** (`agent.js`, `#getSession`), e várias podem rodar ao mesmo tempo.
- **Conversa parada sai da memória.** `#releaseIdleSessions` roda a cada 60 s e solta a sessão que está parada há 15 min. Uma conversa ocupada (turno aberto, fila, mudança pendente) tem o relógio renovado. A próxima mensagem carrega a conversa de novo do arquivo.

## Decisão de produto 13: os chats ficam dentro da aba do projeto

O Jean escolheu este modelo, que é o do OhMyGame:

- **A barra continua com uma aba por projeto.** O sinal da aba junta os chats do projeto: se um chat de fundo precisa de você, a aba mostra o "!" mesmo que o chat à vista esteja parado.
- **O seletor de conversas** fica ao lado do "+", na barra: "💬 Título do chat ▾" (Ctrl+Shift+E). Ele lista as conversas do projeto, da mais recente para a mais antiga, com o estado das que estão rodando: à vista, trabalhando, precisa de você, terminou, rodando. "Novo chat" (Ctrl+Shift+N) fica no topo da lista e também tem um botão próprio.
- **Trocar de chat não encerra o anterior.** Um chat trabalhando continua trabalhando, como quando se troca de aba.

## Memória

Por dentro, cada chat aberto é uma unidade como as abas da 0.3.0, com o seu terminal e o seu estúdio. As regras de soltura continuam as mesmas, agora contando chats:

- O chat à vista e os chats ocupados nunca são soltos.
- Fica viva no máximo **uma** unidade ociosa de fundo, somando projetos e chats. Uma unidade parada há 10 min é solta.
- **Um chat de fundo solto sai da aba.** O terminal, o estúdio e a unidade vão embora, e a conversa continua salva na lista. Um chat terminado (/quit) que não está à vista também sai. O chat à vista de um projeto de fundo continua sendo solto como antes (fica com a lua).
- **A lista não carrega conversa.** `chat_list` lê 64 KB do começo e 64 KB do fim de, no máximo, 40 arquivos, que são os mais recentes, só quando o seletor abre ou um chat termina um turno.

Com isso, abrir vários chats custa o mesmo que abrir várias abas: cada estúdio vivo pesa ~190 MB privados parado, e os de fundo parados são soltos sozinhos.

## Conversa nova e o id

- **"Novo chat" gera o id no app** (`crypto.randomUUID()`) e abre o estúdio com `estudio.cmd --session-id <id>`. O pi abre a conversa com esse id se ela existir e cria uma nova se não existir (docs/cli.md). O arquivo só aparece depois da primeira mensagem.
- **Só existe uma conversa vazia por projeto, a que está à vista** (2026-12-22). "Novo chat" com ela aberta só põe o cursor no campo, e sair dela a descarta. Com texto digitado ou imagem, ela não é vazia e fica.
- **Retomar procura o arquivo antes.** Ao retomar, se já houver um arquivo `*_<id>.jsonl` na pasta de sessões do projeto, o app usa `--session <id>`, como antes. Se não houver, usa `--session-id <id>`. Assim, um chat novo e vazio que foi solto volta sem o erro "No session found".
- **`/new` e `/resume` dentro do pi** trocam a conversa da unidade no lugar. O OSC 7577 informa o id novo e a unidade passa a ser daquela conversa.

## Lembrar ao reabrir

`config.json` continua com uma entrada por projeto: a pasta e a conversa que estava à vista nele. Os chats de fundo não voltam, porque voltariam soltos. Eles continuam na lista.

## Riscos aceitos

- **Dois chats do mesmo projeto podem mexer nos mesmos arquivos ao mesmo tempo.** É o mesmo que dois terminais na mesma pasta, e o Jean pediu esse uso. Desde 2026-12-20, num projeto com Git, o chat que recebe a primeira mensagem enquanto outro trabalha passa para uma cópia própria ([COPIAS.md](COPIAS.md)); sem Git, o risco continua, com o aviso de outra sessão.
- **`/resume`, dentro do pi, para uma conversa já aberta em outro chat** deixa dois estúdios gravando nela. O seletor do app nunca abre o mesmo id duas vezes.
