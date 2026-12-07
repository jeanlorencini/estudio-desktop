import * as r from './src/render.js';
let out={};
try { const h=r.noteHtml({id:1,texto:'<img src=x onerror=alert(1)>',tags:['<b>t</b>'],feita:false});
 out={texto_seguro: !h.includes('<img'), tag_segura: !h.includes('<b>')}; } catch(e){ out={manual:String(e)} }
console.log(JSON.stringify(out));
