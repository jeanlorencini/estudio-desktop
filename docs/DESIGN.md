# Estúdio a partir de um clone

## Objetivo

Num Windows novo, instalar o mesmo Pi usado pelo Estúdio Desktop, com o modo de trabalho, as skills, as extensões e o seletor de modelo/esforço. O Desktop continua abrindo um terminal real pelo mesmo `estudio.cmd`; não é necessário mudar a interface, o painel nem o formato das conversas.

## Fluxo

1. Em um clone com Node.js e npm, rodar `npm.cmd run setup`. O comando informa o que está instalando e termina com o caminho do lançador e o próximo passo.
2. Abrir o Desktop já instalado ou compilar o instalador NSIS do repositório. Abrir um projeto inicia o Pi privado instalado pelo setup, com Session HUD.
3. Entrar num provedor pelo `/login` ou configurar o CLIProxyAPI local para usar o mesmo Claude. O Pi pode abrir e oferecer login mesmo sem credenciais.

## Limites e recuperação

- `perfil/` é fonte distribuível: defaults, launcher, textos e extensões revisados, licenças e lockfile do runtime. O setup usa a versão exata de Pi, Session HUD (só a interface), CodeGraph e Playwright MCP, sem instalar globalmente nem baixar navegadores.
- O runtime privado fica em `%USERPROFILE%\.pi-estudio\runtime`. A instalação do npm é concluída numa pasta temporária antes de mover o runtime para o destino. O lançador só é criado depois de preparar o perfil.
- Instalar outra vez reaproveita o runtime válido e preenche arquivos ausentes. Nunca substitui launcher, prompts, skills, extensões ou configurações existentes. Runtime incompatível ou incompleto é apontado com uma instrução de recuperação, não removido automaticamente.
- Chaves, tokens, logins, conversas, abas recentes e logs não entram no clone. O setup do perfil não inicia o CLIProxyAPI nem o BgDesk. O NSIS oferece testes Windows como componente opcional: instala o BgDesk com “Encerrar sessão” se estiver ausente ou reutiliza uma versão reconhecida sem derrubá-la. A opção adiciona somente a entrada MCP ausente a uma configuração válida; se o perfil ainda não foi preparado, o setup o configura depois. O Playwright MCP continua no modo isolado e headless; a escolha entre Playwright e BgDesk nas skills não muda.
- O padrão continua Claude Opus 5.5 / `medium` com o proxy configurado. Sem autenticação para ele, o Pi pode usar outro provedor ou pedir login. Preferências e instruções do usuário mantêm precedência.

## Complementos por projeto (Desktop 0.7.0)

O [painel de complementos](COMPLEMENTOS.md) responde a uma pergunta: **o que os agentes desta pasta podem usar?** A biblioteca pessoal reúne a base, as instalações locais descobertas e os itens adicionados. Abrir o painel não executa nenhum deles. A busca filtra os dados já lidos; nome, tipo, origem e chave ficam juntos, e o nome do projeto continua visível. Uma skill e um MCP homônimos são escolhas diferentes.

A chave grava a escolha na hora, sem alterar outra pasta ou reiniciar conversas. **Ligado/Desligado** é a seleção; **Pendente em N conversas** indica que o Pi ainda não confirmou a nova seleção naquela(s) conversa(s). O painel não confunde confirmação de leitura, confiança na pasta, conexão do MCP e resposta do editor. O fluxo de GitHub parte de uma prévia e termina na biblioteca privada, com os itens desligados.

Critério de aceitação: manter jogo e site abertos; encontrar sem cadastrar, ligar só no jogo, confirmar o uso pelo Pi, desligar e tentar de novo também por um subagente. O site e seu rascunho devem continuar como estavam. Não há mudança de prompt ou de regra de QA.

## Chat estilo Tern (decidido em 2026-12-21)

As conversas passam a abrir num chat desenhado pelo Estúdio, idêntico ao chat nativo do Tern com o Codex. O motor continua sendo o Pi, em modo RPC, sobre o mesmo arquivo de sessão. O terminal clássico continua disponível a um clique na mesma aba, e os dois modos nunca rodam juntos. Desenho, referência visual e aceitação: [CHAT.md](CHAT.md).

## Aceitação

- Instalar num perfil descartável com caminho contendo espaços, sem `pi` global como pré-requisito; repetir sem sobrescrever configurações, credenciais ou histórico de teste.
- Pelo Desktop real no BgDesk, observar o Pi num perfil sem credenciais e, com um modelo de teste habilitado sem enviar uma mensagem, clicar nos menus do HUD e confirmar a mudança de esforço.
- Exercitar as checagens das extensões copiadas e conferir que os arquivos distribuíveis não contêm caminhos de máquina nem dados locais.
- O componente novo identifica as áreas pelo ID da execução da aba, herdado pelos subagentes. A área `main`, áreas de outras sessões e nomes compartilhados sem dono inequívoco não entram. Um BgDesk legado conserva a identificação anterior. Fechar/reabrir uma aba nunca reutiliza seu ID.
