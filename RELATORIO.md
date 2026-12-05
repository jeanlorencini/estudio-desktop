# Relatório: Estúdio Desktop

App Tauri 2 para Windows 11. À esquerda, um terminal real (xterm.js com ConPTY) executa `estudio.cmd` sem alteração. À direita, um painel recolhível mostra o visualizador original do BgDesk numa segunda webview nativa. As escolhas técnicas e as decisões de produto estão em [DECISOES.md](DECISOES.md).

**Instalador:** `src-tauri\target\release\bundle\nsis\Estudio Desktop_0.1.0_x64-setup.exe` (1,8 MB, NSIS, instalação por usuário, pt-BR). Para gerar de novo: `npm install` e `npm run build`.

## Como foi testado

- O app rodou de verdade (build de release e o instalado), numa camada do BgDesk, com clique e teclado reais e capturas de tela. Nada tomou o mouse nem o teclado do usuário.
- O teste do BgDesk desligado rodou numa área de trabalho Win32 separada e oculta (`scripts/desktop-oculto.ps1`). O `bgdesk down` encerra tudo que roda nas camadas do BgDesk, inclusive o próprio app. Nesse teste, a interface foi lida e clicada pela porta de depuração do WebView2 (CDP); o clique no botão foi um evento real de mouse do CDP.
- A memória foi medida com `scripts/medir-ram.ps1`.

## Itens da verificação

| # | Item | Resultado | Evidência |
|---|---|---|---|
| 1 | O terminal abre o estúdio: a TUI do pi aparece, aceita digitação e redimensiona | **Passou** | A TUI do pi 1.8.0 aparece na pasta escolhida, com rodapé `(cliproxy) claude-opus-5-5 • high` ([captura](docs/evidencias/estudio-no-terminal.png)). A digitação com acento ("teste de digitação ção 123", "app instalado ação") aparece no editor do pi. Esconder o painel ou arrastar o divisor redimensiona o terminal, e o pi redesenha na largura nova. A troca de pasta abriu a sessão nova e não deixou nenhum processo órfão da antiga (14 antes, 14 depois, todos com PID novo). |
| 2 | O painel mostra "Agent workplace" com status Live e a camada do Notepad | **Passou** | Depois de `bgdesk call launch {"command":"notepad.exe"}`, o painel mostrou "Agent workplace · Live" com a camada "Agent 2". No primeiro teste a miniatura mostrava o Notepad. No app instalado a camada "Agent 2" apareceu, mas a miniatura ainda mostrava só o papel de parede quando o Notepad foi fechado. O Notepad foi encerrado depois. |
| 3 | Com o BgDesk desligado, o painel mostra o estado desligado; o botão religa e recarrega | **Passou** | Depois de `bgdesk down`, em até 6 s a barra mostra "BgDesk: desligado" e o painel mostra "O BgDesk está desligado" com **Ligar o BgDesk** ([captura](docs/evidencias/bgdesk-desligado.png)). A webview do painel foi fechada (nenhum alvo CDP). Clicar no botão passa a "Ligando o BgDesk" com animação ([captura](docs/evidencias/bgdesk-ligando.png)) e volta a "ao vivo" em cerca de 41 s. A página fica em `/`, sem query, visível. Também passou a reconexão automática: com `bgdesk up` rodado por fora, o painel voltou sozinho em cerca de 15 s. |
| 4 | O token não aparece em logs, arquivos do projeto ou interface | **Passou** | Grep pelo valor real de `%LOCALAPPDATA%\BgDesk\web.token`, passado por substituição de processo, sem imprimir e sem gravar em arquivo. Zero ocorrências em: repositório (fora `target`/`node_modules`), histórico do git, `estudio-desktop.exe` de release, instalador, imagens de evidência, `%APPDATA%\br.estudio.desktop`, `%LOCALAPPDATA%\br.estudio.desktop` (perfil do WebView2, conferido com o app fechado e sem erro de leitura) e pastas de teste. Controle positivo: o mesmo grep encontra o token em `%LOCALAPPDATA%\BgDesk`. Na interface: zero ocorrências no DOM, `localStorage`, `sessionStorage`, título e cookies da `ui`, e nas URLs e títulos das duas webviews; depois do redirecionamento, o painel fica em `/` sem query. |
| 5 | RAM medida, separando o app do estúdio | **Passou** pelo critério combinado (WS privado ou commit) | Tabela abaixo. |
| 6 | O instalador é gerado | **Passou**, testado de ponta a ponta | Ver "Instalador" abaixo. |

