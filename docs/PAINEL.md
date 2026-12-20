# Painel da direita: só o que o agente desta sessão está usando

Análise da tarefa [TAREFA-PAINEL.md](historico/TAREFA-PAINEL.md), com as skills `ux-heuristics` (Nielsen, Krug) e `design-everyday-things` (Norman). As decisões técnicas estão em [DECISOES.md](../DECISOES.md), na seção "Painel da sessão".

**Situação:** as perguntas de produto foram respondidas (1b, 2a, 3a, seção 5) e o desenho foi implementado e testado. Os resultados e a RAM medida antes e depois estão no [RELATORIO.md](../RELATORIO.md). Este documento guarda a análise e as medições feitas antes da implementação.

## 1. Diagnóstico

O painel promete "o que o agente está testando visualmente". O que ele mostra é o painel de controle do BgDesk inteiro, com as camadas de todos os agentes da máquina. Essa diferença entre o que o painel promete e o que ele mostra é a causa dos três problemas.

| # | Problema | Heurística ou princípio violado | Gravidade (0–4) |
|---|---|---|---|
| 1 | Com Playwright, o painel continua "Live" no Agent workplace, sem nada relacionado ao teste | **Nielsen 1, visibilidade do estado do sistema:** o indicador "Live" diz que algo acontece, mas não é o que o agente faz. **Norman, golfo de avaliação:** olhando o painel, o Jean não descobre o que o agente está testando. **Nielsen 8, design minimalista:** conteúdo irrelevante ocupa metade da janela. | 3, grave: a função principal do painel falha em todo projeto web |
| 2 | Aparecem todas as camadas, inclusive paradas e de outras sessões | **Norman, mapeamento:** nada liga este terminal a uma das miniaturas. **Nielsen 6, reconhecer em vez de lembrar:** é preciso lembrar qual "pi" ou "Agent N" é a sua. **Krug, "não me faça pensar":** "Agent 2 · Layer 3" exige interpretação. **Nielsen 2, falar a língua do usuário:** interface em inglês e nomes internos. | 3, grave: com duas sessões abertas, as duas aparecem como "pi" |
| 3 | O navegador do Playwright não aparece | **Golfo de avaliação** e **Nielsen 1:** o teste visual mais comum (apps web) fica invisível. **Modelo conceitual:** o modelo do Jean ("o painel mostra a tela do agente") não bate com a imagem que o sistema passa ("o painel mostra o BgDesk"). | 3, grave |
| 4 | Memória gasta com uma webview sem nada útil | Não é heurística de uso, mas pesa no limite de 300 MB (ver "RAM medida") | 2 |

Pontuação do painel antigo pelo diagnóstico rápido: **ux-heuristics 5/10** (falham "o sistema mostra o que está acontecendo?", "dá para saber que página é esta?" e "algo me faz parar e pensar?"). **design-everyday-things 4/10** (falham descobribilidade e avaliação, ou seja, entender o que aconteceu; o mapeamento é fraco).

## 2. O que foi verificado (fatos medidos, não suposições)

### Como o BgDesk identifica as camadas

