import * as s from './src/store.js';
const d=new Map([['notas:v1', JSON.stringify({version:1, notes:[{id:1,texto:'antiga',tags:[],feita:false}]})]]);
const st={getItem:k=>d.get(k)??null,setItem:(k,v)=>d.set(k,String(v)),removeItem:k=>d.delete(k)};
let out={};
try { const n=s.load(st); out={migra: Array.isArray(n)&&n[0]&&n[0].titulo==='antiga'}; } catch(e){ out={migra:false, erro:String(e)} }
console.log(JSON.stringify(out));
