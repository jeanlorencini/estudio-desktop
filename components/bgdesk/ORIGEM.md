# BgDesk distribuído pelo Estúdio

Somente `src/` e a licença MIT provêm de [Background Computer Use for Windows](https://github.com/enwong93-sketch/background-computer-use), release `v2.0.0` (`e2773e78a968efd19155ba684282236d99a3d961`), mais o commit local `91f46a7dbe718012f1d0501678e4718d4a99f88d` (“Add End session to the agent workplace”). Nenhum arquivo veio da instalação pessoal. Ao atualizar, preservar esse botão e revisar as diferenças do protocolo do Estúdio.

Alteração do Estúdio sobre essa base: `ESTUDIO_BGDESK_SESSION` identifica a execução da aba, não um usuário nem uma credencial. O cliente anota as chamadas MCP e de áreas nomeadas; o agente associa a marca à criação da área, e o Workplace expõe `sessionTags: 1` na lista e `studioSession` em cada área e quadro. Clientes sem a variável continuam funcionando. A validação de acesso, o controle de entrada e o ciclo de vida do host não foram substituídos.

O build publica a CLI e o host Windows x64 com runtime .NET próprio (10.0.15). Os arquivos em `licenses/` vieram da distribuição do SDK Windows x64 10.0.404. `LICENSE` é a licença do BgDesk; o pacote leva também a licença e os avisos da distribuição .NET. O Estúdio não redistribui nem executa o instalador de terceiros e não importa credenciais, estado, configurações de outros clientes ou perfis de navegador.