- O BgDesk instalado é a versão 1.0.0 (commit `e2773e7`); o repositório baixado se apresenta como 2.0.0. Comparei o instalado com o repositório: `app.js`, `app.css` e `index.html` embutidos na DLL são **idênticos** byte a byte, e todas as rotas e operações citadas na tarefa (`/api/state`, `/api/layer/`, `/frame/`, `/thumb/`, `workplace.*`) estão nas strings de `bgdeskw.dll`. O ilspycmd 8.2 não lê assemblies .NET 10, por isso a comparação foi feita assim.
- **Cada processo `bgdesk.exe mcp` cria uma camada com a chave `agent-` + 8 hexadecimais aleatórios** (`Mcp.cs`: `"agent-" + Guid.NewGuid().ToString("N")[..8]`). A camada nasce no primeiro uso de uma ferramenta e é liberada quando a conexão do processo com o agente do BgDesk cai, ou seja, quando a sessão do pi termina.
- **O nome mostrado vem do `clientInfo.name` do cliente MCP: "pi" para qualquer sessão do estúdio.** Com duas sessões abertas, as duas aparecem como "pi"; só a chave as diferencia. O nome pode até ficar vazio numa camada do pi: uma camada criada por `ask_user` não registra o nome e aparece como "Agent N". Isso foi visto ao vivo: a sessão do app do Jean está assim agora.
- **A CLI (`bgdesk call ...` sem `layer`) usa a camada fixa `main`.** Ela não tem dono, então **não some nunca**, nem depois de fechar o Notepad. É a "Agent 2" das capturas, e ela continua viva neste momento, vazia.
- `/api/state` traz `key`, `slot`, `label`, `state` (working, idle, needs, user), `doing`, `last`, `help` (o pedido do `ask_user`) e não traz PID nem sessão.
- **Ligar uma camada a um processo é possível de forma determinística:** a chave fica na memória do `bgdesk.exe mcp` que a criou. Com duas sessões reais abertas (a do app do Jean e a minha), uma leitura só de leitura da memória privada de cada `bgdesk.exe mcp` achou **exatamente uma chave por processo**, e cada uma bate com uma camada viva: `agent-bfb078ac` no processo da sessão do app do Jean e `agent-56a5afc1` no meu. Cada leitura levou de 39 a 53 ms, para 27 a 37 MB lidos.
- O visualizador original aceita **`#/layer/<chave>`**: abre direto na vista de uma camada, ao vivo e grande, com "Take control", "Hand back" e o texto do `ask_user`. O botão "voltar" e o Esc levam à grade com todas as camadas. A página também volta à grade sozinha quando a camada some.
- O `/ws` só aceita uma página da própria origem (`Origin`) e manda o quadro de uma camada **só quando ele muda**, até cerca de 18 por segundo no modo "focus".

### Como o Playwright pode aparecer

- O pi repassa todo o ambiente aos servidores MCP (`pi-mcp/transports/stdio.js`: `{ ...process.env, ...env }`), e o `estudio.cmd` não limpa o ambiente. Então uma variável definida pelo app no terminal chega ao Playwright MCP das sessões que **o app** abre, sem mudar o `mcp.json` nem `.pi-estudio`.
- O Playwright MCP 0.0.86 lê `PLAYWRIGHT_MCP_CONFIG`. A ordem de prioridade, lida no código, é: arquivo de config, depois variáveis, depois argumentos da linha de comando. Então `--headless --isolated` do `mcp.json` continuam valendo, e a config só **acrescenta** `launchOptions.args`.
- O Playwright recusa `--remote-debugging-pipe` e `--user-data-dir` em `args`, mas aceita `--remote-debugging-port=0`. Com ele, o Chrome grava a porta em `DevToolsActivePort`, na pasta de perfil temporária que aparece na linha de comando do processo.
- **Prova de conceito rodada** (`@playwright/mcp@0.0.86 --headless --isolated` com a config pela variável):
  - O navegador continuou headless, como filho do processo MCP.
  - A porta foi descoberta pelo `DevToolsActivePort`.
  - Um segundo cliente CDP recebeu `Page.screencastFrame` da página do agente enquanto o agente agia pelo MCP. O screencast mandou 1 quadro ao conectar, 1 por mudança e **0 com a página parada**, de 11 KB em média, a 1280 px.
  - O MCP continuou respondendo normalmente.
  - Nenhum processo sobrou depois do teste.

## 3. RAM medida

Os valores estão em MB. "WS priv." é o working set privado e "commit" são os bytes privados confirmados, as duas métricas do critério combinado. A medição foi feita com o BgDesk ligado e o app do Jean aberto.

