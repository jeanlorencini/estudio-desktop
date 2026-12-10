# XERJ só pela CLI: última prova pareada no Estúdio

**Decisão em 09/12/2026: evidência insuficiente para adotar o complemento.** A CLI resolveu o problema de exposição: a skill custou **83 tokens extras na primeira entrada**, sem acrescentar ferramentas ao modelo. O XERJ foi usado e recuperou referências pertinentes. Mas A e B entregaram o mesmo comportamento nos **12/12 grupos ocultos**. B economizou **9,8% dos tokens totais e 2,0% do custo equivalente**; com índices prontos terminou 3,3 s antes, mas no primeiro uso estimado terminou 19,5 s depois. A regra definida antes da prova exigia 25% de economia em pelo menos um dos dois indicadores ou um ganho funcional principal. Não instalar nem descartar a ferramenta em geral com base neste par. A prova termina aqui.

## O que foi comparado

Uma CLI Node usada no suporte a erros de bundles precisava de `trace <mapa> <linha> <coluna>` para localizar o trecho original, sem ler arquivos externos nem modificar mapas. Os dois braços receberam o mesmo enunciado, a biblioteca `@jridgewell/trace-mapping` 0.3.31 instalada e os mesmos **32 arquivos** de implementação, testes e documentação de [`trace-mapping` e `source-map`](https://github.com/jridgewell/sourcemaps/tree/74fc8e11d30641b82e3ca3532cd89477671afeab/packages). A era o Estúdio atual com CodeGraph. B tinha a mesma base, mais o [XERJ v1.0.0-rc.105](https://github.com/xerj-org/xerj/releases/tag/v1.0.0-rc.105) no PATH, o corpus local `refs` e uma skill de **370 bytes**. Não havia MCP do XERJ, nem instrução no pedido para usá-lo.

- **Exatamente duas sessões**, sorteadas B → A, independentes e sem sobreposição, delegação ou consulta externa para resolver a tarefa. Todas as 12 requisições de B e as 13 de A usaram `openai-codex/gpt-6.2-astra`, `medium`, sem prioridade. A [prova anterior com MCP](../RELATORIO.md) usou outro modelo e **não entra no cálculo**.
- **Igualdade efetiva:** Pi 1.8.0, CodeGraph 1.6.2, Node 24.22.2, árvore Git idêntica, mesmos caminhos, dependências, extensões e índices CodeGraph preparados do zero. As declarações de ferramentas no histórico enviado pelo Pi tiveram o mesmo hash: 11 do Pi/Estúdio, 25 Playwright, 13 BgDesk e 1 CodeGraph. O pedido completo, inclusive contexto do editor, foi idêntico; normalizado sem a entrada da skill experimental, o prompt de sistema também coincidiu. Eram 12 skills visíveis em A e as mesmas 12 mais a experimental em B.
- **Isolamento e orçamento:** cópias temporárias do perfil, projeto e sessão; o primeiro resultado ficou em memória, não no checkout seguinte. Protocolo, tarefa, skill e verificador tiveram hashes congelados antes da primeira sessão. O controle positivo foi removido e os ocultos retirados do disco durante o par. Teto por braço: 600 s, 50 respostas, 24 mil tokens de saída e 1,5 milhão de entrada acumulada com cache. Nenhum teto foi atingido. Foi reutilizada a [infraestrutura de prova](../../LEIAME.md), com conferência independente dos totais pelo [analisador existente](../../analisar.py).

## Qualidade, recuperação e retrabalho

| Comportamento verificado | A · Estúdio | B · + CLI |
|---|---:|---:|
| Grupos ocultos de caixa-preta | 12/12 | 12/12 |
| Teste original de `info`, intacto | 1/1 | 1/1 |
| Suíte entregue (original + 3 novas regressões) | 4/4 | 4/4 |
| Falhas ao aplicar apenas os testes novos na base | 2 | 2 |
| Reedições de produção após a primeira implementação | 1 | 0 |
| Correções após teste falho durante a sessão | 0 | 0 |

Os ocultos executaram a CLI real e conferiram as posições exatas e entre marcas, lacunas, texto UTF-8 vazio ou ausente, ignore legado, limites e offsets de seções aninhadas, resolução de `sourceRoot`, erros de entrada e preservação dos bytes do mapa e de `info`. Calibração anterior ao par: **base 4/12**, controle positivo **12/12**. Nenhum patch mudou dependências, referências ou teste original. Nos dois, os testes apenas de erro também passam na base que já rejeitava comandos desconhecidos; são os dois testes positivos que demonstram a regressão. A releu a primeira edição e reforçou a validação de VLQ e inteiros seguros antes de rodar a suíte. B fez uma única edição da CLI; uma listagem exploratória emitiu avisos sobre diretórios inexistentes. Não houve ciclo de teste vermelho seguido de correção em nenhum braço.

**O que a busca entregou:** CodeGraph foi a primeira chamada nos dois braços. Em B, o agente abriu a skill e, antes de editar, executou **uma** consulta:

```text
xerj code refs "traceSegment GREATEST_LOWER_BOUND TraceMap sourceRoot ignoreList section offset" -k 3 --full 750
```

Ela retornou **3 passagens, 2.247 bytes**, em cerca de **0,29 s** entre a chamada e o retorno registrados. A interface `Section` mostrou `offset` e o mapa filho; o teste de `ignoreList` mostrou a lista por índice e o caso ausente; o construtor de `TraceMap` mostrou o fallback `x_google_ignoreList` e a resolução das fontes. O patch de B usa o offset da seção, `tracer.ignoreList` e `tracer.resolvedSources`; sua regressão usa a convenção legada. Portanto, a consulta trouxe evidência aplicável, não apenas nomes de arquivos. **Não se pode atribuir o resultado só ao XERJ:** o CodeGraph de B já havia mostrado o construtor e `traceSegment` com `GREATEST_LOWER_BOUND`; o de A também. Os dois citaram `traceSegment`, cujo corpo **não** veio nas três passagens do XERJ. Não apareceu comportamento principal exclusivo de B.

## Tokens, dólares e tempo

Uso acumulado nas respostas, com as leituras de cache contadas uma vez. A leitura da skill, a consulta, seu retorno e as verificações dos agentes estão incluídos.

| Medida | A · Estúdio | B · + CLI | B contra A |
|---|---:|---:|---:|
| Entrada na 1ª requisição | 10.268 | 10.351 | +83 |
| Entrada nova acumulada | 20.911 | 20.535 | −1,8% |
| Leitura de cache | 215.936 | 192.640 | −10,8% |
| Escrita de cache informada | 0 | 0 | — |
| Entrada com cache | 236.847 | 213.175 | −10,0% |
| Saída | 3.311 | 3.427 | +3,5% |
| **Tokens totais** | **240.158** | **216.602** | **−9,8%** |
| **Custo equivalente (US$)** | **0,3861024** | **0,3784160** | **−2,0%** |
| Respostas / chamadas de ferramenta | 13 / 16 | 12 / 17 | −1 / +1 |
| Tempo de sessão, índices prontos | 120,1 s | 116,8 s | −2,7% |
| Primeiro uso estimado, com preparo exclusivo do XERJ | 120,1 s | 139,6 s | +16,2% |

**Por que a redução de custo foi menor que a de tokens?** Dos 23.672 tokens a menos de entrada, **23.296 eram leituras de cache**. Elas custam US$ 0,40 por milhão, contra US$ 8 na entrada nova. B ainda gerou 116 tokens a mais de saída, a US$ 40 por milhão. A [tabela Standard](https://developers.openai.com/api/docs/pricing) prevê US$ 10/20 por milhão de escritas de 30 min/12 h, mas não houve escritas informadas. O pico de entrada por requisição foi 21.194 em A e 21.750 em B, abaixo do [limiar de 272 mil](https://developers.openai.com/api/docs/models/gpt-6.2-astra). Os custos coincidem com o cálculo do Pi; **não representam uma fatura do plano Codex**.

As chaves de cache das sessões eram diferentes e nenhuma teve hit na primeira requisição. Eliminar esse desconto inicial, portanto, não muda a comparação. Como sensibilidade, se *toda* a entrada custasse tarifa nova, seriam US$ 2,027216 em A e US$ 1,842480 em B (−9,1%); a decisão também não muda. As diferenças de duração de um único par não estabelecem uma vantagem de velocidade reproduzível.

## Indexação e recursos locais

- **Preparação exclusiva de B:** 1,18 s para preparar as fontes locais, 4,90 s para iniciar e confirmar o nó, 16,72 s para adicionar/indexar o corpus. O índice lexical publicou 173 registros em dois conjuntos de dados, com **zero tokens de API**, cerca de **17,31 CPU-s** e pico de **172,1 MiB** de RSS durante a indexação. O executável ocupa 137,6 MiB; índices e auxiliares, mais 1,52 MiB (bytes lógicos). O ZIP de download tinha 34,5 MiB; sua transferência não está cronometrada.
- **Uso seguinte:** com o índice pronto, pico de **65,5 MiB** e aproximadamente **0,66 CPU-s** atribuídos ao nó/CLI do XERJ na janela da sessão B. Se o nó precisar ser religado, o início e a conferência custaram 2,07 s: B passaria de 116,82 para **118,89 s**. Já o primeiro uso estimado soma preparação, *uma* inicialização e indexação, sem cobrar duas vezes o início do nó. A preparação do CodeGraph, comum aos dois, ficou fora dos dois relógios.
- **Comparação da execução local completa:** pico de RSS somado dos processos observados de **953,0 → 1.007,6 MiB**; CPU local aproximada de **12,06 → 14,89 CPU-s**. A janela de B inclui o nó do XERJ além da árvore do Pi. São amostras de ~120 ms na sessão e ~35 ms na indexação, não memória privada, energia, custo de infraestrutura remota ou estimativa de manutenção.

## Decisão e reprodução

A busca foi válida e não houve regressão demonstrada. Não se atingiu a economia mínima em custo **ou** tokens e não houve ganho funcional exclusivo: **não recomendar como complemento opcional** neste fluxo. Também não se atingiu o critério de descarte (pelo menos 15% **a mais** tanto em custo quanto em tokens, sem ganho relevante). Isso deixa **evidência insuficiente**, não uma afirmação sobre todo corpus ou projeto. Nenhuma rodada adicional, integração, instalação ou mudança no perfil.

[Medidas por braço e por resposta](medidas.json) · [Pacote de reprodução offline](caso.zip). O ZIP contém fixture com dependências e licenças, protocolo, skill, testes, patches, retornos de busca, recibos e hashes, sem credenciais ou raciocínio privado. Extraia em uma pasta temporária e rode `python replay.py` com Node e Git no PATH: ele **não abre sessão de modelo nem precisa do XERJ**. A reprodução dos dois patches a partir do ZIP confirmou os resultados. O perfil instalado foi conferido por hash e o ambiente da prova foi removido.
