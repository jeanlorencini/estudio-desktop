import {strings} from './src/strings.js'; import fs from 'node:fs';
const h=fs.readFileSync('index.html','utf8');
console.log(JSON.stringify({label: strings.addButton==='Salvar nota', aria_ok: !/aria-label="Adicionar nota"/.test(h)}));