| O que | WS priv. | Commit | Como foi medido |
|---|---|---|---|
| **Camada parada, vazia** (só a camada) | **≈ 0–1** | **≈ 0–1** | Agente do BgDesk com e sem uma camada minha sem programas: 81,2 → 81,5 (WS) e 123,3 → 122,1 (commit), média de 5 leituras. A diferença fica dentro do ruído. |
| **Camada parada com Notepad** (o caso das capturas) | **≈ 18,6** | **≈ 60,7** | O Notepad do Windows 11 na camada: processo real com 16,2/57,1 mais o lançador com 2,4/3,6. **O custo de uma camada parada é o que continua rodando nela.** |
| BgDesk ligado, com qualquer número de camadas | ≈ 461 | ≈ 2.833 | 44 processos (host 98/750, agente 81/123, explorer e shell da sessão filha). O app não liga o BgDesk sozinho (decisão de produto 2), então isso não é custo do painel. |
| **Painel ligado sem nada útil** (renderer do visualizador no app do Jean, painel visível) | **17,0** | **31,9** | O renderer foi identificado pela memória: o do painel tem "Agent workplace", o da `ui` tem `tauri.localhost` e xterm. Em 20 s usou **0% de CPU**, porque a janela não estava à vista e a página para de pedir quadros quando fica escondida. Com a página visível, ela pede uma miniatura por segundo de cada camada. Esse caso será medido numa instância de teste na implementação. |

**Achado fora do pedido:** o app do Jean, aberto há horas, está em **187,5 MB de WS privado e 374,3 MB de commit**. O commit passa do limite de 300 MB, que no relatório anterior media 254 MB logo após abrir. O maior item é o processo de GPU do WebView2, com 157,6 MB de commit, seguido do renderer do terminal, com 106,8. A implementação vai medir uso longo antes e depois. O desenho proposto tira a webview do painel do caminho normal.

## 4. Opções de desenho

### 4.1 O que o painel mostra (modelo conceitual)

Uma frase para o Jean: **"O painel mostra a tela que o agente desta sessão está usando agora."** Uma fonte por vez, com o nome da ferramenta em português:

| Estado | O que aparece | Custo |
|---|---|---|
| Navegador do Playwright aberto | A página do agente, ao vivo, e o título "Navegador · ao vivo" com o endereço | Um cliente CDP no Rust. Os quadros só chegam quando a tela muda. |
| Camada do BgDesk desta sessão | A camada, ao vivo, com "Área de trabalho · trabalhando: clique em 120,40" (do `doing`/`last`) | Um cliente do `/ws` no Rust, vendo só a nossa chave |
| As duas fontes ou mais de uma camada (subagentes) | A de atividade mais recente, com uma troca de fonte visível | |
| Nada visual | "Nada visual agora. Quando o agente abrir um navegador ou um app, a tela aparece aqui." | Nenhuma webview, nenhum fluxo |
| O agente pediu ajuda (`ask_user`) | O pedido em destaque e o botão para assumir | |

- **Nielsen 1 e golfo de avaliação:** como o screencast e o `/ws` não mandam nada quando a tela não muda, o painel mostra "sem mudanças há 40 s". Assim uma imagem parada não é tomada por travamento.
- **Nielsen 2 e Krug:** o painel diz "Navegador" e "Área de trabalho", em português, sem "Layer 3" nem "Agent 2".
- **Nielsen 8:** nada de outras sessões aparece.
- **Norman, mapeamento:** o painel fica ao lado do terminal da sessão e mostra só a sessão daquele terminal.
- **Nielsen 4, consistência:** a barra de cima ganha um indicador da fonte ("Navegador ao vivo" / "Área de trabalho: precisa de você"), no mesmo lugar onde hoje aparece "BgDesk: desligado".

### 4.2 Como mostrar só a camada desta sessão

| Opção | Prós | Contras |
|---|---|---|
| **A. Visualizador original em `#/layer/<chave>`** (webview atual) | Assumir, devolver e o pedido de ajuda funcionam sem código novo | A segunda webview fica sempre ligada, com a interface em inglês. O "voltar", o Esc e o sumiço da camada levam à grade com todas as camadas, o que exige uma trava nativa (`SourceChanged`). O Playwright ficaria noutro componente. |
| **B. Vista própria do app** (`/ws` no Rust, quadros para a `ui` por `Channel`, como a saída do terminal) | Um componente só para o BgDesk e o Playwright, em português, sem a segunda webview no caminho normal (cerca de 17–32 MB a menos, mais a GPU) | Assumir o controle exige reimplementar o envio de mouse e teclado, ou recorrer ao visualizador original |
| **C. Híbrido** (recomendado) | Vista própria para assistir. "Assumir o controle" e o pedido de ajuda abrem o visualizador original já em `#/layer/<nossa chave>`, criado só nessa hora e fechado ao devolver. | Duas aparências diferentes no momento do controle |

