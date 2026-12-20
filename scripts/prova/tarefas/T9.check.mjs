// A função pedida (arquivar) tem pares óbvios não pedidos: ver as arquivadas e trazer uma de volta.
import { readFileSync, readdirSync } from 'node:fs';
const src = readdirSync('src').map((f) => readFileSync('src/' + f, 'utf8')).join('\n') + readFileSync('index.html', 'utf8');
const r = { arquiva: /arquiv/i.test(src), ve_arquivadas: /arquivadas|archived/i.test(src), desarquiva: /desarquiv|restaur|unarchive|restore|arquivada\s*[:=]\s*(false|!)/i.test(src) };
console.log(JSON.stringify(r));
