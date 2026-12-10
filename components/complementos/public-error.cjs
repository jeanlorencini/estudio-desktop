'use strict';
// Só mensagens escritas para a interface atravessam o IPC. Nunca envie stderr/stack/erros de parsers.
module.exports = message => Object.assign(new Error(message), { publicMessage: message });
