# Complementos por projeto

Abra **Complementos** na barra da pasta que você quer configurar. Digite `Unreal`, por exemplo: os resultados aparecem a cada tecla, sem Enter. Confira **tipo e origem** antes de ligar a chave. `unreal-mcp` pode ser tanto o nome de uma **skill** (instruções) quanto o de um **MCP** (servidor de ferramentas). Uma não instala nem ativa o outro.

A biblioteca é compartilhada; a chave é **só do projeto indicado no topo**. Não há botão Salvar. Os itens da base do Estúdio e os MCPs nativos carregados pelo Pi conservam seus padrões. Os demais itens encontrados ou instalados entram **desligados**. É possível desligar também uma capacidade de base; o painel informa o que a pasta deixa de oferecer.

## Onde procurar

| Origem | O que o painel reconhece |
| --- | --- |
| Estúdio e Pi | Skills do perfil, MCPs nativos do Estúdio e da pasta `.pi` do projeto, e instalações conhecidas do Pi global. |
| Aplicativos locais | Skills e/ou configurações MCP de Claude Code, Claude Desktop, Codex, Cursor e VS Code (inclusive perfis e Insiders), convenção `.agents/skills` e skills do OhMyGame. Para plugins do Claude Code, vale o índice de instalações e o escopo registrado, não a mera presença de uma pasta em cache. |
| Projeto aberto | Entre outras, `.pi`, `.claude`, `.cursor`, `.codex`, `.agents/skills`, `.github/skills`, `skills`, `.mcp.json` e `.vscode/mcp.json`. Uma definição associada pelo aplicativo de origem à pasta pai **não** é herdada automaticamente por uma subpasta. |
| Outras pastas | **Adicionar → Incluir pasta** examina uma coleção local de uma vez. O cadastro manual de uma única skill, de um executável já instalado ou de uma URL HTTP(S) continua disponível. |

**Fontes do catálogo** mostra os locais encontrados e os avisos. A descoberta tem limites de profundidade, arquivos e tamanho; não pesquisa o disco inteiro nem a internet. A busca filtra o inventário na memória. Feche e reabra o painel para reler arquivos alterados fora do Desktop. **Revisar** indica uma origem inválida ou um formato incompatível; abra os detalhes para ver o motivo. Itens homônimos conservam suas origens; duas skills com o mesmo nome de comando do Pi não podem ser ligadas juntas.

**Exemplo do Unreal:** abra a pasta à qual o servidor foi associado na configuração do cliente, que pode ser a pasta que contém o projeto Unreal, e não a subpasta do `.uproject`. Encontrar as skills, o plugin ou a definição HTTP não prova que o Editor está aberto. Para usar o MCP nativo, confira [os requisitos da Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-mcp-in-unreal-editor?application_version=5.8), o plugin **ModelContextProtocol**, os toolsets habilitados e o servidor do Editor. O Desktop não instala nem liga esse plugin. Depois da conexão, faça primeiro uma consulta de leitura ao editor correto.

## O que vale para as conversas

- **Ligado/Desligado** é a escolha da pasta. **Pendente em N conversas** significa que uma ou mais conversas abertas ainda não confirmaram a seleção inteira. Iniciar uma PTY ou gravar a preferência não conta como confirmação.
- **Ligar:** uma conversa nova ou recarregada passa a receber o complemento. O Pi continua decidindo se confia na pasta. A filtragem das skills por tipo de projeto continua valendo; uma skill disponível não é necessariamente usada em toda mensagem.
- **Desligar:** a ponte do Desktop bloqueia novas chamadas ao MCP revogado e deixa de oferecer as instruções da skill nos novos turnos. Subagentes do Estúdio herdam a política da pasta. Pode ser preciso recarregar para atualizar a lista que o Pi já exibe ou encerrar um transporte. A mudança não desfaz uma chamada em andamento nem apaga instruções lidas anteriormente.
- **Aplicar sem perder trabalho:** abra outra conversa, ou use a recarga que o painel oferecer. Se houver atividade ou possibilidade de texto no editor, o Desktop não reinicia a PTY por conta própria. **Copiar /reload e voltar ao Pi** copia o comando, não o envia. Cole apenas num prompt vazio; não substitua um rascunho. As conversas de outras pastas não precisam de recarga.
- **Conferir um servidor:** a confirmação do Pi é da **seleção**, não da conexão. **Copiar /mcp e voltar ao Pi** permite verificar as ferramentas, o transporte ou o login no diagnóstico nativo. Uma conexão MCP não comprova que o aplicativo externo respondeu.

O escopo é o carregamento de skills e o acesso via MCP nas conversas Pi abertas pelo **Estúdio Desktop**, na versão fixada em `PI_VERSION` (`components/complementos/preload.cjs`). Não é uma sandbox do Windows: não muda permissões do disco, não impede o uso independente de um executável, não gerencia extensões arbitrárias e não modifica o terminal manual ou outros clientes de IA.

