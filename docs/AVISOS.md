# Aviso de "esperando você"

Pedido: avisar na aba quando a IA precisa de uma decisão humana e está esperando. O feedback visual tem prioridade, e o trabalho segue as skills ux-heuristics e design-everyday-things.

## O que existia (diagnóstico)

| Situação | Antes | Problema (heurística) |
|---|---|---|
| O agente pergunta pelo `questionnaire` | A aba mostrava "trabalhando" (azul) | **O estado é falso** (Nielsen 1, visibilidade do status): o pi informava `working`, porque a extensão não passava `blocked`. A IA estava parada esperando, e a tela dizia que ela trabalhava. Severidade 4. |
| Diálogo do pi (confirmar, escolher, login) ou pedido do BgDesk | "!" amarelo de 14 px na aba, e a dica "Precisa de você" | **O sinal não diz o que se espera nem há quanto tempo** (golfo de avaliação). A aba pode estar fora da vista, se a barra rolar. Severidade 3. |
| Janela minimizada ou atrás de outra | Nada | **O sinal está onde o usuário não está** (Norman: o feedback precisa chegar a quem age). Severidade 3. |
| Outro chat do mesmo projeto pergunta | Ponto no botão de conversas | É preciso lembrar o que o ponto quer dizer (Nielsen 6, reconhecer em vez de lembrar). |

## Decisão de produto 14: a fonte do sinal

O `questionnaire.ts` do `.pi-estudio` passa a mandar `blocked: { kind: "question", message: <a pergunta> }` ao `ctx.ui.custom`, como manda a documentação do pi ("Program Status Kind"). Com isso, o pi informa `blocked` com a pergunta enquanto o questionário está aberto. **O Jean autorizou a mudança.** O original está guardado em `%TEMP%\estudio-avisos\questionnaire.ts.orig`. Uma atualização do estúdio pode desfazer a mudança. Se isso acontecer, o questionário volta a aparecer como "trabalhando", e nada quebra.

## O aviso, em camadas

Ele vai do mais perto ao mais longe do lugar onde o olhar está. Cada camada só aparece onde a anterior não alcança.

1. **Na aba (o sinal fica no lugar da coisa: mapeamento).** A aba que espera ganha o fundo amarelado, o nome em amarelo e o "!" com um anel que pulsa devagar, sem pulso com `prefers-reduced-motion`. **A dica diz o que se espera e há quanto tempo**: "Esperando sua resposta: Qual layout? · há 2 min". O tipo vem do pi: resposta (question), permissão (permission), login (auth). O pedido do BgDesk aparece como "Pediu sua ajuda na tela".
2. **Na barra, um aviso que leva até lá (sem pensar: Krug).** Quando quem espera não é o chat à vista, aparece ao lado das conversas o botão amarelo "! chats-b espera você", ou "! 2 esperam você". Ele não depende de a aba estar à vista na barra que rola. Um clique, ou **Ctrl+Shift+J**, abre o chat que espera há mais tempo; com vários, cada clique vai para o seguinte. O aviso se anuncia ao leitor de tela (`role=status`).
3. **Fora do app.** Enquanto algo espera, o ícone na barra de tarefas ganha um "!" amarelo sobreposto e o título da janela começa com "⚠ ". Quando o aviso começa com a janela fora de foco, o botão na barra de tarefas pisca até a janela voltar à frente (`FLASHW_TIMERNOFG`, pelo `request_user_attention`).
4. **No seletor de conversas:** o chat que espera aparece como "espera você", em amarelo, com o mesmo "!".

## O que não muda (restrições)

- **Nada troca de aba sozinho** (decisão anterior do Jean). O aviso aponta o caminho e não decide pelo usuário.
- **Sem som e sem notificação do Windows.** O pedido é de feedback visual. Som e notificação ficam como possibilidade futura.
- **O aviso some assim que a decisão é tomada.** O pi sai de `blocked`, e a aba, o botão, o ícone e o título voltam na hora: o feedback fecha o ciclo.
- **A pergunta é só texto.** Ela vem limpa do Rust (uma linha, sem caracteres de controle, até 160 caracteres) e é mostrada com `textContent`.

## Limite conhecido

Uma pergunta em texto no fim de uma resposta ("Quer que eu faça X?") é um turno que terminou (`done`), e não um diálogo. Ela continua aparecendo como "terminou" (ponto lilás). Só os diálogos são uma espera que se pode detectar com certeza.
