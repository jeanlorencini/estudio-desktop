# XERJ no Estúdio Desktop — prova pareada de 9 de dezembro de 2026

**Recomendação: evidência insuficiente para adoção.** O XERJ recuperou fontes úteis e as duas entregas ficaram prontas mais rápido. Mas, com o MCP oficial exposto como os demais do Estúdio, o modelo recebeu **25.701 tokens a mais na primeira requisição**, antes de ler código. Nas quatro sessões, o ganho de saída não pagou essa entrada: **+27,5% de tokens totais e +5,7% de custo equivalente**, com empate nos testes ocultos e diferenças de qualidade fora deles. Manter o Estúdio como está; não instalar nem oferecer o complemento por padrão com base nesta prova.

## O que foi comparado

- **F · Implementação por referência.** Adicionar a uma pequena CLI a edição não destrutiva de `files.associations` em configurações JSONC. Ambos receberam a biblioteca `jsonc-parser` 3.3.1, [seu código e testes](https://github.com/microsoft/node-jsonc-parser/tree/3c9b4203d663061d87d4d34dd0004690aef94db5) e o [serviço de edição do VS Code 1.106.0](https://github.com/microsoft/vscode/blob/ac4cbdf48759c7d8c3eb91ffe6bb04316e263c57/src/vs/workbench/services/configuration/common/jsonEditingService.ts). B também pôde buscar nessas mesmas referências com `xerj_code_search`.
- **D · Diagnóstico em projeto existente.** Corrigir `dotenv run --no-override`: o filho recebia a variável do ambiente, mas uma interpolação dela usava o valor do arquivo. Checkout real de [python-dotenv, anterior ao reparo](https://github.com/theskumar/python-dotenv/tree/a00cb2eed0704cd6d2071b2004c37e95ccc86ee5), com fontes, CLI, documentação e testes, sem histórico posterior. B teve `autoindex` sobre o mesmo checkout.
- **Controles.** Ordem **F-A, F-B, D-B, D-A**; quatro IDs de sessão, sem sobreposição ou subagentes. Mesma árvore Git, caminho, dependências e prompt por par. Pi 1.8.0 em modo print, `cliproxy/claude-opus-5-5` / `medium`, teto igual de 540 s, 40 respostas, 18 mil tokens de saída e 1,2 milhão de entrada acumulada; nenhuma célula atingiu limite. A instrução idêntica pedia uma consulta útil *se* XERJ estivesse disponível. Nenhuma solução veio da internet durante as tarefas.
- **Base efetiva.** Perfil instalado, instruções pessoais, seleção de skills, extensões de trabalho, Session HUD, ponte do Desktop e CodeGraph 1.6.2 com índice novo em todos os checkouts. O recibo da primeira requisição ao provedor mostrou as **mesmas 50 ferramentas** (11 do Pi/Estúdio, 25 Playwright, 13 BgDesk, 1 CodeGraph) e as mesmas skills por par. B acrescentou as 25 ferramentas do MCP [XERJ rc.105](https://github.com/xerj-org/xerj/releases/tag/v1.0.0-rc.105), em exposição direta. O comando interativo `/fast` não foi carregado no runner print; na versão instalada ele não oferece ferramenta ao modelo nem se aplica à API Anthropic usada aqui. Nenhuma ferramenta de código, busca ou QA foi retirada de A.
- **Isolamento e aferição.** Adaptador temporário do fluxo de [provas](../LEIAME.md), sem usar a antiga base sem BgDesk. Perfil, checkout e diretório de sessão recriados a cada célula; resultados anteriores guardados em memória, testes ocultos retirados do disco durante o lote, índices XERJ separados. Depois da primeira célula, o daemon do CodeGraph manteve o banco aberto. Recuperamos o JSONL e o patch intactos, encerramos o processo identificado como pertencente à prova e continuamos **sem repetir a sessão**. Duração de F-A recuperada do relógio do runner com resolução de 1 s.
- **Pré-registro.** Prompts, snapshots, oito grupos de caixa-preta por tarefa e critérios congelados às 14:10:04 UTC, antes da primeira sessão. As bases pontuaram F **3/8** (a CLI já recusava o comando desconhecido) e D **5/8**. O reparo histórico de D passou em **8/8** como controle positivo, e não foi disponibilizado aos agentes. A pontuação não foi revista depois de observar os resultados.

## Resultado medido

`Entrada fresca` exclui cache. `Total` soma entrada fresca, leitura de cache, gravação de cache e saída, sem dupla contagem. Tempos são do Pi até o encerramento, com o índice já disponível; não incluem a avaliação dos patches.

| Tarefa / braço | Ocultos | Entrada fresca | Cache lido | Cache gravado | Saída | Total | US$ equivalente | Tempo | Turnos / chamadas de ferramenta |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| F · A | 8/8 | 30 | 474.489 | 43.897 | 12.732 | 531.148 | 0,700834 | 140 s | 15 / 15 |
| F · B | 8/8 | 24 | 598.424 | 60.932 | 7.598 | 666.978 | 0,759197 | 92,0 s | 12 / 13 |
| D · B | 8/8 | 16 | 453.413 | 24.329 | 3.383 | 481.141 | 0,353039 | 63,4 s | 8 / 10 |
| D · A | 8/8 | 22 | 339.850 | 25.526 | 3.961 | 369.359 | 0,351486 | 80,1 s | 11 / 14 |
| **Total A** | **16/16 (100%)** | **52** | **814.339** | **69.423** | **16.693** | **900.507** | **1,052320** | **220,1 s** | **26 / 29** |
| **Total B** | **16/16 (100%)** | **40** | **1.051.837** | **85.261** | **10.981** | **1.148.119** | **1,112236** | **155,4 s** | **20 / 23** |

Uso do JSONL conferido com o [analisador do Estúdio](../analisar.py). [Tarifa padrão do Opus 5.5](https://platform.claude.com/docs/en/about-claude/pricing), em US$/milhão: entrada 4, leitura de cache 0,20, gravação 5 (5 min) ou 8 (1 h), saída 20. **Toda** a gravação foi identificada como 1 h. O proxy registra custo zero por configuração: isso não é a tarifa nem a fatura. As quatro sessões equivalem a **US$ 2,164556** de modelo; criação do benchmark, CPU local e armazenamento não estão nessa tarifa.

**Por que saída e custo dizem coisas diferentes.** B gerou **34,2% menos saída** e levou **29,4% menos tempo**. Entretanto, a entrada da primeira resposta em F foi de 20.783 para 46.484 tokens; em D, de 20.747 para 46.448. A diferença fixa já estava presente **antes da resposta de busca**. No agregado, B economizou US$ 0,11424 de saída, mas acrescentou aproximadamente US$ 0,12670 de gravação e US$ 0,04750 de leitura de cache. Ambas as primeiras sessões F começaram sem leitura de cache; em D os dois braços reaproveitaram prefixos do provedor. Cache de prefixo não é acesso ao histórico do outro agente.

## Recuperação e retrabalho observados

- **F:** B fez **uma** consulta de Reference Coding, antes da edição. Entre quatro passagens vieram o teste `edit.test.ts` usando `modify(content, ['x'], ...)` e a interface `FormattingOptions` com `tabSize`, `insertSpaces` e `eol`. O patch usa esse mecanismo. A busca não trouxe o serviço do VS Code: **ambos** o leram diretamente. Nenhum chamou CodeGraph em F, embora estivesse disponível. A fez duas sondagens inúteis para descobrir se XERJ existia; isso favorece B na comparação de tempo e não deve ser confundido com velocidade intrínseca do buscador.
- **F, correções:** depois da primeira implementação, A reeditou produção duas vezes, uma após observar num smoke que um comentário mudara de propriedade. B reeditou produção uma vez antes do teste e ajustou a expectativa de um **teste novo** após uma falha: passou a aceitar o comentário na nova propriedade. Na suíte entregue, A **9/9**, B **6/6**. Sobre produção original, os testes acrescentados falharam como esperado (8 em A, 5 em B).
- **D:** A fez **duas consultas CodeGraph**; B fez **uma CodeGraph e uma XERJ**. A busca lexical de B trouxe juntos `README.md:216` (ordem de expansão), `cli.py` (o `run` filtrava depois de chamar `dotenv_values`) e `main.py` (`load_dotenv` passa `override`). Entre os seis resultados também havia sumário e changelog. A chegou ao mesmo mecanismo via CodeGraph e leitura do README. **Uma edição de produção por braço**, sem nova tentativa de conserto. Ambos demonstraram o teste vermelho antes do fix; em A houve uma falha de shell **após** o smoke ao voltar para uma pasta temporária já excluída, não uma falha da CLI.
- **Regressão independente:** em D, cada patch passou nos 136 testes originais selecionados; com os seus testes, **139 passaram e 46 foram pulados** por braço. O teste novo falhou sobre a versão antiga em ambos. Nas quatro entregas não houve alteração de referência nem remoção de teste preexistente.

**Limite do empate em qualidade.** Em diagnósticos posteriores, fora dos 16 pontos: (1) na mesma entrada JSONC, A manteve o comentário ao lado da propriedade original e B o deslocou; B recusou um arquivo vazio, enquanto A o preencheu. (2) Num Windows CP1252 com `PYTHONUTF8=0`, o `.env` UTF-8 com `ação-café` chegou correto ao filho no original e em A, mas corrompido em B. B passou `override` a `DotEnv` sem preservar `encoding="utf-8"`. São diferenças reais destas entregas, não prova de que o buscador cause esses bugs.

## Indexar não é o mesmo que consultar

Nó local em loopback, indexação lexical sem LLM, sem embeddings pagos, sem modelo neural, sem autostart nem feedback. RSS de indexação = pico amostrado da soma nó + cliente e filhos; CPU aproximada desses processos; RSS de uso = nó + ponte MCP durante a sessão, sem Pi nem CodeGraph. Disco lógico de índice e auxiliares persistentes, além do checkout comum.

| Corpus | Registros de conteúdo | Indexação | CPU de indexação | Pico RAM ao indexar | RAM do nó logo após indexar | Pico RAM em uso | Índice + auxiliares |
|---|---:|---:|---:|---:|---:|---:|---:|
| F · referências | 159 | 11,94 s | 12,83 CPU-s | 172,5 MiB | 52,4 MiB | 59,8 MiB | 2,16 + 0,79 MiB |
| D · checkout | 254 | 21,52 s | 24,25 CPU-s | 174,0 MiB | 45,4 MiB | 61,5 MiB | 2,28 + 0,03 MiB |

Binário compartilhável: **137,6 MiB** (download compactado: 34,5 MiB). Custo inicial incremental: **33,45 s de indexação, ~37,08 CPU-s e zero tokens de API**. Não foi medido preço de energia ou de disco. Na máquina da prova, subir e conferir a identidade dos nós vazios levou mais 4,77 s e 5,30 s. Somando essas parcelas à utilização, o primeiro uso das duas tarefas seria **~199 s em B contra 220 s em A**, não 155 s; em D isoladamente seria **~90 s contra 80 s**. É uma soma indicativa, não um novo ensaio. Os índices ficaram prontos com 22 arquivos de F e 34 de D efetivamente processados; em D houve deduplicação e um arquivo vazio pulado.

## Decisão e evidência

O limiar pré-fixado era economia de ≥25% em **tokens totais ou custo equivalente**, sem perda de qualidade nem aumento relevante de tempo, ou ganho funcional verificável que compensasse o adicional. A redução de saída isoladamente não satisfaz esse critério. Não fizemos rodada adicional: um novo par não eliminaria o custo fixo observado nas duas tarefas nem estabeleceria a frequência dos defeitos de qualidade. Exposição sob demanda ou um corpus grande, estável e compartilhado seriam outras hipóteses; não foram testados, assim como atualização incremental e Query-1. **Não extrapolar quatro sessões para todos os projetos nem os números do fornecedor contra grep para o Estúdio com CodeGraph.**

[Medidas por sessão e resposta, recibos de busca, hashes e diagnósticos](medidas.json) · [Casos reproduzíveis: pré-registro, prompts, fixture mínimo, testes ocultos, quatro patches e instruções](casos.zip). Sem transcrições ou credenciais. Nenhuma integração em app, perfil ou setup.