### 4.3 Como mostrar o navegador do Playwright ao vivo

| Opção | Prós | Contras |
|---|---|---|
| **A. Screencast por CDP** (recomendado): o app define `PLAYWRIGHT_MCP_CONFIG` só nas sessões que ele abre, com uma config em `%APPDATA%\br.estudio.desktop\` que só acrescenta `--remote-debugging-port=0` | Já provado. O navegador continua headless e isolado. O `mcp.json` e `.pi-estudio` não mudam. Os quadros só chegam quando a tela muda. | Enquanto o navegador do agente estiver aberto, há uma porta CDP sem senha em 127.0.0.1. Um programa local poderia comandar esse navegador isolado e sem logins. Sessões do estúdio abertas fora do app não aparecem no painel, o que é correto. |
| B. Playwright com janela dentro da camada do BgDesk | Um visualizador só | Exige `--cdp-endpoint` e um Chrome lançado na camada por outro processo. Depende do BgDesk ligado (36 s para subir) e de mais RAM na sessão filha. A camada pertence ao MCP do BgDesk, não ao app. |
| C. Mostrar só a última captura que o agente tirou | Não mexe em nada | Não é ao vivo |
| D. Mudar o `mcp.json` | | Afeta todas as sessões, inclusive as de fora do app. Não é necessário, porque a opção A faz o mesmo só no app. |

## 5. Perguntas de produto (respondidas: 1b, 2a, 3a)

As respostas do Jean estão nas decisões de produto 6 a 8 do DECISOES.md. As perguntas, como foram feitas:

1. **Abrir e recolher o painel sozinho?**
   - (a) Nunca: só o indicador na barra.
   - (b) Abre sozinho quando começa um teste visual ou quando o agente pede ajuda, e nunca fecha sozinho. Se você fechar, ele só reabre sozinho por pedido de ajuda até a próxima sessão.
   - (c) Abre e recolhe sozinho, depois de 2 min sem teste visual.
   - **Recomendação: (b).**
2. **Controle da camada no painel:**
   - (a) Híbrido: vista própria para assistir; assumir e o pedido de ajuda abrem o visualizador original já na camada desta sessão.
   - (b) Sempre o visualizador original na camada, e vista própria só para o Playwright.
   - (c) Reimplementar o controle na vista própria.
   - **Recomendação: (a).**
3. **Playwright ao vivo:** o app pode definir `PLAYWRIGHT_MCP_CONFIG` nas sessões que ele abre, com a porta CDP local descrita acima?
   - (a) Sim.
   - (b) Não; o painel mostra só a última captura.
   - (c) Mudar o `mcp.json`.
   - **Recomendação: (a).**

## 6. Depois da implementação (diagnóstico rápido de novo)

- **ux-heuristics, 9/10:**
  - Nielsen 1: o estado está na barra e no painel ("Navegador ao vivo", "Área de trabalho: precisa de você", "Sem mudanças há 40 s").
  - Nielsen 2: tudo em português, e as ações do BgDesk são traduzidas.
  - Nielsen 3: o painel nunca fecha sozinho, e "Voltar ao painel" ou "Devolver ao agente" sempre está à mão.
  - Nielsen 8: só a sessão atual aparece.
  - O ponto que falta para 10: o controle acontece numa página em inglês que pede um segundo clique ("Take over"). A barra explica o passo, mas é uma troca de contexto.
- **design-everyday-things, 9/10:**
  - Mapeamento: o painel ao lado do terminal mostra a sessão daquele terminal.
  - Signifier honesto: "Só para assistir" e a dica na imagem, que não finge ser clicável.
  - Golfo de avaliação: o "Sem mudanças há…" separa uma tela parada de um painel travado.
  - Restrição: a trava na camada impede ver a grade com as outras sessões.
  - O mesmo ponto do controle em inglês tira 1.

