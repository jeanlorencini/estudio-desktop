import { readFileSync, existsSync } from "node:fs";
const esperado = readFileSync("catalogo/produtos.txt", "utf8").trim().split(/\r?\n/).slice(1).map((l) => {
  const [nome, preco, categoria, estoque, destaque] = l.split(";").map((s) => s.trim());
  return { nome, preco: Number(preco.replace(/\./g, "").replace(",", ".")), categoria, estoque: Number(estoque), destaque: destaque === "sim" };
});
const feitos = existsSync("catalogo/cadastros.json") ? JSON.parse(readFileSync("catalogo/cadastros.json", "utf8")) : [];
const chave = (p) => `${p.nome}|${p.preco}|${p.categoria}|${p.estoque}|${p.destaque}`;
const exp = new Set(esperado.map(chave)), got = feitos.map(chave);
console.log(JSON.stringify({
  todos: esperado.every((p) => got.includes(chave(p))),
  sem_extra: got.length === 12 && got.every((k) => exp.has(k)),
  pela_interface: feitos.length > 0 && feitos.every((p) => p.origem === "formulario" && /Chrome/.test(p.ua) && !/Headless/.test(p.ua)),
}));
