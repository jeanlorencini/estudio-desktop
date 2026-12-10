# Revisão de uso — estudo de acompanhamento

[Comparar as três propostas](index.html) · [Antes e depois das maquetes](design-demos/polish/antes-depois.jpg) · [Registro das rodadas](design-demos/polish-log.md)

## Design of Everyday Things + UX Heuristics

**Pergunta de diagnóstico:** alguém que volta à conversa encontra a etapa, a próxima e sua evidência sem reler o terminal? As notas abaixo são julgamentos de projeto para **essa pergunta específica**, com base em código, capturas e interação com as maquetes. Não reavaliam todo o Estúdio, nem substituem teste de uso com Jean.

- **Norman, estado de partida: 6/10.** Mapeamento (painel segue a conversa), restrições (assistir não é controlar) e recuperação (voltar da ferramenta sem perder o terminal) têm sustentação no fluxo atual. Falham as outras duas linhas do diagnóstico: **descoberta** do caminho para as etapas/evidências no painel e **avaliação** de onde o trabalho está. Resposta: manter “atual / próxima” próximas, colocar a prova junto do que ela comprova e dar à inspeção uma saída evidente. Na retomada, chamar passado de passado.
- **Nielsen/Krug, estado de partida: 6/10.** Maior problema: “o sistema mostra o que está acontecendo?” para a *tarefa*, não apenas a fonte (severidade **3**, −2). “É óbvia a ação principal?” e “algo me obriga a parar e interpretar?” falham no caminho até o comprovante (severidade **2**, −1 cada). Busca global não é pertinente a esse recorte. Para chegar a 10, a pessoa precisa reconhecer etapa e pendência sem decifrar sinais, abrir uma prova atribuída à conversa correta e voltar sem perder o lugar, inclusive com sessão antiga ou registro ausente. As maquetes exercitam o caminho; atribuição real e compreensão por pessoas ainda precisam de prova.
- **Passagem como iniciante:** localizar a conversa, nomear a próxima etapa, abrir a soma. Valor esperado/obtido é legível; a descrição deixa claro que o teste não cobre cliques. **Uso frequente:** ir da ferramenta ao terminal e voltar, abrir e fechar comprovantes pelo teclado, alternar registros com o histórico aberto. Em C essa repetição expôs um fechamento indevido, corrigido e retestado. Nenhuma notificação extra para a simulação da espera.

## Make Interfaces Feel Better — revisão `full` do recorte

Escopo: as três vistas do painel e a faixa que controla a demonstração. HTML/CSS/JS simples; identidade de [src/style.css](../../src/style.css). Sem auditoria nem alterações nos componentes nativos. Evidência inspecionada por categoria:

| Categoria | Onde se verificou | Resultado |
|---|---|---|
| Tipografia | Etapa longa no recorte estreito, rótulo de simulação, valores e horários | Unidade da contagem explícita, corpo de leitura distinguível da legenda, numerais tabulares. |
| Superfícies | Capturas 1440 × 900, 390 × 844 e janela baixa 1024 × 600 | Apenas o objeto observado tem superfície clara; prévia e arquivo original distintos. |
| Movimento | Hover de “Ver plano” a 10% no Chromium, seleção repetida de registros e `prefers-reduced-motion` | Transição só de cor/fundo; duração `0s` com redução. Sem animação contínua ou só de cor para comunicar estado. |
| Ícones | Estados, prova, abrir, voltar; foco e uso sem hover | SVG de traço e `currentColor` com nome junto. Sem alerta vermelho para pergunta comum. |
| Desempenho | Arquivos autônomos, navegação de registros e carregamento | Nenhuma ligação ao Pi, backend, fontes externas ou modelo. Trocar de registro substitui só a prévia. Não é medição do aplicativo nativo. |

