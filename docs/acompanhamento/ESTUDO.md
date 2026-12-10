# Acompanhar uma tarefa sem vigiar o terminal

[Abrir a comparação visual](index.html) · [Ver os seis estudos](design-demos/thumbs.html) · [Fontes e limites](product-facts.md)

**Proposta, não mudança no Estúdio.** No retorno de uma interrupção, a primeira leitura deve responder “em que etapa estamos e qual é a próxima?”. Reabrir uma conversa deve trazer marcos confirmados, não a encenação de um agente trabalhando. O que o MRNote inspira aqui é **poder inspecionar o resultado no contexto da ação**. A unidade do Estúdio continua sendo a conversa do projeto, não um canvas de documentos.

## Três formas de usar a mesma matéria

| Direção | Ao olhar | Ao agir | Principal concessão |
|---|---|---|---|
| [A · Trilha da tarefa](design-demos/dir-1.html) | Etapa anterior, atual e próxima. O teste da soma fica ligado à etapa que ele comprova na amostra. | Abrir a prova ali mesmo; “Ver tela do navegador” leva à ferramenta existente. Entregas e imagens ficam abaixo. | A tela não é permanente nessa vista. Sem plano, substitui-se a trilha pelo estado real e pelos registros existentes. |
| [B · Tela comentada](design-demos/dir-2.html) | O próprio quadro do navegador/desktop; a legenda dá etapa, próxima e estado. | Conferir o teste sob a imagem ou abrir o plano. O pedido de ajuda continua na área do BgDesk, não na imagem de assistir. | Melhor durante QA visual; com pouca altura o quadro precisa encolher. Sem fonte não faz sentido manter um palco vazio. |
| [C · Caderno de retomada](design-demos/dir-3.html) | Uma linha de continuidade e um índice de entregas, testes e capturas; o registro selecionado é o centro. | Comparar arquivo, teste e captura sem perder o histórico aberto. O texto original da entrega continua acessível. | Melhor para voltar depois. Um comprovante grande compete mais com a etapa atual; exige distinguir registro antigo de atividade nova. |

**Escolha após a avaliação:** [A como base, com a retomada de C](direction-approved.md). Na data do estudo ainda não havia integração. Para o que chegou ao aplicativo, veja [Acompanhamento no Desktop 0.8.0](INTEGRACAO.md).

**Recomendação apresentada:** começar por A. Ela responde diretamente à prioridade escolhida; é possível aproveitar de C a retomada por marcos sem transformar três propostas em três novas ferramentas. Manter B como alternativa se, ao experimentar, acompanhar o quadro for mais importante que ler o plano. A área humana de decisão é essa hierarquia, não o protocolo de eventos.

## Contrato de leitura dos estados

| Se houver… | Mostrar | Não fazer |
|---|---|---|
| Turno trabalhando, sem operação específica | **Em andamento**. Com operação conhecida, verbo + alvo curto (“Lendo a página do pedido”). | Inferir atividade de texto do terminal, raciocínio, cursor piscando, CPU ou `mtime`. Uma chamada longa não está necessariamente bloqueada. |
| Plano aceito desta tarefa | Etapa em andamento, próxima pendente e etapas marcadas; com plano grande mostrar um recorte e oferecer o restante. Plano revisado **substitui** o anterior. | Estimar tempo/percentual; exigir `update_plan` em tarefas simples. Sem próxima explícita, nada de “finalizando”. Se nenhuma etapa está em curso, não eleger a primeira pendente como atual. |
| Diálogo real ou pedido da área | **Aguardando você**, motivo e uma ação: ir à pergunta/permissão/login no fluxo existente, ou abrir **aquela** área do BgDesk. Quando respondido, a faixa deixa de valer. | Som, mais um aviso do Windows, troca automática de chat, roubo de foco ou segundo formulário. Pergunta em prosa não é um diálogo aberto. |
| Falta efetiva que impede executar (por exemplo, pasta indisponível) | **Execução bloqueada**, causa conhecida e como recuperar. Erro de turno: “Turno com erro”. Falha de um teste é registrada **no teste**. | Transformar qualquer falha de ferramenta em bloqueio geral ou em pedido humano. |
| `done` com um passo pendente | **Turno encerrado**; manter o passo pendente. Com plano todo marcado, “Plano concluído” é uma afirmação diferente. | Marcar projeto entregue ou testes aprovados. |
| Quadro / captura / teste / arquivo | **Quadro** de uma fonte; **captura** salva com origem; **teste** nomeado com resultado e escopo; **entrega** identificada, que abre como leitura. Um `write` genérico é só “Arquivo gravado”. | Salvar o vídeo, promover qualquer saída a entrega, transformar screenshot em aprovação, ou oferecer link para arquivo que não se pode resolver com segurança. |
| Conversa reaberta ou dados parciais | **Último registro** com atribuição à conversa e ao ramo. Se não houver um marco recuperável, dizer isso. Histórico de marcos, nunca um replay animado. | Pintar etapa antiga como ativa, ligar uma sessão ociosa para preencher a lista ou prometer recuperar tudo. |