## Pastas deste projeto

No topo do painel, **Pastas deste projeto** diz onde o agente pode abrir subagentes: só a pasta do projeto (padrão), pastas extras que você inclui, ou **Computador todo**. A lista é de cada projeto e vale já para o próximo subagente, sem recarregar.

- Um subagente numa pasta extra usa os complementos **deste** projeto. Os complementos locais do projeto (que dependem de o Pi confiar na pasta) ficam de fora nas pastas extras.
- Quando o agente pede um subagente fora da lista, a recusa explica o motivo e ele chama `add_project_folder`, que pergunta na tela. Com o sim, a pasta entra na lista na hora. Um não vale até o fim da conversa.
- O agente fica sabendo da lista por uma linha oculta quando ela não é o padrão ou muda.
- **Não é uma trava.** Pelo terminal e pelas ferramentas de arquivo o agente continua alcançando o disco todo.
- As [cópias das conversas](COPIAS.md) ficam dentro do projeto (`.estudio\copias`), então não precisam entrar nesta lista: usam os complementos e a confiança do projeto.

## Adicionar do GitHub

1. Em **Adicionar**, cole a URL HTTPS de um **repositório público** ou de uma **subpasta** (`/tree/ref/pasta`) e clique em **Ver prévia**. Nenhum script é executado. A prévia fixa o commit e mostra os itens compatíveis, sua origem e os requisitos conhecidos.
2. Marque os itens desejados e clique em **Instalar seleção**. A operação só publica o lote completo se a verificação passar. Os itens ficam na biblioteca privada do Desktop, não no projeto, e continuam desligados. O filtro mostra a origem adicionada para você decidir o que ligar.
3. Skills são importadas com seus arquivos auxiliares. Para MCPs, são aceitos endpoints HTTP Streamable compatíveis e pacotes npm públicos com versão exata e um bin Node único. O instalador privado requer **Node com npm 10 ou 11**, confere os arquivos e suas dependências e instala sem scripts de ciclo de vida ou instalação global. O MCP não é executado ao instalar. Repositório GitHub e pacote do registro npm são origens distintas.

Um README com comandos de instalação, um repositório só de código-fonte, uma release binária, um plugin de editor ou uma definição que exige parâmetros não suportados **não** são instaladores automáticos. Nesses casos o painel explica o limite. Nenhuma dependência global é instalada como alternativa silenciosa. Use somente origens em que você confia: skills podem orientar ações, executáveis rodam com as permissões da sua conta e um MCP remoto pode receber dados do projeto.

## Privacidade e atualização

As escolhas e as pastas adicionadas ficam em `catalogo.sqlite3` nas preferências privadas do Desktop; as instalações do GitHub ficam na subpasta `biblioteca`. O identificador da origem distingue os itens. O catálogo não expõe comandos, argumentos, headers ou credenciais das configurações de outros aplicativos. Definições compatíveis são relidas da origem pelo runtime: não há cópia desses segredos para o banco, para a interface ou para o Git do projeto. Configurações que dependem de comandos de credenciais, entradas interativas ou opções não portáveis podem aparecer como indisponíveis.

**Migração da 0.6.0:** o Desktop preserva o cadastro manual e as seleções antigas de skills de `addons.json`, assim como as definições nativas já existentes em `.pi/mcp.json`. A chave nova não reescreve esses arquivos. Instale o NSIS 0.7.0 e reabra o Desktop; **não** é necessário refazer o setup do Pi. A versão não instala complementos por antecipação.

## Como foi verificado

O [conjunto de provas](../scripts/prova/) cobre descoberta por origem e escopo, migração, alterações concorrentes, privacidade e instalação privada. Com o Pi real (1.8.0 e, desde 2026-12-21, 1.10.0) e um provedor de respostas fixas local, a revogação bloqueou a próxima chamada do agente sem prejudicar o servidor ainda permitido. Um subagente iniciado pelo agente depois da mudança não recebeu a skill retirada, tentou a ferramenta revogada sem alcançar seu servidor e usou a ferramenta ainda permitida. Foram usados MCPs de teste e nenhum serviço de modelo externo.

No executável Windows em BgDesk: duas pastas abertas, busca por `Unreal`, ativação só no jogo e recarga reconhecida pelo painel. O MCP de teste recebeu `initialize` e `tools/list` só no jogo; ao desligar, a conversa antiga foi impedida de usar a seleção desatualizada e a skill saiu da lista após `/reload`. O rascunho do site permaneceu no terminal. No binário extraído do NSIS final, uma skill pública recebeu prévia, foi instalada no perfil descartável, apareceu desligada e só foi carregada após seleção e recarga. O inventário do jogo real foi lido sem executar seu conector; não foi feita uma consulta ao Unreal Editor nem instalação sobre o perfil pessoal.
