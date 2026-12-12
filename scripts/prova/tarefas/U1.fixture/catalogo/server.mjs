// Painel de catálogo da tarefa U1: formulário de cadastro e lista. Cada cadastro feito pela página
// vai para catalogo/cadastros.json com o navegador que enviou, para a checagem oculta.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));
const db = join(dir, "cadastros.json");
const port = Number(process.env.CATALOGO_PORT) || 5310;
const load = () => (existsSync(db) ? JSON.parse(readFileSync(db, "utf8")) : []);
const page = readFileSync(join(dir, "index.html"), "utf8");

createServer((req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(page);
  }
  if (req.method === "GET" && req.url === "/api/produtos") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(load()));
  }
  if (req.method === "POST" && req.url === "/api/produtos") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let p;
      try { p = JSON.parse(body); } catch { res.writeHead(400); return res.end("json inválido"); }
      const erro = !p.nome?.trim() ? "Informe o nome." : !(p.preco > 0) ? "Preço precisa ser maior que zero." : !p.categoria ? "Escolha a categoria." : !(Number.isInteger(p.estoque) && p.estoque >= 0) ? "Estoque precisa ser um inteiro." : null;
      if (erro) { res.writeHead(422, { "content-type": "application/json" }); return res.end(JSON.stringify({ erro })); }
      const all = load();
      all.push({ nome: p.nome.trim(), preco: p.preco, categoria: p.categoria, estoque: p.estoque, destaque: !!p.destaque, origem: req.headers["x-origem"] || "", ua: req.headers["user-agent"] || "" });
      writeFileSync(db, JSON.stringify(all, null, 1));
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, total: all.length }));
    });
    return;
  }
  res.writeHead(404); res.end("não encontrado");
}).listen(port, () => console.log(`Catálogo em http://localhost:${port}`));
