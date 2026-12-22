# Antes de planejar ou implementar neste projeto

Este repositório é o Estúdio Desktop. Muitas tarefas daqui também mudam o perfil do estúdio (`%USERPROFILE%\.pi-estudio`: `prompt.md`, `minhas-instrucoes.md`, `skills/`, `extensions/`, `agent/`). A prioridade do Jean é **maximizar a qualidade, a capacidade, a autonomia e a eficiência do Estúdio sem perder a qualidade de entrega do OhMyGame**, cujo modo de trabalho o estúdio adapta. Ao avaliar uma ferramenta, skill ou melhoria, julgue-a pela finalidade original e por todo o potencial relevante, considerando adoção integral, parcial, adaptada ou descarte. Aprofunde em proporção ao benefício e valide hipóteses relevantes com `scripts/prova`. Simplicidade e economia de tempo, tokens e recursos pesam, mas não decidem sozinhas, e nada entra sem benefício suficiente. Os princípios abaixo dizem onde e como uma mudança entra, não se ela vale a pena. Antes de planejar ou implementar qualquer mudança no estúdio, confira se ela segue estes princípios. Se fugir de algum, diga isso no plano e pergunte com questionnaire.

## Princípios do OhMyGame que não podem se perder

Conferidos no texto instalado em 2026-12-06: `dist/daemon/agent-prompts.js` do `app.asar` e as skills do plugin `web-game-studio` 0.1.2.

1. **Resumo no prompt, detalhe no guia ou na skill.** O próprio código diz isso: "Saves and multiplayer in short; the guides that game_sdk_setup and multiplayer_setup write carry the details." O prompt traz o que vale para todo projeto. Casos de nicho (um tipo de site, uma biblioteca, um fluxo específico) vão para a skill do domínio. Cada frase nova no prompt pesa em todas as sessões e pode ser aplicada onde não devia.
2. **Uma regra num lugar só.** O prompt traz a regra em uma ou duas frases e aponta para a skill, sem repeti-la. Texto duplicado diverge na próxima edição.
3. **Verificação real e proporcional.** "Verify important changes with real input and screenshots; a successful build alone is not a playtest." "Verify in proportion to the change. Never claim visual or gameplay checks that were not actually performed." Escolha as checagens pelos riscos afetados, sem passe completo por padrão, e repita só com mudança relevante, falha ou evidência nova. Quando não houver como ver o resultado, informe a lacuna. O resumo final traz as mudanças, as checagens e o que ficou sem verificar.
4. **Entrega completa em projeto novo, menor mudança confiável em projeto existente.** Respeite o escopo pedido (só discussão, só documento, protótipo). Não transforme uma feature ou um bug em redesenho. Nenhuma regra nova pode baixar o patamar de entrega da skill `estudio`.
5. **Autonomia sem pontos de aprovação.** "Use the result to revise or continue without adding an approval checkpoint." Pergunte só o que é decisão do usuário ou ação com efeito externo, sempre com questionnaire. Não crie paradas novas.
6. **As instruções do usuário vêm depois das nativas, e o pedido atual vence.** É o `userInstructionsPrompt` do OhMyGame, repetido no `estudio.cmd`.

Regras do próprio Estúdio, sem equivalente no OhMyGame:

- **Sem conflito entre caminhos de teste.** No OhMyGame havia um caminho só (`game_use`, que nem aceitava sites externos). No Estúdio, o Playwright é o caminho dos apps web, e o BgDesk é o dos apps Windows e dos projetos que automatizam tela, teclado, mouse ou área de transferência, ou acessam site protegido. Uma regra nova não pode deixar ambíguo qual vale para um app web comum.
- **Origem registrada.** Toda adaptação ou acréscimo ao perfil entra no `NOTICE.md` do perfil (exigência da licença Apache 2.0). A decisão e o motivo entram em `DECISOES.md`, na seção "Revisão contra o OhMyGame".
- **Inserção sem quebrar a estrutura.** Ao acrescentar uma seção a uma skill adaptada, não a coloque no meio de uma lista do original. Confira com `diff` que o texto original continua inteiro e na ordem, e preserve as quebras de linha do arquivo (CRLF).

## Como conferir contra o original

- **Prompt:** `%LOCALAPPDATA%\Programs\OhMyGame\resources\app.asar`, que tem 227 MB, então o `grep` direto estoura o tempo. Leia o cabeçalho do asar com Python (4 inteiros `uint32` e depois o JSON com `offset` e `size` de cada arquivo) e extraia `dist/daemon/agent-prompts.js`.
- **Skills originais:** `%APPDATA%\OhMyGame\data\plugin-store\packages\ohmygame\web-game-studio\0.1.2\skills\`.
- **Instruções do Jean no OhMyGame:** `%APPDATA%\OhMyGame\data\agent-instructions.json`. A lista de adaptações já feitas está no `NOTICE.md` do perfil e em `DECISOES.md`.

## Exemplo já revisado

Veja em `DECISOES.md`, "Revisão contra o OhMyGame", o item de 2026-12-06 sobre a regra de Cloudflare/BgDesk. Ele mostra a análise esperada: o que está alinhado, os riscos de desvio e a correção aplicada.

## Repositório público: nada pessoal

Este repositório é público. Não commite usuário do Windows ou caminhos pessoais, nomes de outros projetos do Jean, conteúdo de conversas ou notas dele, e-mail, rede, chaves ou capturas que mostrem isso. Escreva "outro projeto", `%USERPROFILE%` e exemplos inventados. Rascunhos com esse conteúdo ficam em `.estudio/privado/`, que o Git ignora. Confira o diff e as imagens antes de um push.

## Ao terminar uma mudança

Diga ao Jean, no resumo final, se ele precisa fazer algo para a mudança valer: abrir uma aba ou conversa nova (mudança no perfil: prompt, skills, extensões ou `agent/mcp.json`), reiniciar o Estúdio Desktop ou instalar o instalador NSIS novo (mudança no app), ou rodar o setup de novo. Se não precisar de nada, diga isso também.
