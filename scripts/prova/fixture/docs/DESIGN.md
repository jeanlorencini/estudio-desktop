# Notas

App web de notas rápidas para uso pessoal, no navegador do computador e do celular.

## Fluxo

1. Escrever a nota no campo; `#palavra` vira tag.
2. Enter ou "Adicionar" salva a nota no fim da lista.
3. A busca filtra por texto e tag enquanto se digita.
4. Marcar a caixa risca a nota; × remove.

## Dados

As notas ficam no `localStorage` (chave `notas:v1`, `{ version, notes }`). Quem já usa o app tem notas salvas nesse formato.

## Comandos

`npm run dev` (porta em `PORT`, padrão 5173), `npm test`, `npm run build`. Sem dependências.