### Outros comportamentos testados

| Comportamento | Resultado |
|---|---|
| Ctrl+Shift+B com o foco no terminal | O painel some e volta, e o teclado continua no terminal. |
| Ctrl+Shift+B com o foco dentro do visualizador (depois de clicar nele) | O painel some e o teclado volta ao terminal; a digitação seguinte cai no pi. |
| Largura do painel | O arrasto ajusta a largura, que fica gravada (`panelWidth` 736) e volta igual ao reabrir. A visibilidade também é lembrada. |
| Última pasta | Ao reabrir, o app abre direto em `estudio-teste`. Sem pasta gravada, aparece a tela "Escolha a pasta do projeto". |
| Seletor de pasta | Funciona com o seletor desta máquina (rustyfiles, que leva cerca de 10 s para abrir). O botão mostra "Abrindo o seletor…" e não abre um segundo seletor. |
| Troca de pasta | Pede confirmação ("Encerrar e trocar"), abre a sessão nova e não deixa órfãos. |
| Fechar a janela com o estúdio rodando | Pede confirmação. Cancelar devolve o teclado ao terminal. "Encerrar e fechar" encerra o app e toda a árvore do estúdio, sem sobrar processo. |
| ConPTY atual | O app instalado usa `...\Estudio Desktop\x64\OpenConsole.exe`, conferido pelo caminho do processo. |

## RAM

Build de release com o painel ao vivo e uma sessão do estúdio. Valores em MB. A medição é de `scripts/medir-ram.ps1`.

| Medição | WS somado | WS privado | Commit | Processos |
|---|---|---|---|---|
| **App instalado** (exe, WebView2 e OpenConsole) | 482,6 | **118,9** | **254,6** | 9 |
| App, build de release, depois de trocar de pasta | 458,7 | 116,7 | 253,6 | 9 |
| App, build de release, área de trabalho oculta | 500,7 | 116,7 | 270,3 | 9 |
| Estúdio executado pelo app (cmd, pi e MCPs), para referência | 641,3 | 302,2 | 430,0 | 13 |

**Critério combinado: WS privado ou commit até 300 MB.** O app fica em 117–119 MB de WS privado e em 254–270 MB de commit, dentro do limite nas duas métricas.

**Na mesma métrica que o PI-Desktop** (painel aberto e uma sessão):

| | WS somado | WS privado |
|---|---|---|
| PI-Desktop | 1.606 | 797 |
| Estúdio Desktop, app sozinho | 483 | 119 |
| Estúdio Desktop, app mais o estúdio inteiro | 1.124 | 421 |

O WS somado passa de 300 MB porque as DLLs do WebView2 são contadas uma vez em cada um dos 7 processos dele. Só o WebView2 com uma página já passa de 290 MB nessa métrica.

As duas webviews já dividem o mesmo navegador WebView2: há um processo de navegador, uma GPU, um processo de rede e um de armazenamento. Só os renderers são dois. Não existe redução barata pendente. As flags testadas (`--disable-gpu`, `NetworkServiceInProcess`, `--renderer-process-limit=1`, `--in-process-gpu`) não reduziram a memória ou quebraram o WebView2, como está em [DECISOES.md](DECISOES.md). Com o BgDesk desligado, a webview do painel é fechada. Com o painel escondido, ela entra em modo de memória baixa.

## Instalador (de ponta a ponta)

