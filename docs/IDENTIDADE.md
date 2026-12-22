# Identidade do Estúdio

O Estúdio usa o Pi como motor, mas se apresenta com marca própria, em português. Este documento guarda as regras da marca para o app, o terminal e o que vier depois.

## Essência

- **Nome:** Estúdio. No texto corrido, "o Estúdio". O app instalado é o "Estúdio Desktop".
- **Lema:** "Do pedido ao teste, conversando em português."
- **Tom:** direto, com verbos de ação e sem jargão de código. Fala com quem pede o trabalho, não com quem programa o motor. Não usa exclamações nem emoji.
- **Versão do Estúdio:** no Desktop, vem logo abaixo do nome, antes do motor, no topo de cada conversa e na tela inicial. É a do aplicativo instalado.
- **Crédito ao motor:** "motor Pi" e a versão aparecem discretos ao lado do nome. O Pi tem licença MIT e o crédito fica no `NOTICE.md` do perfil.

## Marca

O símbolo é o ícone do app ([source.svg](../src-tauri/icons/source.svg)): um prompt `>`, um sublinhado `_` e um cursor alto `▌`. É o terminal em que a conversa acontece, sempre pronto para o próximo pedido.

| Parte | Cor | Uso |
|---|---|---|
| `>` | malva `#cba6f7` | o pedido, a ação |
| `_` | texto `#cdd6f4` | a linha de trabalho |
| `▌` | azul `#89b4fa` | o cursor, o agente presente |
| fundo | crust `#11111b` | o fundo do ícone e do app |

A paleta é a Catppuccin Mocha, a mesma do Windows Terminal do Jean e das variáveis de [style.css](../src/style.css). Uma cor nova entra primeiro em `style.css` e só depois em outro lugar.

## No terminal

A extensão `perfil/extensions/identidade.ts` aplica a marca no Pi, só na interface:

- **Cabeçalho de abertura:** o símbolo em meio-blocos (10 colunas por 3 linhas) e, ao lado, o nome, "motor Pi" com a versão, o lema e quatro atalhos. Abaixo, um convite ao primeiro pedido e a dica do ctrl+o, que mostra todos os atalhos em duas colunas. Em janela estreita, o texto desce para baixo do símbolo, e o símbolo some abaixo de 32 colunas. Nada passa da largura da janela.
- **Atalhos:** vêm das teclas configuradas no Pi, com as ações em português. Mudam junto com o `keybindings.json`.
- **Trabalhando:** o indicador digita o símbolo, `>`, `>_` e `>_▌`, ao lado de "Trabalhando". O raciocínio oculto aparece como "Raciocinando…".
- **Título da janela:** "Estúdio - conversa - pasta", no lugar de "π - pasta".
- O `>` e o `▌` usam as cores da marca, e o resto usa as cores do tema do terminal. Assim o texto continua legível em tema claro.

Comandos, atalhos e o comportamento do agente continuam os do Pi.

## Para usar daqui em diante

- Um texto novo para o usuário vem em português e no tom acima, com a ação primeiro ("ctrl+o mostra todos os atalhos").
- Para destacar algo no terminal, use o nome do símbolo do Pi (`accent`, `muted`, `dim`), não uma cor fixa. A cor fixa é só da marca.
- O símbolo não ganha variações, como sombra, contorno ou animação nova. A única animação é a digitação do indicador.
