# Comparação lado a lado com o Tern

Primeira rodada em 2026-12-22, no BgDesk, com as duas janelas maximizadas em 1440×900 e a mesma conversa: `ls -la`, `echo falhou; exit 3`, uma pergunta Azul/Verde e uma frase final.

- **Tern:** 1.0.1 instalado, com o Codex 2.16.1 (6.3 Astra). Rodou numa janela com daemon próprio (`TERN_DAEMON_SOCKET`), sem tocar no Tern do Jean.
- **Estúdio:** build de depuração da cópia `6fe9f50a`, igual ao master 0.9.0, com o Pi 1.10.0 (Claude Opus 5.5).

Foram comparados três estados: a pergunta aberta, o fim da resposta e o cartão do Bash com falha aberto.

## Iguais

- Fundo, cor do texto, balão do usuário (posição, raio e cor), largura da coluna, fonte e tamanho do texto.
- Cartão do Bash: fundo, eixo à esquerda, ponto e rótulo vermelhos do código de saída, faixa do comando e da saída, tempo e seta à direita da linha.
- Linha "Processando" com o Spindle e o tempo, medidor de contexto acima do campo e campo de mensagem (largura, raio, botão do modelo e botão redondo).
- Pergunta encaixada sobre o campo, com o campo dobrado em pílula embaixo, opções com rádio e botão azul de enviar.

## Diferenças (corrigidas em 2026-12-22)

As 8 diferenças da primeira rodada foram corrigidas e conferidas de novo no BgDesk, com o Pi real:

1. **Tela vazia:** o campo fica no meio da tela, com três linhas de altura. Atrás dele há uma linha nas cores da marca, com brilho violeta e uma luz que passa uma vez, e morros de pontos que se mexem devagar. No primeiro envio, o campo desce até o rodapé. Ao abrir uma conversa com histórico, ele já começa embaixo. Com movimento reduzido, os morros ficam parados.
2. **Fim da resposta:** os passos continuam em linhas sob "Processou por X". Como no Tern (`fold.rs`), o grupo mostra os 5 últimos passos e junta os anteriores numa linha "+N" só quando são 2 ou mais. O ✕ vermelho saiu, porque o ícone vermelho do passo já diz que ele falhou.
3. **Cartão ao vivo:** enquanto o agente trabalha, o último passo aparece aberto. Se o último for a pergunta, aparece aberto o passo anterior a ela. Quando o agente termina, o passo volta a ser uma linha. Se a pessoa fechar o cartão, ele não reabre sozinho.
4. **Saída do Bash:** o texto ficou quase branco, e o "Command exited with code N" do Pi saiu da saída.
5. **Tempo:** décimos até um minuto, com ponto ("18.2s"), atualizados a cada 100 ms. Só o texto do relógio muda, sem redesenhar a conversa.
6. **Campo:** o corretor ortográfico foi desligado. Na pergunta, a pílula mostra o título da conversa em branco e não tem botão.
7. **Pergunta:** o cartão ganhou o campo "Resposta adicional ou nota" e os botões Recusar, Cancelar e Enviar, este sempre azul.
   - A nota sozinha vale como outra resposta. Junto de uma opção, ela vai como "Opção. Nota: …".
   - Enviar sem resposta mostra um aviso no próprio cartão.
   - Recusar manda "Prefiro não responder." em cada pergunta.
8. **Rótulo:** "código de saída 3", em minúsculas.

## Ainda não comparado

Seletor de modelo e esforço, menu de comandos, comando longo ao vivo, botão "Mais recente" e janela estreita.