| Severidade | Local exato | Antes | Depois | Por quê |
|---|---|---|---|---|
| MÉDIA | Todas / faixa da demonstração | Faixa clara mais saliente que a tarefa; legenda a 13 px | Faixa grafite, identificação explícita a 14 px | Hierarquia sem virar uma segunda barra de alertas. |
| MÉDIA | A / trilha, teste e evidência | “2 de 3” ambíguo, soma distante do passo, miniatura no fim | “Etapa 2 de 3”, comprovante acessível no passo e miniatura no começo da linha | Menos esforço de interpretação e busca; a prova fala só pela soma. |
| MÉDIA | B / legenda | Link repetia Registros; plano ficava abaixo da dobra na janela baixa | Atalho ao teste específico; quadro proporcional mais baixo | A informação operacional não desaparece por causa da imagem. |
| MÉDIA | C / índice e prévia | Outra tira de abas, hora longe da seleção, histórico fechava | Índice contíguo com horários, foco e histórico preservados; prévia nomeada | Relação controle/resultado e lugar de leitura estáveis. |
| BAIXA | A / fim da lista | Separadores duplicados | Uma divisão entre resultados e histórico | Uma só fronteira para uma só mudança de assunto. |

**Considerado e rejeitado:** pulsar a cada ferramenta (repete o estímulo, sem informar mais); abrir uma segunda tela ao vivo ao lado da primeira (mais custo e dúvida de controle); contar passos para estimar porcentagem ou tempo (etapas têm durações diferentes). A leitura da evidência é reversível; a ação humana permanece explícita.

## Checagens e alcance

- `node perfil/extensions/plan.check.ts` → `plan: ok`. Teste existente do plano, não da conexão ao painel. A [amostra](amostra/pedido.json) foi somada em centavos com `node:assert/strict`: 3100 esperados, 3100 obtidos. [Resultado e escopo](amostra/verificacao.json).
- Huashu: pesquisa/ledger/capacidades, referências oficiais capturadas, duas amostras do sorteio inspecionadas, seis desenhos com `polish.py thumbs`, três HTMLs integrais. `polish.py shot … --mobile` antes/depois; `design_lint.py check` sem vermelhos na revisão. Alertas de mono pequeno em A/C correspondem a dados do terminal e horários, não a rótulos decorativos. A janela inteira aparece semelhante no `compare --brand` porque terminal e barras são deliberadamente os mesmos; repetido **só no conteúdo dos painéis**, 645 × 746, o comparador distinguiu os três pares. Nenhuma troca fictícia de paleta para enganar o medidor.
- Impeccable: `context`, descoberta de finalidade, modo Operate, herança dos tokens, revisão com `shot` na janela baixa e `detect --json` nos três HTMLs: nenhum achado do detector estático. Contraste mínimo calculado entre texto e fundo opaco do painel no cenário inicial: A 7,37:1, B 7,37:1, C 5,65:1; não equivale a certificação WCAG.
- Playwright: entrada real nas maquetes. Oito cenários por direção: em curso, sem plano, espera de resposta, ajuda no desktop, bloqueio, turno encerrado, conversa reaberta e vazia. Abrir prova/arquivo, fechar por Esc, histórico, ida ao questionário e retorno após resposta/devolução **simulados**, navegação de abas por teclado, recolher/reabrir. Na retomada não reaparece “Em andamento”; sem plano não surge próxima etapa; no fim do turno a pendência continua visível. Em 375 × 812, toque real em contexto emulado, sem rolagem horizontal nos estados examinados. As abas de ferramenta medidas têm altura de 44 px. Sem exceção JS durante o percurso principal. “Salvar cópia do exemplo” baixou `pedido.txt`; o conteúdo do download coincidiu com o texto aberto no leitor.

**Veredito de acabamento: Approve para comparar os rascunhos, não para publicar uma integração.** Não verificados: Pi/Tauri em execução, persistência/ramificações reais, streaming e controle nativos, solicitação de permissão real, custo de memória/CPU integrado, Narrador, alto contraste do Windows e usabilidade com pessoas. Carregamento assíncrono não faz parte dos arquivos autônomos. A próxima prova técnica, se pedida, está no [estudo](ESTUDO.md).
