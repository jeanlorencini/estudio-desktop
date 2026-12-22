// Rode: node <perfil>\extensions\memoria.check.ts
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { currentBlock, indexLines, memoryBlock, readConfig, SUMMARY_MAX } from "./memoria-core.ts";
import { configPath, wire } from "./memoria.ts";

const index = [
	"# Memory Index",
	"## Projetos",
	"- [[projetos/recortavideo|RecortaVideo]]: ferramenta para recortar trechos de vídeos do YouTube",
	"- [[projetos/portfolio/AGENTS|Portfólio por área]]",
	"- [[pessoal/ambiente-windows|Ambiente Windows]]: configuração local",
	"- [[pessoal/saude|Saúde]]: privado",
	"- [[pessoas/fulano|Fulano]]: privado",
	"- [[../fora|Fora]]: não pode",
	"- [[C:/x/y|Absoluto]]: não pode",
	`- [[projetos/longo|Longo]]: ${"x".repeat(SUMMARY_MAX + 40)}`,
	"texto solto",
].join("\r\n");

// Só as pastas permitidas, sem sair do vault, no formato `caminho: resumo`.
const lines = indexLines(index, ["projetos", "pessoal/ambiente-windows"]);
assert.deepEqual(lines.slice(0, 3), [
	"projetos/recortavideo: RecortaVideo. ferramenta para recortar trechos de vídeos do YouTube",
	"projetos/portfolio/AGENTS: Portfólio por área",
	"pessoal/ambiente-windows: Ambiente Windows. configuração local",
]);
assert.equal(lines.length, 4);
assert.ok(lines[3].endsWith(`${"x".repeat(SUMMARY_MAX)}…`));
assert.ok(!lines.some((l) => /saude|fulano|fora|Absoluto/.test(l)));
// Sem lista de pastas, entram todas as linhas válidas (as que saem do vault continuam fora).
assert.equal(indexLines(index).length, 6);

const dir = mkdtempSync(join(tmpdir(), "memoria-"));
try {
	mkdirSync(join(dir, "vault", "memoria"), { recursive: true });
	const indice = join(dir, "vault", "memoria", "MEMORY.md");
	writeFileSync(indice, index);
	const cfg = join(dir, "memoria.json");

	// Sem configuração, configuração inválida ou índice ausente: nada, sem erro.
	assert.equal(currentBlock(cfg), undefined);
	writeFileSync(cfg, "{ quebrado");
	assert.equal(readConfig(cfg), undefined);
	writeFileSync(cfg, JSON.stringify({ indice: "relativo/MEMORY.md" }));
	assert.equal(readConfig(cfg), undefined);
	writeFileSync(cfg, JSON.stringify({ indice: join(dir, "nao-existe.md") }));
	assert.equal(currentBlock(cfg), undefined);

	writeFileSync(cfg, JSON.stringify({ indice, pastas: ["projetos"], gravacao: "On /passagem, save durable facts." }));
	const block = currentBlock(cfg)!;
	assert.match(block.text, new RegExp(`vault at ${join(dir, "vault").replaceAll("\\", "\\\\")}\\.`));
	assert.match(block.text, /<memory_index>\nprojetos\/recortavideo: /);
	assert.match(block.text, /The one time you do write to it: On \/passagem, save durable facts\./);
	assert.ok(!block.text.includes("ambiente-windows"));
	assert.equal(memoryBlock({ indice, pastas: ["nada"] }, index), undefined);
	assert.match(memoryBlock({ indice }, index)!.text, /Do not write to the vault\.\n/);

	// Ligação com o Pi: uma vez por conversa; de novo após compactação e quando o índice muda.
	const handlers: Record<string, Function> = {};
	wire({ on: (n: string, f: Function) => (handlers[n] = f) }, () => cfg);
	const send = (messageType = "user") => handlers.before_agent_start({ messageType }, {});
	assert.equal(send("extension"), undefined);
	const first = send();
	assert.equal(first.message.customType, "memoria");
	assert.equal(first.message.display, false);
	assert.equal(first.message.content, block.text);
	assert.equal(send(), undefined);
	handlers.session_compact();
	assert.ok(send());
	assert.equal(send(), undefined);
	writeFileSync(indice, `${index}\r\n- [[projetos/novo|Novo]]: nota nova`);
	assert.match(send().message.content, /projetos\/novo: Novo\. nota nova/);
	handlers.session_start();
	assert.ok(send());

	assert.equal(configPath({ ESTUDIO_MEMORIA_CONFIG: "X:\\t.json" }), "X:\\t.json");
	assert.equal(configPath({ ESTUDIO: "X:\\perfil" }), join("X:\\perfil", "memoria.json"));
} finally {
	rmSync(dir, { recursive: true, force: true });
}
console.log("memoria: ok");
