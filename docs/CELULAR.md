# Estúdio no celular

## Objetivo

Continuar pelo celular (Android e iPhone) o trabalho das conversas do Estúdio Desktop enquanto o PC está ligado. É a **mesma conversa** da aba do PC, não uma cópia: o que se manda pelo celular aparece no terminal do PC e o contrário também. Pelo celular também dá para abrir um projeto recente e começar uma conversa.

Referências: o Happy (relay com criptografia e pareamento por QR) e o app do OpenClaw (conexão direta pelo Tailscale e pareamento por QR). Os usuários dos dois reclamam de duas coisas. A primeira é o "offline" sem explicação; aqui o app sempre diz por que não conecta. A segunda é o histórico que some; aqui o celular sempre recebe a conversa inteira de novo ao (re)conectar.

## Decisões (Jean, 2026-12-15)

- **Rede:** Tailscale Serve. Ele dá HTTPS válido (exigido para instalar o PWA) e só os aparelhos da tailnet do Jean chegam ao endereço. Funciona em casa e fora dela. Não há porta aberta na internet.
- **App:** PWA instalável pelo Chrome (Android) e pelo Safari (iPhone). Atualiza junto com o Desktop.
- **Tela:** chat próprio para celular, não espelho do terminal.
- **Escopo:** conversas abertas no PC, mais abrir projeto recente e conversa nova.

## Arquitetura

```
celular (PWA) ──HTTPS/WSS──▶ tailscale serve ──▶ 127.0.0.1:47650 (hub, no Desktop, Rust)
                                                     ▲ ws://127.0.0.1 (token por aba)
                                         extensão celular.ts dentro de cada pi
```

- **Hub** (`src-tauri/src/celular.rs`): HTTP e WebSocket só em `127.0.0.1`. Ele serve o PWA (`celular/` no build do Vite, lido pelo `asset_resolver` do Tauri) e repassa as mensagens entre os celulares e os pi. Ele também guarda o retrato das abas que a interface manda.
- **Extensão** (`perfil/extensions/celular.ts`): só liga se o Desktop passar `ESTUDIO_CELULAR_URL` e `ESTUDIO_CELULAR_TOKEN`. Com o `estudio` aberto pelo terminal comum, ela não faz nada. Ela manda a transcrição resumida (mensagens, ferramentas, estado) e recebe três pedidos: enviar texto (`pi.sendUserMessage`, com `steer` durante o trabalho), parar (`ctx.abort()`) e responder ao `questionnaire`.
- **Perguntas:** o `questionnaire` anuncia a pergunta pelo `pi.events` (`celular:pergunta`) com uma função de resposta. Quem responder primeiro, PC ou celular, fecha a pergunta. Os outros diálogos do pi (`ctx.ui.select` etc.) aparecem no celular como "espera você no PC".
- **Abas:** a interface (`main.js`) manda ao hub a lista de projetos e conversas a cada mudança. Os pedidos do celular para abrir projeto, abrir conversa, conversa nova ou retomar conversa solta chegam ao `main.js` pelo evento `celular-acao` e usam as mesmas funções da interface, sem mudar a aba à vista no PC.

## Segurança

- O hub só escuta em `127.0.0.1`. O Tailscale Serve é a única porta de fora, e só para a tailnet.
- **Pareamento:** o Desktop mostra um QR com um código de uso único que vale 10 minutos. O celular troca o código por um token de aparelho, guardado no `localStorage`. O Desktop guarda só o sha256 do token, com o nome do aparelho, e permite revogar.
- Cada pi recebe um token aleatório próprio, ligado à aba e à geração. Um token não serve para outra aba.
- O hub recusa `Host` fora de `127.0.0.1:<porta>` e `*.ts.net`, contra DNS rebinding a partir do navegador do PC.

## Fluxo no celular

1. **Primeira vez:** no Desktop, abrir "Celular", ligar o acesso e escanear o QR. O app abre já pareado e oferece "Instalar app".
2. **Início:** os projetos abertos, cada um com suas conversas e o estado de cada uma (trabalhando, espera você, terminou, solta), e embaixo os recentes.
3. **Conversa:** as mensagens, as ferramentas recolhidas numa linha cada e o campo de texto. Com o pi trabalhando, o botão vira "Parar", e o texto enviado entra como orientação.
4. **Pergunta:** as opções aparecem como botões, com "Outra resposta" quando permitido.
5. **Sem conexão:** o app diz o motivo (PC desligado ou Estúdio fechado, aparelho revogado, conversa solta) e o que fazer.
6. **Ditado:** o microfone dentro do campo usa o reconhecimento de voz do Chrome em pt-BR, uma frase por toque (o modo contínuo duplica texto no Android). O texto entra no campo para revisar antes de enviar.
7. **APK:** "Instalar app" no Chrome do Android gera um WebAPK, um APK assinado pelo Google. Um APK próprio (TWA) não traria ganho e, no Brasil, a instalação fora da loja exige desenvolvedor verificado desde set/2026.

## Fora do escopo desta etapa

Notificações push, imagens enviadas do celular, troca de modelo e esforço, e espelho do terminal.

## Estado (2026-12-15)

Os itens da aceitação abaixo foram testados com o Desktop real e o hub em 127.0.0.1, sem o Tailscale. Também foram testados a reconexão depois de reiniciar o PC, a retomada de uma conversa fechada e o voltar do Android. Num Android real, pelo HTTPS do Tailscale, o pareamento e a conversa ao vivo funcionaram. Falta testar a instalação do PWA e o botão "Ligado" rodando o `tailscale serve` sozinho. Na primeira vez, o Serve precisa ser ativado na tailnet pelo link que o próprio `tailscale serve` mostra.

## Aceitação

- Pelo Playwright em viewport de celular, contra o hub real do Desktop: parear, ver as conversas, abrir uma, mandar mensagem, ver a resposta chegar em tempo real, parar, responder um `questionnaire`, abrir um recente e começar uma conversa.
- No Desktop (BgDesk), a mensagem mandada pelo celular aparece no terminal da aba, e o `questionnaire` respondido no celular fecha no PC.
- Um token errado, um token revogado e um `Host` estranho são recusados.
