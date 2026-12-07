# Estúdio Desktop

O Desktop reúne o terminal do Pi e o painel de testes em uma janela. O Git contém o aplicativo e o [perfil do Estúdio](perfil/NOTICE.md); a instalação prepara uma cópia local do perfil para cada conta do Windows.

## Preparar um Windows novo

No Windows 11, instale o Node.js **22.19 ou superior, de 64 bits** (recomendado: Node 24 LTS). Na raiz do clone, pelo PowerShell:

```powershell
npm.cmd run setup
```

O setup baixa as [versões fixadas](perfil/runtime/package.json) do Pi, Session HUD, CodeGraph e Playwright MCP. Também instala os prompts, as skills, as extensões e o `estudio.cmd` esperado pelo Desktop. Não precisa instalar o Pi globalmente nem rodar como administrador.

### Instalar o aplicativo

Se o Estúdio Desktop já estiver instalado, abra-o e escolha uma pasta de projeto. Para gerar o instalador do aplicativo neste clone, instale os [pré-requisitos do Tauri para Windows](https://v2.tauri.app/start/prerequisites/) (Rust, ferramentas C++ do Visual Studio e WebView2) e rode:

```powershell
npm.cmd ci
npm.cmd run build
```

Rode o instalador NSIS gerado em `src-tauri/target/release/bundle/nsis/`. Ele instala a janela; `npm.cmd run setup` prepara o Pi que roda nela.

### Conectar seus modelos

- **Qualquer provedor do Pi:** abra uma conversa e use `/login`. Depois escolha o modelo e o esforço no canto superior direito da caixa de texto. `/hud` alterna de volta para o visual padrão.
- **O mesmo padrão do Estúdio — Claude Opus 5.5, esforço médio:** configure seu [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) local para disponibilizar `claude-opus-5-5` em `http://127.0.0.1:8317`, pela API Anthropic. Defina `ESTUDIO_CLIPROXY_API_KEY` nas variáveis de ambiente **da sua conta** com a chave do seu proxy e reabra o Desktop. Se a rota for diferente, ajuste o `agent\models.json` **do perfil instalado**, não o [modelo versionado](perfil/agent/models.template.json).

Credenciais, conversas, logs e estado pessoal não são instalados pelo clone. Salve chaves só na configuração local ou no ambiente; não as coloque no Git.

### Ferramentas de teste visual

- **Playwright MCP** usa o Microsoft Edge instalado, em modo isolado e sem janela própria. O setup não baixa navegadores.
- **BgDesk** tem instalação e login próprios. Se já estiver em `%LOCALAPPDATA%\Programs\BgDesk\bgdesk.exe`, um perfil novo já recebe sua configuração. Se for instalado depois, adicione o servidor ao perfil em uso e reinicie a aba:

```powershell
$perfil = "$env:USERPROFILE\.pi-estudio"
$pi = "$perfil\runtime\node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js"
node.exe $pi --agent-dir "$perfil\agent" mcp add bgdesk --exposure direct --description "Entrada real e verificação em uma área privada do desktop Windows. O ask_user espera até 300 s por chamada; para esperar mais, chame de novo." -- "$env:LOCALAPPDATA\Programs\BgDesk\bgdesk.exe" mcp
node.exe -e 'const f=process.argv[1],j=require(f);j.mcpServers.bgdesk.timeout=330;require(`fs`).writeFileSync(f,JSON.stringify(j,null,2))' "$perfil\agent\mcp.json"
```

A segunda linha dá ao BgDesk 330 s por chamada. Sem ela, o Pi corta o `ask_user` aos 60 s, e o BgDesk fica preso até o fim da espera.

Sem BgDesk, o Pi ainda funciona; a captura e o controle do desktop ficam indisponíveis. `/mcp` mostra o estado dos servidores.

## Instalação existente

Rodar o setup de novo reaproveita o runtime da mesma versão e só preenche arquivos que faltam. Suas preferências e o lançador existente não são substituídos. Para passar a usar o lançador deste clone, feche o Estúdio, renomeie `%USERPROFILE%\.local\bin\estudio.cmd` para guardar uma cópia e rode o setup novamente. As configurações em `%USERPROFILE%\.pi-estudio\agent` continuam suas.

Se o setup indicar um runtime incompleto ou de outra versão, feche o Desktop, renomeie apenas `%USERPROFILE%\.pi-estudio\runtime` e rode o setup novamente. Não apague o perfil inteiro.

Os limites da instalação estão no [documento de design](docs/DESIGN.md). Para testar a criação e a preservação do perfil, rode `npm.cmd run test:setup`.