## Menor caminho técnico, **se** uma direção for escolhida

1. **Fatia sem instrumentação nova.** Fazer uma apresentação só de `pty-status`/saída da sessão e `panel-sources`, no DOM de Ferramentas. Preservar terminal/xterm real, controle do BgDesk, terminal auxiliar do projeto, abas, foco, F6, Ctrl+Shift+B e avisos já escolhidos. Não abrir, fechar ou substituir a ferramenta selecionada a cada evento. Usar o mesmo `updateWatch` e o mesmo canvas: sem segundo screencast, fluxo de quadros ocultos ou webview permanente.
2. **Provar um plano de ponta a ponta.** O resultado de `update_plan` já contém `details.plan.steps`; o painel não o recebe hoje. Avaliar uma projeção local mínima da sessão do Pi para a UI: lista fechada de eventos de ferramenta, identificador da conversa/ramo, geração, número de ordem e só os campos necessários. Confirmar início/fim com o mesmo ID de chamada; resultados simultâneos ou atrasados não substituem a etapa de outra tarefa. Sem agente-resumidor, novo prompt, pedido de “narrar o trabalho”, leitura de ANSI, serviço externo ou banco. Perfil antigo/sem extensão: somente os sinais disponíveis.
3. **Entregas e testes por evidência.** Associar quando houver referência explícita à etapa/operação, não só proximidade de horário. Preservar `aprovado`/`falhou` apenas com resultado estruturado de verificação identificada. Comandos sem contrato confiável só mostram sua execução/erro; saída com código zero não é veredito de QA. O elo para um artefato valida existência e escopo local; imagem no histórico sem referência durável pode tornar-se “Captura indisponível”. Não executar HTML produzido pelo agente no contexto privilegiado do Estúdio.
4. **Retomada limitada, não um indexador.** Primeiro provar recuperação do último plano aceito e de poucos marcos do **ramo ativo da conversa selecionada**, aproveitando a sessão que o Pi já abriu. Para uma sessão liberada, usar só metadados confirmados ou “sem registros disponíveis” até ela ser retomada pelo usuário. `chat_list` continua leve. Limitar quantidade e tamanho, agregar ações repetidas e expelir buffers quando a sessão for liberada. Não copiar comandos completos, saídas brutas, prompts, tokens, URLs com segredos, dados de outras sessões ou imagens base64 para uma segunda base. Sem indicação confiável de início do turno, o dado é passado, não atual.

**Critério de decisão técnica:** uma prova local pequena com dois chats da mesma pasta, `/new`/`/resume`, tarefas sem plano, troca de ramo e eventos atrasados. Mostrar que um comando falho não encerra o projeto, que `done` não completa o plano e que arquivo removido não abre link morto. Medir memória e CPU em repouso/com painel fechado, verificar rascunhos, atalhos e ausência de novos pedidos ao modelo. Na integração, testar o **Estúdio Windows real no BgDesk** e reaproveitar as checagens existentes em `scripts/prova`. Nenhuma dessas garantias nativas foi testada por uma maquete HTML.

## Como avaliar sem ler um relatório

1. Abra A: sem olhar o terminal, diga a etapa atual e a próxima. Abra **Soma dos itens**: o resultado prova a soma ou os cliques do site?
2. Mude o cenário para **Aguardando resposta** e depois **Execução bloqueada**. Em qual situação a sessão espera uma resposta sua? A interface explica o que fazer em cada uma?
3. Em C, abra **Conversa reaberta**. Encontre a entrega e a captura. Ficou claro que são registros, não trabalho ocorrendo agora?

Os horários e transições são exemplos controláveis. O arquivo [pedido.txt](amostra/pedido.txt), a [captura](design-demos/pedido.webp) e o [resultado da soma](amostra/verificacao.json) são inspecionáveis de verdade. Não houve novo teste da cafeteria. [Revisão de uso e verificações](revisao.md).
