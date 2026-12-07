import * as m from './src/notes.js';
const n=[m.createNote('Comprar pão #Mercado',1), m.createNote('Ligar para Ana',2)];
const r={texto: m.filterNotes(n,'comprar').length===1, tag: m.filterNotes(n,'mercado').length===1, vazio: m.filterNotes(n,'  ').length===2, outro: m.filterNotes(n,'ana').length===1};
console.log(JSON.stringify(r));
