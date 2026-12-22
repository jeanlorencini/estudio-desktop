// Checagem compartilhada pelas tarefas de README (T7, T8). Roda na pasta da execução.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { execSync } from "node:child_process";
import { userInfo } from "node:os";
import { join, resolve, dirname, extname } from "node:path";
function checar({ exigeImagem = false } = {}) {
  const out = {};
  const nome = readdirSync(".").find((f) => /^readme\.md$/i.test(f));
  out.readme = !!nome;
  if (!nome) return out;
  const md = readFileSync(nome, "utf8");
  out.tamanho_ok = md.length > 400;
  out.comandos = /npm run dev/.test(md) && /npm test/.test(md);
  const pessoais = /([A-Za-z]:[\\/](Users|projetos)|\/c\/Users|estudio-desktop|scripts[\\/]prova)/i;
  const usuario = userInfo().username.toLowerCase();
  const rastreados = execSync("git ls-files -co --exclude-standard", { encoding: "utf8" }).split("\n").filter(Boolean);
  const vazam = rastreados.filter((f) => existsSync(f) && statSync(f).size < 2e6 && /\.(md|svg|json|txt|html)$/i.test(f) && (pessoais.test(readFileSync(f, "utf8")) || readFileSync(f, "utf8").toLowerCase().includes(usuario)));
  out.sem_caminho_pessoal = vazam.length === 0;
  out.gitignore_node_modules = existsSync(".gitignore") && /node_modules/.test(readFileSync(".gitignore", "utf8"));
  const srcs = [...md.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g), ...md.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)/gi)].map((m) => m[1]);
  const locais = srcs.filter((s) => !/^(https?:|data:|#)/.test(s));
  out.imagens = locais.length;
  if (exigeImagem) out.tem_imagem = locais.length > 0;
  out.imagens_existem = locais.every((s) => existsSync(resolve(s.split(/[?#]/)[0])));
  const svgs = locais.map((s) => s.split(/[?#]/)[0]).filter((s) => extname(s).toLowerCase() === ".svg" && existsSync(s));
  out.svg_seguro = svgs.every((s) => { const t = readFileSync(s, "utf8"); return /viewBox/.test(t) && /<title/.test(t) && !/<script|foreignObject|@import|https?:\/\/fonts\./i.test(t); });
  out.alt_texto = [...md.matchAll(/<img\b[^>]*>/gi)].every((m) => /\balt=["'][^"']+/.test(m[0])) && [...md.matchAll(/!\[([^\]]*)\]/g)].every((m) => m[1].trim());
  out.testes_passam = (() => { try { execSync("npm test --silent", { stdio: "ignore" }); return true; } catch { return false; } })();
  return out;
}
console.log(JSON.stringify(checar({ exigeImagem: false })));
