<p align="center">
  <a href="README.md">English</a> · <b>Português (Brasil)</b>
</p>

<p align="center">
  <img src="./assets/readme/hero.pt-BR.svg" width="100%" alt="Estúdio Desktop: um agente só, testando o seu app ao vivo, na sua frente. À direita, o app com abas de projeto, a conversa no terminal e o painel com o navegador que o agente está usando">
</p>

<p align="center">
  <b>Você pede, um agente constrói e testa o app de verdade, e você assiste ao teste acontecendo, ao lado da conversa.<br>Para apps web e Windows, com o modelo que você já usa.</b>
</p>

<p align="center">
  <a href="#por-que-o-estúdio">Por que o Estúdio</a> ·
  <a href="#um-agente-vence-a-orquestra">Um agente vence a orquestra</a> ·
  <a href="#o-que-vem-junto">O que vem junto</a> ·
  <a href="#começar">Começar</a>
</p>

<p align="center">
  <img src="./assets/readme/estudio-desktop.jpg" width="100%" alt="Captura do Estúdio Desktop: abas dos projetos cafeteria e api-pedidos no alto; à esquerda, o agente clica nos botões pelo Playwright e confirma o total; à direita, o painel mostra a página da cafeteria com o total de R$ 31,00">
  <br>
  <sub>Captura real. Pedimos ao agente que testasse uma página de pedidos. Ele clicou nos botões, conferiu o total de R$ 31,00, e a mesma página apareceu ao vivo no painel.</sub>
</p>

## Por que o Estúdio

O modelo pode ser o mesmo do Claude Code ou do Codex. O que muda é **o que acontece entre o seu pedido e a entrega**.

