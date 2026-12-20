# Estúdio Desktop

<!-- impeccable:product-schema 1 -->

## Platform

web

A superfície é HTML/CSS em WebView2, dentro de um aplicativo **Windows** com Tauri. Não é um serviço web.

## Users

Quem conduz projetos locais com um agente e alterna entre conversas. Ao voltar a uma tarefa, a primeira pergunta é **“Em que etapa estamos e qual é a próxima?”**. Ao reabrir uma conversa, importam as entregas, os testes e a última etapa conhecida, não cada chamada de ferramenta.

## Product Purpose

Trabalhar no projeto, conversar com o agente no terminal real e observar o que ele faz na mesma janela. Um bom acompanhamento reduz a necessidade de reler o terminal sem tirar o terminal de quem quer usá-lo.

## Operating Context

Uma aba por projeto; conversas distintas podem trabalhar em paralelo. As ferramentas laterais já mostram o navegador ou a área de trabalho da sessão. O terminal auxiliar é do projeto, não o agente de um chat. A pessoa mantém o controle do foco e da seleção de conversa.

## Capabilities and Constraints

- O estado do turno, as etapas declaradas e o resultado de uma verificação são fatos diferentes. A ausência de um registro não é falha nem sucesso.
- Preservar as sessões existentes, a soltura das ociosas e a separação entre Playwright e BgDesk. Não introduzir chamadas ao modelo para explicar atividade.
- Acompanhamento e recuperação de marcos são objetivos do estudo, não funcionalidades já entregues. O limite de recuperação precisa ser provado antes de prometer histórico completo.

## Brand Commitments

Estúdio, em português, com o símbolo `>_▌` e o lema da [identidade](docs/IDENTIDADE.md). Aproveitar o terminal, a iconografia e a aparência que a pessoa já reconhece. Não reproduzir o MRNote nem converter o Estúdio em IDE.

## Evidence on Hand

[Design do produto](docs/DESIGN.md), [painel](docs/PAINEL.md), [conversas](docs/CHATS.md), [avisos](docs/AVISOS.md) e [captura da cafeteria](assets/readme/estudio-desktop.jpg).

## Accessibility & Inclusion

Priorizar previsibilidade e retorno após interrupções: termos claros, foco estável, sinais que não dependam só da cor ou do movimento. Não preencher lacunas com notificações, percentuais estimados ou mensagens de urgência.
