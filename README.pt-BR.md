<p align="center">
  <a href="README.md">English</a> · <b>Português (Brasil)</b>
</p>

<p align="center">
  <img src="./assets/readme/hero.pt-BR.svg" width="100%" alt="Estúdio Desktop: o terminal do agente e a tela que ele está testando, lado a lado numa janela">
</p>

<p align="center">
  <b>Um app Windows para trabalhar com o agente <a href="https://github.com/earendil-works/pi">Pi</a>: a conversa num terminal real e, ao lado, o navegador ou o app que ele está testando, ao vivo.</b>
</p>

<p align="center">
  <a href="#por-que-o-estúdio">Por que o Estúdio</a> ·
  <a href="#começar">Começar</a> ·
  <a href="#o-que-ele-faz">O que ele faz</a> ·
  <a href="#como-funciona">Como funciona</a> ·
  <a href="docs/DESIGN.md">Design</a>
</p>

<p align="center">
  <img src="./assets/readme/estudio-desktop.jpg" width="100%" alt="Captura do Estúdio Desktop: abas dos projetos cafeteria e api-pedidos no alto; à esquerda, o Pi clica nos botões pelo Playwright e confirma o total; à direita, o painel mostra a página da cafeteria com o total de R$ 31,00">
  <br>
  <sub>Captura real: pedimos ao agente que testasse uma página de pedidos. Ele clicou pelo Playwright, conferiu o total e, ao lado, o painel mostrou a mesma página.</sub>
</p>

## Por que o Estúdio

O modelo pode ser o mesmo que você usa no Claude Code ou no Codex. A diferença está no **método que vem junto em toda conversa** e na decisão de usar **um agente bem equipado em vez de uma fábrica de agentes**.

### O que o agente faz sem você precisar pedir

Usando o Claude Code ou o Codex sem instruções próprias, cada item abaixo depende de você lembrar de pedir. No Estúdio, eles estão no [prompt do perfil](perfil/prompt.md) e nas [skills](perfil/skills) e valem em toda conversa:

| Regra | Como o Estúdio trabalha |
| --- | --- |
| **Teste de verdade** | Usa o app com entrada real e capturas de tela, porque "um build que passa não é um teste". Testa apps web pelo Playwright e apps Windows pelo BgDesk, numa área oculta que não toma a sua tela |
| **Final honesto** | Termina com o que mudou, o que foi verificado e **o que ficou sem verificar** |
| **Projeto novo completo** | Entrega documento de design, direção visual, arte integrada e o fluxo principal funcionando e testado, não um esboço |
| **Projeto existente preservado** | Faz a menor mudança confiável, sem desfazer o que você mudou. Antes de editar, mapeia com o CodeGraph quem usa o código afetado |
| **Design e usabilidade** | Envia o `docs/DESIGN.md` junto com cada mensagem e revisa as telas pelas heurísticas de Nielsen e pelos princípios de Norman |
| **Contexto enxuto** | Mostra as skills de JavaScript, Rust, Python ou C++ só quando o projeto tem os arquivos delas |
| **Feito para Windows** | Sobe servidores numa porta livre e os encerra pelo PID e pela hora de início, sem derrubar outro processo |

As mudanças relevantes no prompt e nas skills passam por uma [prova pareada](scripts/prova/LEIAME.md): mesmo modelo, mesmas tarefas e checagens ocultas, antes e depois.

### Um agente, não uma fábrica

Testamos isso antes de decidir. Numa prova interna em dezembro de 2026, três tickets reais foram resolvidos por um agente só e por fluxos com mais agentes (orquestrador, implementador e revisor com Codex). A qualidade foi medida por testes ocultos que nenhum agente via.

<p align="center">
  <img src="./assets/readme/um-agente.pt-BR.svg" width="100%" alt="Prova interna com 3 tickets: o agente único passou em 60 de 81 testes ocultos, custou US$ 5,40 e levou 19,7 minutos; o fluxo com orquestrador, implementador e revisor passou em 62 de 81, custou US$ 13,62 mais o Codex e levou 93,9 minutos">
</p>

- Os 2 testes a mais do fluxo orquestrado provavelmente são ruído. No mesmo ticket, um modelo menor rodando sozinho passou em mais testes que o maior.
- O fluxo orquestrado seguiu o processo pedido em só 2 das 3 execuções. Numa, pulou a revisão e fez um commit proibido.
- Dois fluxos intermediários (testes antes da implementação; plano, revisão e ajuste) custaram de 1,5 a 2,1 vezes mais no primeiro ticket, sem ganho de qualidade.