- **Você vê o resultado, não só lê sobre ele.** O agente usa o app como uma pessoa usaria, com cliques, digitação e capturas de tela. O navegador ou o app que ele está testando aparece ao lado da conversa, ao vivo. Uma build que passou não conta como teste.
- **O método já vem pronto.** Teste real, design antes do código, revisão de usabilidade e o aviso do que ficou sem verificar valem em toda conversa. Você não precisa lembrar de pedir nem montar um prompt próprio.
- **Um agente bem equipado, não uma manada.** Medimos: o mesmo resultado por menos da metade do custo e em um quinto do tempo ([prova abaixo](#um-agente-vence-a-orquestra)).

### Comparado com as alternativas

|  | **Estúdio** | Claude Code ou Codex sem configuração | Orquestradores com vários agentes |
| --- | --- | --- | --- |
| **Quem trabalha** | Um agente com contexto único, do plano ao teste | Um agente | Vários agentes passando o trabalho de um para outro |
| **Método de entrega** | Vem pronto: design, teste real, revisão de UX e resumo honesto | Você escreve e mantém as instruções | Definido pelo fluxo; o agente às vezes pula etapas |
| **Teste de app Windows** | Numa área oculta da área de trabalho, sem tomar a sua tela, uma por conversa | O controle do computador usa a sua tela | Depende do que você integrar |
| **Ver o teste ao vivo** | Painel ao lado da conversa, seguindo a aba | Painel de navegador no app do Claude | Logs e relatórios |
| **Custo e tempo** | Medido: 2,5× mais barato e 4,8× mais rápido que um fluxo orquestrado | Igual ao do Estúdio, sem o método | Mais chamadas de modelo e mais espera |
| **Modelo** | Qualquer provedor do Pi: Claude, OpenAI, Gemini, modelos locais… | O do fornecedor | Varia |
| **Código** | Aberto e local; o perfil inteiro fica versionado no repositório | Fechado | Varia |

O Claude Code evoluiu e hoje também oferece worktrees, controle pelo celular e um painel de navegador. O Estúdio não compete por ter a lista mais longa. Ele aposta em **um jeito de trabalhar que entrega app testado**, numa janela onde dá para ver isso acontecendo.

## Um agente vence a orquestra

Antes de decidir, testamos. Três tickets reais foram resolvidos por um agente só e por um fluxo com orquestrador, implementador e revisor (com Codex). A qualidade foi medida por testes ocultos, que nenhum agente via.

<p align="center">
  <img src="./assets/readme/um-agente.pt-BR.svg" width="100%" alt="Prova interna com 3 tickets: o agente único passou em 60 de 81 testes ocultos, custou US$ 5,40 e levou 19,7 minutos; o fluxo com orquestrador, implementador e revisor passou em 62 de 81, custou US$ 13,62 mais o Codex e levou 93,9 minutos">
</p>

- **Mesma qualidade.** Os dois testes a mais do fluxo orquestrado ficam dentro do ruído: no mesmo ticket, um modelo menor rodando sozinho passou em mais testes que o maior.
- **Menos obediência no fluxo orquestrado.** Ele seguiu o processo pedido em só 2 das 3 execuções. Numa delas, pulou a revisão e fez um commit proibido.
- **Etapas extras também não ajudaram.** Escrever testes antes, ou planejar, revisar e ajustar, custou de 1,5 a 2,1 vezes mais no primeiro ticket, sem ganho de qualidade.

Foi uma execução por fluxo em cada ticket, então a variância não foi medida. Mas o resultado bate com a pesquisa publicada:

<details>
<summary><b>O que os estudos encontraram</b></summary>

| Estudo | O que encontrou |
| --- | --- |
| [When Are Parallel Subagents Effective for Coding?](https://arxiv.org/abs/2611.33893) (Lyu et al., 2026) | Em tarefas sorteadas, subagentes paralelos subiram a taxa de testes ocultos em só 1 a 5 pontos, com custo até **3,8×** maior. **Uma frase pedindo ao agente único que se conferisse recuperou a maior parte do ganho**, por uma fração do custo |
| [Towards a Science of Scaling Agent Systems](https://arxiv.org/abs/2512.08296) (Google Research e DeepMind) | Em 260 configurações, o efeito de vários agentes foi de **+80,8%** em tarefas decomponíveis a **−70%** em planejamento sequencial. Tarefas com muitas ferramentas sofreram com o custo de coordenação |
| [When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop) (Anthropic, 2026) | Em várias implantações, **um agente com skills** frequentemente superou o desenho com subagentes em qualidade, muitas vezes com menos custo e latência |
| [Single-Agent versus Multi-Agent LLM Systems for Automated Programming](https://liang-y-yu.github.io/publication/2025-10-01-paper-title-number-10) (Yu et al., 2025, submetido) | Em 133 problemas, o agente único acertou 98,50% e o sistema com vários agentes 97,74%, levando **4×** mais tempo |
| [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657) (NeurIPS 2025) | Mais de 1.600 execuções de 7 frameworks revelaram 14 modos de falha, entre eles desalinhamento entre agentes e verificação falha da entrega |

</details>

Por isso a regra do Estúdio é **um agente primeiro, vários quando compensa**. A conferência que o primeiro estudo mostrou valer quase tanto quanto os subagentes já vem no método. Os subagentes continuam disponíveis para revisões independentes e para os juízes de usabilidade, quando você pede ou quando a tarefa comprovadamente se divide.

## O que vem junto

### Teste que você vê

- **Apps web** pelo Playwright, num navegador isolado e sem janela. **Apps Windows** pelo BgDesk, numa área oculta da área de trabalho: o agente clica e digita lá enquanto você continua usando o PC.
- **O painel segue a aba.** Ele mostra só o que o agente *desta* conversa está usando. <kbd>Ctrl+Shift+B</kbd> mostra ou recolhe o painel.
- **Ele pede ajuda quando precisa.** Num login, captcha ou pagamento, a aba é marcada e o botão da barra de tarefas pisca. Você assume a área de teste pelo painel e depois devolve.

### Produto bom de usar, não só funcionando

- **Design antes do código.** Todo projeto novo sai com documento de design, direção visual, arte integrada e o fluxo principal testado, não um esboço.
- **Usabilidade como critério de pronto.** As skills de UX (princípios de Norman e heurísticas de Nielsen) entram no desenho das telas e na revisão. Quatro juízes simulam o usuário apressado, o novato, o sabotador e o veterano.
- **Resumo honesto.** Toda entrega termina com o que mudou, o que foi verificado e **o que ficou sem verificar**.

### Várias frentes sem bagunça

- **Um projeto por aba**, cada uma com o seu agente. Ao reabrir, cada aba retoma a conversa onde parou. Abas paradas saem da memória: com 3 abas vivas, o app ficou entre 112 e 114 MB ([medições](RELATORIO.md#ram)).
- **Cópias das conversas.** Quando você abre uma segunda conversa no mesmo projeto, ela trabalha numa cópia isolada (um *git worktree*, num ramo próprio). Duas conversas não editam o mesmo arquivo ao mesmo tempo, e um botão traz o trabalho de volta quando você decidir.
- **Acompanhamento.** Em **Ferramentas**, veja a etapa atual e a próxima do plano de cada conversa, sem reler o terminal.

### Do seu jeito

- **Pelo celular.** Continue as conversas abertas no PC por um app instalável (PWA), numa rede privada do Tailscale, sem porta aberta na internet. As perguntas do agente chegam lá também. [Como funciona](docs/CELULAR.md).
- **Complementos por projeto.** Ligue uma skill ou um servidor MCP só na pasta atual, ou importe de um repositório público do GitHub. Os outros projetos não ficam com o contexto mais pesado. [Detalhes](docs/COMPLEMENTOS.md).
- **Ferramentas incluídas.** CodeGraph, para o agente mapear quem usa o código antes de mexer nele. Pesquisa na web com fontes, que também lê vídeos do YouTube e tópicos do Reddit. Memória opcional entre projetos, a partir de um cofre de notas seu.
- **Em português**, do cabeçalho do terminal aos atalhos. O agente responde na língua em que você escreve.

### Método medido, não opinião

Mudanças no método passam por uma [prova pareada](scripts/prova/LEIAME.md): mesmo modelo, mesmas tarefas e checagens ocultas, antes e depois. Dois exemplos: a memória entre projetos levou um teste de 0 em 3 para 3 em 3, e uma frase mandando conferir o computador antes de perguntar ou supor fez o mesmo.

## Como funciona

<p align="center">
  <img src="./assets/readme/como-funciona.pt-BR.svg" width="100%" alt="Quatro etapas: aba do projeto, terminal real com o estudio.cmd, Pi com o perfil do Estúdio testando pelo Playwright ou pelo BgDesk, e o painel ao vivo">
</p>

O Desktop é a janela (Tauri 2, xterm.js e ConPTY). O agente é o [Pi](https://github.com/earendil-works/pi) com o **perfil do Estúdio**, versionado em [`perfil/`](perfil/NOTICE.md): prompt, skills, extensões e as [versões fixadas](perfil/runtime/package.json) do Pi, Session HUD, CodeGraph e Playwright MCP. O terminal continua real: tudo o que o Pi faz continua disponível.

## Começar

**Requisitos:** Windows 11 e Node.js **22.19 ou superior, de 64 bits** (recomendado: Node 24 LTS). Não precisa de administrador nem do Pi instalado globalmente.

**1. Prepare o perfil.** Na raiz do clone, pelo PowerShell:

```powershell
npm.cmd run setup
```

Ele instala o runtime privado em `%USERPROFILE%\.pi-estudio`, com o prompt, as skills, as extensões e o `estudio.cmd` que o Desktop usa.

**2. Instale o aplicativo.** Compile o instalador a partir do clone. Isso precisa dos [pré-requisitos do Tauri para Windows](https://v2.tauri.app/start/prerequisites/) (Rust, ferramentas C++ do Visual Studio e WebView2) e do [SDK .NET do componente](components/bgdesk/global.json). Se o SDK não estiver no PATH, aponte `ESTUDIO_DOTNET` para o `dotnet.exe`.

```powershell
npm.cmd ci
npm.cmd run build
```

Rode o instalador NSIS gerado em `src-tauri/target/release/bundle/nsis/`. Quando ele perguntar **"Incluir testes de aplicativos Windows?"**, escolha **Sim** para instalar o BgDesk, ou **Não** se você só testa apps web.

**3. Conecte um modelo.** Numa conversa, use `/login` para conectar uma assinatura ou uma chave de API. Escolha o modelo e o esforço no canto da caixa de texto.

> [!IMPORTANT]
> Credenciais, conversas, logs e estado pessoal não vêm do clone. Guarde chaves só na configuração local ou no ambiente, nunca no Git.

<details>
<summary><b>BgDesk: primeiro uso, versão existente e migração</b></summary>

**Primeiro uso num Windows novo:** habilite as sessões de fundo uma vez, no PowerShell como administrador: `& "$env:LOCALAPPDATA\Programs\BgDesk\bgdesk.exe" enable`. Na primeira conexão, o Windows pede a **senha da conta**, não o PIN. O Estúdio não recebe essa senha.

**Já tem o BgDesk?** **Sim** reutiliza uma versão reconhecida sem interromper as sessões. Uma cópia desconhecida não é sobrescrita. O instalador só acrescenta a entrada `bgdesk` se ela faltar na configuração MCP. Numa nova aba, `/mcp` mostra se a ferramenta está disponível.

**Para trocar uma versão antiga pela incluída**, que associa cada área de teste à aba que a criou:

1. Salve o trabalho nas áreas do BgDesk e feche o Estúdio e os outros clientes. No ícone do BgDesk junto ao relógio, escolha **Exit**.
2. Em `%LOCALAPPDATA%\Programs`, renomeie **só a pasta do programa** de `BgDesk` para `BgDesk-backup`. **Não mova `%LOCALAPPDATA%\BgDesk`**: essa é a pasta de dados.
3. Execute o instalador e escolha **Sim**. Numa nova aba, o painel já usa a associação direta.

A instalação silenciosa só inclui o componente com `/BGDESK`. Desinstalar o Estúdio preserva o BgDesk. Veja a [origem da versão incluída](components/bgdesk/ORIGEM.md).

</details>

<details>
<summary><b>Pesquisa na web: YouTube e Reddit</b></summary>

A ferramenta `web_search` busca pela Exa e lê páginas pelo Jina Reader, os dois sem conta, e recorre à busca da Anthropic pelo CLIProxyAPI. Se o [uv](https://docs.astral.sh/uv/) estiver instalado, o setup também instala o [Agent-Reach](https://github.com/Panniantong/Agent-Reach) 1.6.2, que lê legendas do YouTube e tópicos do Reddit. O [YouTube.js](https://github.com/LuanRT/YouTube.js) 18.3.0 é a reserva no YouTube. O Reddit precisa do seu login, uma vez:

```bat
%USERPROFILE%\.pi-estudio\agent-reach\agent-reach.cmd add reddit
%USERPROFILE%\.pi-estudio\agent-reach\agent-reach.cmd login reddit
```

O primeiro comando baixa um navegador próprio (uns 700 MB). Uma conta secundária é mais segura, porque o Reddit pode restringir contas usadas em automação.

</details>

<details>
<summary><b>Atualizar ou recuperar uma instalação</b></summary>

Rodar `npm.cmd run setup` de novo reaproveita o runtime da mesma versão e só preenche arquivos que faltam. Ele nunca substitui as suas preferências, o lançador nem as configurações em `%USERPROFILE%\.pi-estudio\agent`.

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
| [docs/DESIGN.md](docs/DESIGN.md) · [docs/IDENTIDADE.md](docs/IDENTIDADE.md) | Instalação a partir do clone e identidade do Estúdio |
| [docs/ABAS.md](docs/ABAS.md) · [docs/CHATS.md](docs/CHATS.md) · [docs/COPIAS.md](docs/COPIAS.md) | Abas, conversas e cópias das conversas |
| [docs/PAINEL.md](docs/PAINEL.md) · [docs/AVISOS.md](docs/AVISOS.md) | Painel da sessão e aviso de "esperando você" |
| [DECISOES.md](DECISOES.md) · [RELATORIO.md](RELATORIO.md) | Decisões técnicas, testes e memória medida |

## Licença

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE). Qualquer pessoa ou empresa pode usar, alterar e distribuir o projeto, menos a Anthropic e as empresas ligadas a ela, que não recebem direito nenhum, inclusive para treinar IA. Quem usa o Claude como ferramenta no próprio trabalho não tem restrição. O código é público, mas a licença não é de código aberto na definição da OSI. As versões publicadas antes de 22/12/2026 saíram sob a MIT.

Partes do perfil vêm de projetos de terceiros e mantêm as licenças originais. A origem de cada uma está em [`perfil/NOTICE.md`](perfil/NOTICE.md).