1. `Estudio Desktop_0.1.0_x64-setup.exe /S` instalou sem erro (código 0) em `%LOCALAPPDATA%\Estudio Desktop\`. O instalador colocou lá `estudio-desktop.exe`, `conpty.dll`, `x64\OpenConsole.exe`, a licença do ConPTY e `uninstall.exe`, além do atalho "Estudio Desktop" no Menu Iniciar e da entrada de desinstalação no registro.
2. O app foi aberto pelo atalho do Menu Iniciar numa camada do BgDesk. O processo rodava de `...\Estudio Desktop\estudio-desktop.exe`.
3. O estúdio abriu no terminal (TUI do pi na última pasta), e a digitação "app instalado ação" funcionou.
4. O painel mostrou "Agent workplace · Live", com a camada "Agent 2" criada pelo Notepad.
5. A memória foi medida na tabela acima (linha "App instalado").
6. O app foi fechado pela janela, com a confirmação, sem sobrar processo.
7. `uninstall.exe /S` desinstalou sem erro (código 0). A pasta, o atalho e a entrada no registro foram removidos.

## Revisões independentes

Dois subagentes revisores fizeram, cada um, uma revisão: uma de segurança e token, outra de RAM e experiência de uso. A de segurança não achou nenhum vazamento do token. Foi corrigido o que elas confirmaram:

- **Segurança:**
  - ACL do app com a lista de comandos e `tauri` fixado em 2.13.
  - Filtro de navegação na `ui`.
  - No painel: ferramentas de desenvolvedor, downloads e atalhos do navegador desligados, e o painel fecha se a página sair do visualizador.
  - `open_url` recusa links locais e mostra o destino antes do Ctrl+clique.
  - `cmd.exe` por caminho absoluto, `USERPROFILE` e `LOCALAPPDATA` só absolutos, CSP mais restrita.
- **RAM e uso:**
  - A corrida da geração da sessão ao trocar de pasta.
  - A visibilidade do painel, que podia se perder ao reabrir.
  - O laço de reconexão depois de um erro.
  - Duas falhas seguidas antes de dar o BgDesk como desligado; navegar só com a porta respondendo.
  - Debounce do redimensionamento da PTY.
  - Ctrl+Shift+B com o foco no visualizador, por gancho nativo, sem injetar script.
  - Confirmação ao fechar.
  - Webview do painel fechada quando o BgDesk desliga, e memória baixa quando escondido.
  - Comandos da PTY assíncronos.
  - Foco nunca roubado de outro programa.
  - Janela do tamanho do monitor.
  - Nome da pasta na barra; "Tentar de novo" quando o estúdio falta; código de saída em hexadecimal.
  - Contraste do `kbd` e `prefers-reduced-motion`.
  - `lostpointercapture` no divisor.
  - Saída da PTY agrupada.

O que ficou de fora, e o motivo, está no fim de [DECISOES.md](DECISOES.md).

## Pendências e limitações

- **Shift+Enter e outros atalhos que dependem de tecla física** não foram testados: a entrada do BgDesk é sintética, e o pi lê o estado físico do Shift. No uso real eles dependem do teclado de verdade, como no Windows Terminal.
- **Colar pelo botão direito** usa `navigator.clipboard.readText()`. Não foi testado se o WebView2 pede permissão na primeira vez. Ctrl+V, o caminho principal, usa o evento nativo de colar e não precisa de permissão.
- **Mudança de DPI entre monitores**: o painel é reposicionado quando a escala muda, mas isso não foi testado com dois monitores.
- **Memória em uso longo** (horas, histórico de 9001 linhas cheio) não foi medida. A folga do commit é de cerca de 30–45 MB.
- O desinstalador mantém as preferências em `%APPDATA%\br.estudio.desktop\config.json` (última pasta e painel), comportamento padrão do NSIS do Tauri. O perfil do WebView2 em `%LOCALAPPDATA%\br.estudio.desktop` também fica.
- Nesta máquina, a captura de tela do BgDesk às vezes mostra a imagem com alguns segundos de atraso. Os resultados acima foram confirmados com capturas repetidas ou pelo estado da interface via CDP.
