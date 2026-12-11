// Rode na raiz do clone: node perfil/extensions/sessao-paralela.check.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activeOthers, parallelNotice, sessionStart } from "./sessao-paralela-core.ts";
import { wire } from "./sessao-paralela.ts";

const dir = mkdtempSync(join(tmpdir(), "sessoes-"));
const now = Date.parse("2026-12-11T15:00:00.000Z");
const put = (name: string, minutesAgo: number) => {
	const file = join(dir, name);
	writeFileSync(file, "{}\n");
	const t = new Date(now - minutesAgo * 60_000);
	utimesSync(file, t, t);
	return file;
};
const hhmm = (ms: number) => {
	const d = new Date(ms);
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
try {
	const own = put("2026-12-11T14-50-00-000Z_eu.jsonl", 0);
	put("2026-12-11T14-20-00-000Z_outra.jsonl", 3); // ativa: escrita há 3 min
	put("2026-12-11T09-00-00-000Z_velha.jsonl", 25); // parada há 25 min
	put("notas.txt", 0); // não é sessão

	// Início da sessão: o carimbo UTC do nome; sem carimbo ou muito antigo, a última escrita.
	assert.equal(sessionStart("2026-12-11T14-20-00-000Z_outra.jsonl", now - 3 * 60_000, now), Date.parse("2026-12-11T14:20:00.000Z"));
	assert.equal(sessionStart("sem-carimbo.jsonl", now - 60_000, now), now - 60_000);
	assert.equal(sessionStart("2026-12-01T10-00-00-000Z_antiga.jsonl", now - 60_000, now), now - 60_000);

	// Só as outras sessões .jsonl escritas nos últimos 10 min; a própria fica de fora.
	const active = activeOthers(dir, own, now);
	assert.deepEqual(active.map((s) => s.name), ["2026-12-11T14-20-00-000Z_outra.jsonl"]);
	assert.deepEqual(activeOthers(join(dir, "nao-existe"), own, now), []);

	// Uma linha por sessão ativa detectada, não em toda mensagem.
	const notified = new Set<string>();
	const first = parallelNotice(active, notified);
	assert.equal(first, `Outra sessão está ativa neste projeto desde ${hhmm(Date.parse("2026-12-11T14:20:00.000Z"))}. Antes de sobrescrever um arquivo, confira se ele mudou desde que você o leu.`);
	assert.equal(parallelNotice(active, notified), null);
	put("2026-12-11T14-55-00-000Z_nova.jsonl", 1);
	const second = parallelNotice(activeOthers(dir, own, now), notified);
	assert.match(second!, new RegExp(`desde ${hhmm(Date.parse("2026-12-11T14:55:00.000Z"))}\\.`));
	assert.equal(parallelNotice(activeOthers(dir, own, now), notified), null);

	// Pela extensão: mensagem oculta só para o modelo, uma vez; sem arquivo de sessão (subagente), nada.
	const handlers = new Map<string, (event: any, ctx: any) => any>();
	wire({ on: (name: string, fn: any) => handlers.set(name, fn) }, () => now);
	const ctx = (file?: string) => ({ sessionManager: { getSessionDir: () => dir, getSessionFile: () => file } });
	const run = (c: any, messageType = "user") => handlers.get("before_agent_start")!({ messageType, prompt: "x" }, c);
	handlers.get("session_start")!({}, ctx(own));
	const injected = run(ctx(own));
	assert.equal(injected.message.customType, "sessao-paralela");
	assert.equal(injected.message.display, false);
	assert.match(injected.message.content, /^Outra sessão está ativa neste projeto desde \d\d:\d\d\./);
	assert.equal(run(ctx(own)), undefined);
	assert.equal(run(ctx(undefined)), undefined);
	handlers.get("session_start")!({}, ctx(own));
	assert.equal(run(ctx(own), "custom"), undefined);
	assert.ok(run(ctx(own)));
	console.log("sessao-paralela: ok");
} finally {
	rmSync(dir, { recursive: true, force: true });
}
