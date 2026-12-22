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

## Diferenças

Em ordem de quanto aparecem:

1. **Tela vazia.** No Tern, o campo fica no meio da tela, sob a marca, sobre um desenho de pontos com uma linha colorida. No Estúdio, ele fica embaixo desde o início.
2. **Fim da resposta.** O Tern continua listando os passos sob "Processou por X", com a seta fechada. O Estúdio troca a lista por um resumo ("3 passos") e põe um ✕ vermelho no título.
3. **Cartão do Bash ao vivo.** O Tern abre sozinho o cartão do comando que falhou enquanto a resposta corre. O Estúdio só abre com clique.
4. **Saída do Bash.** No Tern, a saída é quase branca. No Estúdio, ela é cinza e repete "Command exited with code 3" (texto do Pi) antes do rótulo vermelho.
5. **Tempo.** O Tern mostra décimos durante o trabalho ("18.2s") e usa ponto ("0.8s"). O Estúdio mostra segundos inteiros ("22s") e usa vírgula ("0,1s").
6. **Campo.** O Estúdio sublinha palavras com o corretor ortográfico; o Tern não. Na pílula dobrada, o Tern mostra o título da conversa em branco, e o Estúdio mostra "Responda acima para o agente continuar" em cinza, com o botão de parar.
7. **Pergunta.** O Tern traz um campo de nota fixo e os botões Recusar, Cancelar e Enviar, com Enviar sempre azul. O Estúdio tem "Escrever outra coisa", a dica de teclado à esquerda e Enviar apagado até escolher. As diferenças de texto vêm do Codex, e não do Tern.
8. **Rótulo do erro.** O Tern escreve "código de saída 3" em minúsculas; o Estúdio, "Código de saída 3".

## Ainda não comparado

Seletor de modelo e esforço, menu de comandos, comando longo ao vivo, botão "Mais recente" e janela estreita.
