# Tarefa: Estúdio Desktop

> **Histórico.** Pedido original desta etapa, já cumprido. Não é instrução atual: o estado do projeto está em [ESTADO.md](../ESTADO.md) e as decisões em [DECISOES.md](../../DECISOES.md).

Construa um aplicativo desktop para Windows 11 que junte, numa única janela, o estúdio atual e o visualizador ao vivo do BgDesk.

Você roda em turnos. Escolhas técnicas com resposta certa você decide sozinho e registra, com o motivo, em `DECISOES.md`. Quando a escolha for de produto ou um trade-off sem resposta técnica certa, encerre o turno com a pergunta, numerada e com as opções e a sua recomendação, e pare. A resposta chega na mensagem seguinte. Não pergunte o que você consegue descobrir lendo, rodando ou medindo.

## O que o aplicativo faz

1. **Lado esquerdo: um terminal real** que executa `%USERPROFILE%\.local\bin\estudio.cmd` sem alteração, na pasta de projeto escolhida. O estúdio precisa aparecer exatamente como aparece no terminal hoje: cores, teclado, colar, redimensionar e a TUI do pi.
2. **Lado direito: um painel recolhível** com o visualizador original do BgDesk.
   - Atalho de teclado para mostrar e esconder.
   - Largura redimensionável e lembrada entre execuções.
   - O painel não rouba o foco do teclado do terminal.
3. **Escolha de pasta:** ao abrir, o app usa a última pasta de projeto ou pede uma. O terminal inicia nela.
4. **Instalador único** para Windows (NSIS ou MSI).

## Restrições obrigatórias

- **Não modifique** `%USERPROFILE%\.pi-estudio`, `estudio.cmd`, o pi, nem a instalação ou o código do BgDesk. O app só usa o que já existe, para que os dois possam ser atualizados sem refazer a integração.
- **RAM:** o app (sem contar o estúdio que ele executa) deve somar no máximo 300 MB de working set. Meça a árvore de processos real e informe o número. Referências medidas: pi sozinho 102 MB; estúdio com seus servidores MCP 954 MB; PI-Desktop 1.606 MB (rejeitado por isso e por não preservar o estúdio).
- **Segredos:** o link do visualizador contém um token. Nunca imprima, registre em log, salve em arquivo do projeto ou exponha o token na interface.

## Fatos já verificados sobre o BgDesk

Estes fatos vêm do código-fonte (`src/bgdeskw/WebHub.cs` do repositório enwong93-sketch/background-computer-use) e de um teste real:

- O visualizador é servido em `http://127.0.0.1:<porta>/`. A porta preferida é 47631, mas leia a real.
- O caminho suportado para obter o link é `bgdesk workplace --print`, de `%USERPROFILE%\AppData\Local\Programs\BgDesk\bgdesk.exe`. Ele sobe o host do BgDesk se estiver desligado e imprime o link com o token, sem abrir navegador. Capture a saída em memória.
- Abrir `/?t=<token>` grava um cookie HttpOnly SameSite=Strict e redireciona para `/`.
- O servidor exige o cabeçalho Host igual a `127.0.0.1:<porta>`. Não use `localhost`.
- O WebSocket `/ws` exige Origin igual a `http://127.0.0.1:<porta>`.
- A CSP tem `frame-ancestors 'none'`: **iframe não funciona**. Carregue o visualizador como página de nível superior numa webview própria (por exemplo, uma segunda webview nativa na mesma janela).
- O servidor vive dentro do host `bgdeskw`, que pode estar desligado. Nesse caso a porta não responde. O painel precisa mostrar esse estado e oferecer um botão que roda `bgdesk workplace --print` e recarrega.
- Para ter algo ao vivo no painel durante o teste: `bgdesk.exe call launch "{\"command\":\"notepad.exe\"}"`. Isso cria a camada "Agent 1". Feche o processo depois.

## Ponto de partida sugerido

Tauri 2 (WebView2) + xterm.js + PTY em Rust (ConPTY, por exemplo `portable-pty`). Outra pilha só se você medir que ela é melhor na RAM ou na fidelidade do terminal, e registre isso em `DECISOES.md`.

O ambiente já tem Rust 1.100, Node 24, npm 11, git e WebView2 158. Não instale ferramentas globais novas sem necessidade. Dependências do projeto podem ser instaladas.

## Verificação antes de dizer que terminou

Teste de verdade, com o app rodando. Prefira o BgDesk para interagir com a interface, sem tomar o mouse e o teclado do usuário.

1. O terminal abre o estúdio: a TUI do pi aparece, aceita digitação e redimensiona.
2. O painel mostra "Agent workplace" com status Live e a camada do Notepad.
3. Com o BgDesk desligado (`bgdesk.exe down`), o painel mostra o estado desligado. O botão religa e recarrega.
4. O token não aparece em logs, arquivos do projeto ou interface. Faça um grep pelo valor real lido de `%LOCALAPPDATA%\BgDesk\web.token` sem imprimi-lo.
5. RAM medida, separando o app do estúdio.
6. O instalador é gerado.

Ao final, use a ferramenta `subagent` para duas revisões independentes: uma do tratamento do token e da segurança, outra de RAM e experiência de uso. Corrija o que elas confirmarem.

## Entrega

- O código neste repositório, com commits locais. Sem push e sem coautor nas mensagens.
- `DECISOES.md` com as escolhas.
- `RELATORIO.md` com o que foi testado e o resultado de cada item da verificação, a RAM medida, o caminho do instalador e o que ficou pendente.
