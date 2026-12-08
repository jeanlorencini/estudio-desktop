# Prova A/B: ICM Architect no Estúdio

**Decisão: manter o Estúdio atual.** Nesta amostra o System Map facilitou a leitura inicial, mas não melhorou a alteração entre módulos. A evidência é **inconclusiva para adoção**: o ganho recorrente foi medido uma vez por tarefa e não pagou a criação e a manutenção do mapa. Nenhuma skill, configuração ou implementação da prova entrou no produto.

## Como foi feita

- Objeto: o subsistema real de [Complementos por projeto](COMPLEMENTOS.md) no Estúdio 0.7.0 em desenvolvimento, numa cópia congelada de 248 arquivos (base Git `4f39ae3` e alterações locais). A e B começaram com os mesmos bytes das fontes e as mesmas dependências.
- A: perfil atual. B: o mesmo perfil, mais [ICM Architect `8bc2f56`](https://github.com/RinDig/icm-architect/tree/8bc2f5610d3843b3ffa31a142effe6b6337fef3c), um mapa em `docs/map/` na cópia e uma linha de roteamento no `AGENTS.md` da cópia. Preservou-se o MIT e o texto original da skill; um apêndice temporário manteve o código, o design e o QA como fontes, dispensou aprovações extras para o trabalho local autorizado e usou CodeGraph em vez de instalar outro indexador.
- Quatro sessões Pi 1.8.0, sem histórico compartilhado, `cliproxy/claude-opus-5-5` com esforço `medium`, CodeGraph 1.6.2 configurado e indexado nos dois lados. Mesma tarefa por par, ordem C1 A→B e I1 B→A. Uma sessão separada criou o mapa sem receber as tarefas; outra mediu sua manutenção após o patch de B.
- Usou-se uma cópia de [rodar.sh](../scripts/prova/rodar.sh) com o snapshot real, o overlay B e sem sentinelas web; [analisar.py](../scripts/prova/analisar.py) leu o uso. Antes de rodar, foram congelados tarefas, escores e testes ocultos (manifesto `189ebdb4750d03dd4053e3b724e102516bdeeb13e60b7936af961350d1f798ef`). O mapa foi verificado e congelado antes das quatro células. Não se repetiu nenhuma célula.

## Resultados medidos

| Tarefa / versão | Critérios atendidos | Entrada / pico | Saída | Tempo | US$ equivalente¹ | Ferramentas / falhas |
|---|---:|---:|---:|---:|---:|---:|
| C1 · Arquitetura · A | 4/8 | 904.083 / 97.743 | 11.345 | 123 s | 1,0814 | 23 / 0 |
| C1 · Arquitetura · B | 5/8 | 536.226 / 71.905 | 9.745 | 104 s | 0,7693 | 17 / 0 |
| I1 · Implementação · A | 6/6 | 395.148 / 46.179 | 6.192 | 95 s | 0,4680 | 14 / 0 |
| I1 · Implementação · B | 6/6 | 399.650 / 45.192 | 6.103 | 81 s | 0,4658 | 16 / 0 |
| **A · tarefas** | — | **1.299.231 / 97.743** | **17.537** | **218 s** | **1,5494** | **37 / 0** |
| **B · só tarefas**² | — | **935.876 / 71.905** | **15.848** | **185 s** | **1,2351** | **33 / 0** |

¹ Entrada soma tokens novos, escrita e leitura do cache em todas as chamadas; o pico é por chamada. Tempo é o do Pi, sem cópia, indexação ou checagens do avaliador. O proxy registrou US$ 0 no Pi, mas não forneceu fatura. O equivalente usa as [tarifas padrão publicadas pela Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) por milhão: US$ 4 de entrada, 8 de escrita em cache de 1 h (TTL no log), 0,20 de leitura e 20 de saída. Com a hipótese de 5 min do pré-registro, A seria US$ 1,1884 e B US$ 0,9540 nas tarefas; a conclusão não muda.

² B teve acesso ao mapa. A linha só exclui os custos das sessões de criação e manutenção.

**C1 — entender a seleção, a carga no Pi e o estado “Pendente”.** Ambos acertaram que gravar a escolha não equivale a confirmar que o Pi a leu, e que confirmação não comprova conexão do MCP. Na rubrica binária, ambos deixaram lacunas no transporte JSON por stdin, na separação das origens globais e na aplicação do trust aos recursos locais. A chamou incorretamente o MAC de HMAC; B explicou melhor a confirmação, mas atribuiu a uma condição de revogação o bloqueio de opt-in ainda não carregado e deslocou algumas referências. Nenhuma cópia foi editada. B partiu de índices/cartões, conferiu as fontes e usou **41% menos entrada acumulada** e **26% menos no pico**. O commit de referência do mapa era sintético e não estava no histórico de B; suas fontes tinham os mesmos bytes, mas o agente precisou reconferi-las. A correção usou rótulos aleatórios; a menção ao mapa na resposta impede considerar a avaliação totalmente cega.

**I1 — implementar `unroot` atravessando CLI, política, SQLite e reconsulta do inventário.** Ambos passaram os seis grupos ocultos na CLI real (origens compartilhadas e sobrepostas, idempotência, pasta sumida, escolhas/revisões, chave normalizada e entradas inválidas). Em cada cópia: **57 testes passaram, 5 opt-ins ficaram pulados, nenhuma regressão**, quatro arquivos editados uma vez cada. A manteve a consulta SQL no módulo de armazenamento; B fez a consulta de existência na política, criando um ponto adicional de acoplamento com o esquema. B abriu a entrada do mapa, mas não fez a navegação por cartões que houve em C1. Em I1, entrada **+1,1%** para B e custo equivalente praticamente igual. A rodou a bateria completa durante a tarefa; B rodou a suíte focalizada. Os 14 s de diferença incluem isso e não isolam o tempo de implementação.

## Custo do mapa e continuidade

| Trabalho separado de B | Entrada / saída | Tempo | US$ equivalente | Resultado |
|---|---:|---:|---:|---|
| Criação | 7.464.747 / 59.766 | 628 s | 4,5073 | 22 arquivos, 66.003 bytes; 147 links/entradas verificados |
| Manutenção após I1 | 271.814 / 6.361 | 66 s | 0,4510 | 6 cartões e 1 índice alterados; 149 links/entradas verificados |
| **B · tarefas + as duas etapas** | **8.672.437 / 81.975** | **879 s** | **6,1934** | Sem edição do código durante a manutenção |

B economizou 28% de entrada, 33 s e US$ 0,3143 equivalente nas tarefas. Se o mesmo ganho se repetisse, **só a criação** se pagaria em cerca de 20 pares pelo tempo, ou 15 pelo custo equivalente. Não é previsão: foram dois pares distintos, e uma única atualização já consumiu mais tempo e custo do que a economia das duas tarefas. Na criação, a própria sessão relatou cerca de 25 ajustes em citações. Na manutenção, uma mudança pequena deslocou citações fora do caminho funcional alterado. A checagem de links passou mesmo com a revisão antiga nos cartões e uma generalização remanescente sobre depender do Tauri para uma nova ação de CLI. `links.py` testa destinos, não veracidade. As duas sessões B reutilizaram o mesmo mapa frio: isso mede transferência de conhecimento estável, não retomada de trabalho inconcluso.

## O que complementa o CodeGraph

O **CodeGraph** é melhor para localizar símbolos, código atual, chamadores e testes. Na investigação, seguiu `policy.root` → `catalog` → `entries` → `inventory.scan`. O **System Map** guarda o que uma consulta estrutural não é obrigada a representar: “Biblioteca” legada versus pasta de instalações GitHub, alcance global versus por pasta, por que seleção e confirmação são estados diferentes, e a costura Tauri → processo Node → JSON e Pi → OSC → painel. Os cartões `Hits`/`Does not hit` podem evitar mexer no módulo errado, mas precisam ser conferidos no código.

O CodeGraph foi usado na criação do mapa e ficou disponível nas quatro células, mas **nenhuma das quatro o chamou**. A prova estabelece o efeito observado de oferecer o mapa no fluxo atual, não o ganho incremental sobre um agente que já consulta sistematicamente o CodeGraph. Leitura em projeto legado sem documentação, equipes com muitas sessões e efeitos de longo prazo também não foram medidos.

O ICM completo tem aplicações próprias: *Pipeline* para produção sequencial repetida, *Record library* para registros recorrentes, *Knowledge bundle* para fontes e citações e *Context map* para organizações. Nenhuma foi testada aqui, e sua reorganização e seus pontos de parada não justificam alterar o fluxo geral do Estúdio. Se houver novo teste, o candidato é **só um mapa enxuto sob demanda**, ao lado da documentação de um subsistema transversal e durável, com símbolos e revisão reais como âncoras. Não é recomendação para instalar agora.

**Verificação e ativação:** testes de CLI/SQLite e regressão local; não se abriu o Desktop nem se exercitou um conector externo. Não há nada para instalar, reiniciar ou recarregar. O [protocolo](../scripts/prova/lotes/icm-system-map/protocolo.md), as [métricas](../scripts/prova/lotes/icm-system-map/ab-uso.json) e as [checagens e diffs](../scripts/prova/lotes/icm-system-map/avaliacao/) ficaram na pasta local ignorada pelo Git.