Foi uma execução por fluxo em cada ticket, então a variância não foi medida. Os resultados batem com a pesquisa publicada:

| Estudo | O que encontrou |
| --- | --- |
| [When Are Parallel Subagents Effective for Coding?](https://arxiv.org/abs/2611.33893) (Lyu et al., 2026) | Em tarefas sorteadas, subagentes paralelos subiram a taxa de testes ocultos em só 1 a 5 pontos, com custo até **3,8×** maior. **Uma frase pedindo ao agente único que se conferisse** (sondar antes o programa de referência) **recuperou a maior parte do ganho**, por uma fração do custo. Uma replicação menor com Opus 5.5 no Claude Code mostrou padrões parecidos |
| [Towards a Science of Scaling Agent Systems](https://arxiv.org/abs/2512.08296) (Google Research e DeepMind) | Em 260 configurações, o efeito de vários agentes foi de **+80,8%** em tarefas decomponíveis a **−70%** em planejamento sequencial. Tarefas com muitas ferramentas sofreram com o custo de coordenação |
| [When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop) (Anthropic, 2026) | Em várias implantações, **um agente com skills** frequentemente superou o desenho com subagentes em qualidade, muitas vezes com menos custo e latência |
| [Single-Agent versus Multi-Agent LLM Systems for Automated Programming](https://liang-y-yu.github.io/publication/2025-10-01-paper-title-number-10) (Yu et al., 2025, submetido) | Em 133 problemas, o agente único acertou 98,50% e o sistema com vários agentes 97,74%, que levou **4×** mais tempo |
| [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657) (NeurIPS 2025) | Mais de 1.600 execuções de 7 frameworks revelaram 14 modos de falha, entre eles desalinhamento entre agentes e verificação falha da entrega |

Por isso o Estúdio segue a regra **um agente primeiro, vários quando compensa**. O agente principal planeja, implementa e verifica com contexto único, e a verificação que o primeiro estudo mostrou valer quase tanto quanto os subagentes já vem no prompt. Subagentes continuam disponíveis: os juízes de usabilidade e as revisões independentes rodam quando você pede ou quando a tarefa comprovadamente se divide.

## O que ele faz

- **Um projeto por aba, cada uma com o seu agente.** Deixe um projeto trabalhando e vá ver outro. Ao reabrir, cada aba retoma a conversa onde parou. <kbd>Ctrl+Shift+T</kbd> abre um projeto, <kbd>Ctrl+Tab</kbd> alterna e <kbd>Ctrl+Shift+N</kbd> começa outro chat no mesmo projeto.
- **A tela do teste ao lado da conversa.** O painel mostra só o que o agente *desta* aba está usando: o navegador do Playwright, que roda escondido, ou a área do BgDesk onde ele testa um app Windows. <kbd>Ctrl+Shift+B</kbd> mostra ou recolhe o painel.
- **Avisa quando o agente espera por você.** Uma pergunta, um login ou um pedido de ajuda marcam a aba e fazem o botão da barra de tarefas piscar se a janela estiver atrás de outra. Pelo painel, você assume o controle e devolve.
- **Terminal do projeto.** No **+** do painel, um shell aberto na pasta do projeto (PowerShell 7, Windows PowerShell ou `cmd`) para rodar comandos sem atrapalhar o agente.
- **Leve.** Abas paradas são soltas da memória e voltam pelo id da conversa. Com 3 abas vivas, o app ficou entre 112 e 114 MB de memória privada e no máximo 270 MB de commit ([medições](RELATORIO.md#ram)).

**Acompanhamento:** em **Ferramentas**, veja a etapa atual e a próxima do plano desta conversa. Ao reabrir, **Último registro** distingue o histórico do trabalho em andamento. [Como funciona](docs/acompanhamento/INTEGRACAO.md).

**Complementos por projeto:** abra **Complementos**, digite um nome (por exemplo, `Unreal`) e ligue a skill ou o MCP só na pasta atual. O catálogo encontra itens locais e da base; **Adicionar** importa de um repositório público do GitHub para uma biblioteca privada. [Fontes, pendências de conversas e verificação da conexão](docs/COMPLEMENTOS.md).

## Como funciona

<p align="center">
  <img src="./assets/readme/como-funciona.pt-BR.svg" width="100%" alt="Quatro etapas: aba do projeto, terminal real com o estudio.cmd, Pi com o perfil do Estúdio testando pelo Playwright ou pelo BgDesk, e o painel ao vivo">
</p>

O Desktop é a janela (Tauri 2, xterm.js e ConPTY). O agente é o Pi com o **perfil do Estúdio**, versionado em [`perfil/`](perfil/NOTICE.md): prompt, skills, extensões e as [versões fixadas](perfil/runtime/package.json) do Pi, Session HUD, CodeGraph e Playwright MCP. O setup instala uma cópia desse perfil para cada conta do Windows.

## Começar

**Requisitos:** Windows 11 e Node.js **22.19 ou superior, de 64 bits** (recomendado: Node 24 LTS). Instalar o perfil e o Desktop não exige administrador nem uma instalação global do Pi.

### 1. Preparar o perfil

Na raiz do clone, pelo PowerShell:

```powershell
npm.cmd run setup
```

O setup instala o runtime privado em `%USERPROFILE%\.pi-estudio`, com os prompts, as skills, as extensões e o `estudio.cmd` que o Desktop usa.

### 2. Instalar o aplicativo

O instalador x64 do Estúdio Desktop 0.8.0 inclui o BgDesk como opção. **Se já usa um BgDesk antigo e quer a associação direta por aba**, comece pela [migração](#migrar-um-bgdesk-existente) para executar o instalador uma única vez.

Para **compilar** o instalador a partir do clone, instale os [pré-requisitos do Tauri para Windows](https://v2.tauri.app/start/prerequisites/) (Rust, ferramentas C++ do Visual Studio e WebView2) e o [SDK .NET do componente](components/bgdesk/global.json). Se o SDK não estiver no PATH, aponte `ESTUDIO_DOTNET` para o `dotnet.exe`. Rode:

```powershell
npm.cmd ci
npm.cmd run build
```

Rode o instalador NSIS gerado em `src-tauri/target/release/bundle/nsis/`.

### 3. Conectar um modelo

Numa conversa, use `/login` para conectar uma assinatura ou uma chave de API de um dos provedores do Pi. Depois, escolha o modelo e o esforço no canto superior direito da caixa de texto. `/hud` alterna para o visual padrão do Pi.

> [!IMPORTANT]
> Credenciais, conversas, logs e estado pessoal não vêm do clone. Guarde chaves só na configuração local ou no ambiente, nunca no Git.

## Pesquisa na web

A ferramenta `web_search` faz cada pesquisa numa chamada à parte e devolve só a resposta com as fontes. Ela busca pela Exa e lê páginas pelo Jina Reader, os dois sem conta, e recorre à busca da Anthropic pelo CLIProxyAPI.

Se o [uv](https://docs.astral.sh/uv/) estiver instalado, o setup também instala o [Agent-Reach](https://github.com/Panniantong/Agent-Reach) 1.6.2 em `%USERPROFILE%\.pi-estudio\agent-reach`. Com ele, o `web_search` lê legendas do YouTube e tópicos do Reddit com os comentários. Sem o uv, o resto funciona igual. O setup também instala o [YouTube.js](https://github.com/LuanRT/YouTube.js) 18.3.0 pelo npm em `%USERPROFILE%\.pi-estudio\youtubejs`; quando o Agent-Reach falha no YouTube, ou não está instalado, o `web_search` passa na hora para ele. O Reddit precisa do seu login, uma vez:

```bat
%USERPROFILE%\.pi-estudio\agent-reach\agent-reach.cmd add reddit
%USERPROFILE%\.pi-estudio\agent-reach\agent-reach.cmd login reddit
```

O primeiro comando baixa um navegador próprio (uns 700 MB). O segundo o abre para você entrar na conta; uma conta secundária é mais segura, porque o Reddit pode restringir contas usadas em automação.

## Ferramentas de teste visual

| Ferramenta | Para quê | Instalação |
| --- | --- | --- |
| **Playwright MCP** | Apps web, no Microsoft Edge instalado, isolado e sem janela | Vem com o setup, sem baixar navegadores |
| **BgDesk** | Apps Windows e automação de tela, teclado e mouse, numa área oculta do desktop | Opcional no instalador do Desktop, com o runtime incluído |

Quando o instalador perguntar **“Incluir testes de aplicativos Windows?”**:

- **Só testa apps web?** Escolha **Não**. O Playwright continua disponível e nada é removido.
- **Ainda não tem o BgDesk?** Escolha **Sim**. A versão incluída mantém **Encerrar sessão** e associa cada área de teste à aba que a criou, inclusive as áreas dos subagentes. A associação é automática; não há uma opção à parte para ativá-la.
- **Já tem o BgDesk?** **Sim** reutiliza uma versão reconhecida sem interromper as sessões. Se for a versão pública 2.0.0 ou a compilação anterior com “Encerrar sessão”, o painel continua usando o método antigo. Para mudar, siga a [migração](#migrar-um-bgdesk-existente). Uma cópia desconhecida não é sobrescrita.

Com **Sim**, o instalador só acrescenta a entrada `bgdesk` se ela faltar na configuração MCP existente; se o perfil ainda não existe, prepare-o no passo 1. Numa nova aba, `/mcp` mostra se a ferramenta está disponível.

**Primeiro uso em um Windows novo:** habilite as sessões de fundo uma vez, no PowerShell como administrador: `& "$env:LOCALAPPDATA\Programs\BgDesk\bgdesk.exe" enable`. Na primeira conexão, o Windows pede a **senha da conta**, não o PIN. O Estúdio não recebe essa senha.

### Migrar um BgDesk existente

Se quer trocar a versão antiga pela incluída no Estúdio, faça o backup **antes de executar o instalador**:

1. Salve o trabalho nas áreas do BgDesk e feche o Estúdio e os outros clientes que usam essas áreas. No ícone do BgDesk junto ao relógio, escolha **Exit**.
2. No Explorador de Arquivos, abra `%LOCALAPPDATA%\Programs` e renomeie **somente a pasta do programa** de `BgDesk` para `BgDesk-backup` (ou outro nome livre). **Não mova `%LOCALAPPDATA%\BgDesk`**: essa é a pasta de dados.
3. Execute o instalador atual e escolha **Sim**. Abra o Estúdio e inicie uma nova aba: o painel já usa a associação direta. Não é preciso refazer o setup do Pi nem editar o perfil existente.

A instalação silenciosa só inclui o componente com `/BGDESK`. Desinstalar o Estúdio preserva o BgDesk compartilhado. Veja a [origem da versão incluída](components/bgdesk/ORIGEM.md).

## Atualizar uma instalação existente

Rodar `npm.cmd run setup` de novo reaproveita o runtime da mesma versão e só preenche arquivos que faltam. Ele nunca substitui suas preferências, o lançador nem as configurações em `%USERPROFILE%\.pi-estudio\agent`.

<details>
<summary><b>Trocar o lançador ou recuperar um runtime incompleto</b></summary>

- **Usar o lançador deste clone:** feche o Estúdio, renomeie `%USERPROFILE%\.local\bin\estudio.cmd` para guardar uma cópia e rode o setup de novo.
- **Runtime incompleto ou de outra versão:** feche o Desktop, renomeie só `%USERPROFILE%\.pi-estudio\runtime` e rode o setup de novo. Não apague o perfil inteiro.

</details>

## Desenvolvimento

```powershell
npm.cmd run dev          # app em modo de desenvolvimento (precisa dos pré-requisitos do Tauri)
npm.cmd run test:setup   # instala num perfil descartável e confere a preservação
```

| Documento | Assunto |
| --- | --- |
| [docs/DESIGN.md](docs/DESIGN.md) | Instalação a partir do clone: fluxo, limites e aceitação |
| [docs/ABAS.md](docs/ABAS.md) · [docs/CHATS.md](docs/CHATS.md) | Abas de projeto, conversa retomada e vários chats |
| [docs/PAINEL.md](docs/PAINEL.md) · [docs/AVISOS.md](docs/AVISOS.md) | Painel da sessão e aviso de "esperando você" |
| [DECISOES.md](DECISOES.md) · [RELATORIO.md](RELATORIO.md) | Decisões técnicas, testes e memória medida |

## Licença

[MIT](LICENSE). Partes do perfil vêm de projetos de terceiros e mantêm as licenças originais. A origem de cada uma está em [`perfil/NOTICE.md`](perfil/NOTICE.md).
