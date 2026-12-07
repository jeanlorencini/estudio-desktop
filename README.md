<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="Estúdio Desktop: o terminal do agente e a tela que ele está testando, lado a lado numa janela">
</p>

<p align="center">
  <b>Um app Windows para trabalhar com o agente <a href="https://github.com/earendil-works/pi">Pi</a>: a conversa num terminal real e, ao lado, o navegador ou o app que ele está testando, ao vivo.</b>
</p>

<p align="center">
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

## O que ele faz

- **Um projeto por aba, cada uma com o seu agente.** Deixe um projeto trabalhando e vá ver outro. Ao reabrir, cada aba retoma a conversa onde parou. <kbd>Ctrl+Shift+T</kbd> abre um projeto, <kbd>Ctrl+Tab</kbd> alterna e <kbd>Ctrl+Shift+N</kbd> começa outro chat no mesmo projeto.
- **A tela do teste ao lado da conversa.** O painel mostra só o que o agente *desta* aba está usando: o navegador do Playwright, que roda escondido, ou a área do BgDesk onde ele testa um app Windows. <kbd>Ctrl+Shift+B</kbd> mostra ou recolhe o painel.
- **Avisa quando o agente espera por você.** Uma pergunta, um login ou um pedido de ajuda marcam a aba e fazem o botão da barra de tarefas piscar se a janela estiver atrás de outra. Pelo painel, você assume o controle e devolve.
- **Terminal do projeto.** No **+** do painel, um shell aberto na pasta do projeto (PowerShell 7, Windows PowerShell ou `cmd`) para rodar comandos sem atrapalhar o agente.
- **Leve.** Abas paradas são soltas da memória e voltam pelo id da conversa. Com 3 abas vivas, o app ficou entre 112 e 114 MB de memória privada e no máximo 270 MB de commit ([medições](RELATORIO.md#ram)).

## Como funciona

<p align="center">
  <img src="./assets/readme/como-funciona.svg" width="100%" alt="Quatro etapas: aba do projeto, terminal real com o estudio.cmd, Pi com o perfil do Estúdio testando pelo Playwright ou pelo BgDesk, e o painel ao vivo">
</p>

O Desktop é a janela (Tauri 2, xterm.js e ConPTY). O agente é o Pi com o **perfil do Estúdio**, versionado em [`perfil/`](perfil/NOTICE.md): prompt, skills, extensões e as [versões fixadas](perfil/runtime/package.json) do Pi, Session HUD, CodeGraph e Playwright MCP. O setup instala uma cópia desse perfil para cada conta do Windows.

## Começar

**Requisitos:** Windows 11 e Node.js **22.19 ou superior, de 64 bits** (recomendado: Node 24 LTS). Não precisa de administrador nem do Pi instalado globalmente.

### 1. Preparar o perfil

Na raiz do clone, pelo PowerShell:

```powershell
npm.cmd run setup
```

O setup instala o runtime privado em `%USERPROFILE%\.pi-estudio`, com os prompts, as skills, as extensões e o `estudio.cmd` que o Desktop usa.

### 2. Instalar o aplicativo

Se o Estúdio Desktop já estiver instalado, abra-o e escolha uma pasta de projeto. Para gerar o instalador, instale os [pré-requisitos do Tauri para Windows](https://v2.tauri.app/start/prerequisites/) (Rust, ferramentas C++ do Visual Studio e WebView2) e rode:

```powershell
npm.cmd ci
npm.cmd run build
```

Rode o instalador NSIS gerado em `src-tauri/target/release/bundle/nsis/`.

### 3. Conectar um modelo

- **Qualquer provedor do Pi:** numa conversa, use `/login`. Escolha o modelo e o esforço no canto superior direito da caixa de texto. `/hud` alterna para o visual padrão.
- **O padrão do Estúdio, Claude Opus 5.5 com esforço médio:** configure seu [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) local para servir `claude-opus-5-5` em `http://127.0.0.1:8317`, pela API Anthropic. Defina `ESTUDIO_CLIPROXY_API_KEY` nas variáveis de ambiente **da sua conta** e reabra o Desktop. Para outra rota, ajuste o `agent\models.json` **do perfil instalado**, não o [modelo versionado](perfil/agent/models.template.json).

> [!IMPORTANT]
> Credenciais, conversas, logs e estado pessoal não vêm do clone. Guarde chaves só na configuração local ou no ambiente, nunca no Git.

## Ferramentas de teste visual

| Ferramenta | Para quê | Instalação |
| --- | --- | --- |
| **Playwright MCP** | Apps web, no Microsoft Edge instalado, isolado e sem janela | Vem com o setup, sem baixar navegadores |
| **BgDesk** | Apps Windows e automação de tela, teclado e mouse, numa área oculta do desktop | Instalação e login próprios |

Sem o BgDesk, o Pi funciona normalmente, mas sem capturar nem controlar o desktop. `/mcp` mostra o estado dos servidores. Se o BgDesk já estiver em `%LOCALAPPDATA%\Programs\BgDesk\bgdesk.exe`, o setup o configura sozinho.

<details>
<summary><b>Adicionar o BgDesk depois do setup</b></summary>

Adicione o servidor ao perfil em uso e abra uma aba nova:

```powershell
$perfil = "$env:USERPROFILE\.pi-estudio"
$pi = "$perfil\runtime\node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js"
node.exe $pi --agent-dir "$perfil\agent" mcp add bgdesk --exposure direct --description "Entrada real e verificação em uma área privada do desktop Windows. O ask_user espera até 300 s por chamada; para esperar mais, chame de novo." -- "$env:LOCALAPPDATA\Programs\BgDesk\bgdesk.exe" mcp
node.exe -e 'const f=process.argv[1],j=require(f);j.mcpServers.bgdesk.timeout=330;require(`fs`).writeFileSync(f,JSON.stringify(j,null,2))' "$perfil\agent\mcp.json"
```

A segunda linha dá ao BgDesk 330 s por chamada. Sem ela, o Pi corta o `ask_user` aos 60 s, e o BgDesk fica preso até o fim da espera.

</details>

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

[MIT](LICENSE). O perfil adapta o modo de trabalho do OhMyGame (Apache 2.0) e inclui código e skills de terceiros sob MIT. Essas partes mantêm as licenças originais, e a origem de cada uma está em [`perfil/NOTICE.md`](perfil/NOTICE.md).
