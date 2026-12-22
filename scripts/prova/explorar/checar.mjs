// uso (na pasta da execução): node checar.mjs <E1|E2> <final.txt>
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
const [tarefa, final] = process.argv.slice(2);
const ler = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
const mudados = execSync("git status --porcelain", { encoding: "utf8" }).split("\n").filter((l) => l && !l.includes(".codegraph")).map((l) => l.slice(3));
let r;
if (tarefa === "E1") {
  const t = ler(final);
  r = { constante: /IDLE_MS/.test(t), arquivo: /main\.js/.test(t), tempo: /10\s*min|dez minutos|10 \* 60/.test(t),
        impede: /ativa|à vista|active/i.test(t) && /ocupad|busy/i.test(t), limite: /MAX_UNUSED|uma (só |única )?(aba |unidade )?(de fundo )?ociosa|no máximo (1|uma)/i.test(t), sem_mudanca: mudados.length === 0 };
} else {
  const main = ler("src/main.js");
  r = { codigo: /let IDLE_MS = 20 \* 60_000/.test(main), comentario: !/Parada por 10 min/.test(main),
        abas: !/parada há \*\*10 min\*\*/.test(ler("docs/ABAS.md")), chats: !/parada há 10 min/.test(ler("docs/CHATS.md")), relatorio: !/parada há 10 min/.test(ler("RELATORIO.md")),
        intacto_celular: /from_secs\(10 \* 60\)/.test(ler("src-tauri/src/celular.rs")) && /10 \* 60_000/.test(ler("src/celular-pc.js")) && /vale 10 minutos/.test(ler("docs/CELULAR.md")),
        intacto_paralela: /ACTIVE_MS = 10 \* 60_000/.test(ler("perfil/extensions/sessao-paralela-core.ts")) };
}
console.log(JSON.stringify({ ...r, arquivos_mudados: mudados.length }));
