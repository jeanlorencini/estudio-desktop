# Cópias das conversas

Pedido do Jean (2026-12-20): cada conversa pode trabalhar numa cópia isolada do projeto, como no Claude Desktop. Medido nas sessões: 58 janelas de 10 min com duas conversas no mesmo projeto, 16 com as duas editando e 4 com arquivo de mesmo nome. As pastas `<projeto>-missao` e `<projeto>-reserva-…` mostram que ele já fazia cópias à mão. O modelo é o Cezar 0.22.0 (`open-mercato/cezar`, `main` de 2026-12-20, MIT), na parte toda do worktree. O desenho foi fechado com o Jean, uma pergunta por vez.

## Quando uma conversa ganha cópia

- **Sozinha, ao enviar a primeira mensagem, se outra conversa estiver trabalhando na pasta do projeto naquele momento** (2026-12-22). Antes contava qualquer conversa aberta, mesmo vazia, ou gravada nos últimos 10 min, mesmo encerrada, e a cópia nascia ao abrir.
  - "Trabalhando" quer dizer o agente no meio de um turno ou esperando uma resposta. Para uma conversa de fora do Desktop (um terminal), vale um turno sem fim gravado há menos de 10 min.
  - Conversa vazia, parada ou encerrada não conta, e abrir uma conversa nunca cria cópia sozinho.
  - A mensagem espera no campo, com um aviso acima dele, e segue sozinha quando a cópia abre. Se a cópia não puder ser criada, a conversa segue na pasta do projeto e avisa.
  - No terminal o app não vê a mensagem sair: a decisão é tomada ao trocar uma conversa vazia para o terminal. Do celular, ao abrir a conversa.
  - Limite aceito: se uma conversa parada voltar a trabalhar enquanto outra usa a mesma pasta, as duas ficam juntas nela. O agente recebe o aviso de outra sessão.
- **Quando você pede**, com "Nova conversa em cópia" no seletor de conversas.
- Só em projeto com Git. Sem Git, a conversa abre na pasta do projeto com o aviso de outra sessão de hoje, e o painel oferece **Iniciar Git aqui**.
- A cópia automática pode ser desligada por projeto no painel.

## Como a cópia nasce (igual ao Cezar)

- **É um `git worktree` num ramo próprio, `estudio/<8 letras>`.** O comando é `git worktree add --no-track -b`.
- **Fica dentro do projeto**, em `.estudio\copias\<id>`, com um `.estudio\.gitignore` que ignora tudo. Por isso ela já conta como pasta do projeto: subagentes, complementos e a confiança do Pi valem sem incluir nada na lista.
- **Parte do último commit do ramo aberto na pasta do projeto.** Antes, o Desktop busca o ramo remoto, com no máximo 15 s de espera, e usa o remoto quando o local está só atrás dele. O que está alterado e não commitado na pasta do projeto não vai junto, e a pasta não é tocada. O agente fica sabendo quantos arquivos ficaram de fora.
- **Os `.env` e `.env.*` da pasta do projeto são copiados** (adaptação ao Windows: o Cezar só os copia por script).
- **`node_modules`, `venv` e outras dependências ficam com o script "Depois de criar uma cópia" do projeto.** O Cezar não clona dependências no Windows. O script roda no Git Bash, na pasta da cópia, com até 30 min. Variáveis: `{{ root_path }}` (pasta do projeto), `{{ worktree_path }}` (cópia) e `{{ worktree_id }}`. Se ele falhar, a aba oferece Tentar de novo, Abrir assim mesmo e Cancelar.
- **Não cria cópia com pouco disco**: o limite é o menor entre 1 GB livre e 2% do disco.
- **Projeto que é uma subpasta de um repositório** (como `laboratorio` dentro de `projeto-grande`): o worktree tem o repositório inteiro, e a conversa trabalha na subpasta equivalente.

## O agente na cópia

- O Pi roda com a pasta da cópia e grava a conversa junto da cópia. O seletor de conversas do projeto lista também as conversas das cópias, e retomar uma delas volta à cópia.
- Uma linha oculta (`customType: copia-conversa`) diz ao agente:
  - onde está a cópia, de que ramo ela saiu e qual é a pasta das outras conversas;
  - que as mudanças são commitadas sozinhas;
  - quantos arquivos não commitados ficaram de fora.

  Ela é enviada na primeira mensagem e depois de uma compactação ou de `/tree`.
- **O índice do CodeGraph do perfil (`.codegraph/`) fica fora do commit automático** e entra no `.git/info/exclude` local, que não é commitado. No teste real, ele foi para o ramo da cópia e travou o merge.
- **Commit automático no ramo da cópia ao fim de cada turno** (`estudio autosave (fim do turno)`), com `git add -A` e `--no-verify`, como o Cezar. Ele não acontece no meio de um merge nem com marcas de conflito no texto. Sem nome e e-mail configurados no Git, o autor é "Estúdio".

## Trazer o trabalho de volta

Os botões ficam na barra da conversa, ao lado do seletor, e mandam um pedido curto ao agente da própria conversa, como no Cezar:

- **Trazer para o projeto:** o agente faz o merge do ramo da cópia no ramo aberto na pasta do projeto. Se houver conflito, ele resolve primeiro na cópia. Sem push.
- **Atualizar com `<ramo>`:** o agente junta o ramo do projeto na cópia.
- **Criar PR:** só aparece com remoto no GitHub. O agente faz push do ramo e abre o PR com `gh`.

Os botões ficam desligados enquanto o agente trabalha ou há texto digitado. "Trazer" fica desligado quando não há nada novo.

## Limpeza (padrões do Cezar)

- Uma varredura roda ao abrir o Desktop e a cada 15 min.
- **Uma cópia que nunca foi usada é apagada com o ramo**: sem conversa gravada, sem commit próprio, sem nada solto na pasta e fechada há mais de 1 h. A cópia pedida e abandonada vazia sai logo ao trocar de conversa.
- **Recolher** apaga só a pasta e mantém o ramo; retomar a conversa recria a pasta e roda o script de novo. Uma cópia sem conversa aberta e sem atividade há 24 h é recolhida se estiver parada há 7 dias ou se estiver além das 10 mais recentes do projeto.
- **Nunca é recolhida** se tiver algo não commitado, se tiver um `.env` diferente do projeto ou se o script "Antes de remover" falhar. A falha do script aparece no painel.
- **Apagar** (no painel, com confirmação) apaga a pasta e o ramo, e a conversa sai da lista.

## Painel "Cópias das conversas"

Abre pelo seletor de conversas do projeto. Ele traz:

- o estado do Git, com o botão **Iniciar Git aqui** em projeto sem Git;
- a chave da cópia automática;
- as cópias, cada uma com a conversa, o ramo, os commits a trazer, o estado e as ações Abrir pasta, Recolher e Apagar;
- os dois scripts do projeto.

Os scripts ficam no Desktop (`copias.json`), nunca num arquivo do repositório. Assim, um projeto clonado não roda comando nenhum sozinho.

**Iniciar Git aqui** faz o mesmo que o Cezar:

1. `git init -b main`;
2. ignora `node_modules/` e os `.env` em `.git/info/exclude`;
3. cria um `.gitignore` padrão só se o projeto não tiver um;
4. faz `git add -A` e o commit "Initial commit".

Ele recusa a pasta pessoal e a raiz de um disco.

## O que não é

- Não é sandbox: pelo terminal, o agente alcança a pasta do projeto e o disco todo.
- Não junta nada sozinho: quem decide é você, pelo botão ou na conversa.
