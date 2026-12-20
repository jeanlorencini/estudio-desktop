// Rode: node C:\Users\voce\.pi-estudio\extensions\compactar-pausa.check.ts
import assert from "node:assert/strict";
import { FOCUS_MAX_CHARS, focusInstructions, lastAssistantAt, MIN_TOKENS, PAUSE_MS, shouldCompactAfterPause } from "./compactar-pausa-core.ts";
import { wire } from "./compactar-pausa.ts";

const now = Date.parse("2026-12-11T15:00:00.000Z");
const ago = (min: number) => now - min * 60_000;
const assistant = (ms: number) => ({ type: "message", timestamp: new Date(ms).toISOString(), message: { role: "assistant", timestamp: ms } });
const user = (ms: number) => ({ type: "message", timestamp: new Date(ms).toISOString(), message: { role: "user", timestamp: ms } });

// Hora da última resposta: a do modelo, não a do usuário; sem resposta, nada.
assert.equal(lastAssistantAt([assistant(ago(90)), user(ago(80))]), ago(90));
assert.equal(lastAssistantAt([user(ago(5))]), undefined);
assert.equal(lastAssistantAt([{ type: "message", timestamp: new Date(ago(70)).toISOString(), message: { role: "assistant" } }]), ago(70));
// Logo depois de uma compactação, não há o que compactar de novo.
assert.equal(lastAssistantAt([assistant(ago(90)), { type: "compaction", timestamp: new Date(ago(85)).toISOString() }]), undefined);

// Só com o cache já expirado (mais de 1 h) e contexto acima de 150 mil.
assert.equal(PAUSE_MS, 60 * 60_000);
assert.equal(MIN_TOKENS, 150_000);
assert.equal(shouldCompactAfterPause(now, ago(61), 200_000), true);
assert.equal(shouldCompactAfterPause(now, ago(59), 200_000), false); // cache ainda vivo
assert.equal(shouldCompactAfterPause(now, ago(61), 150_000), false);
assert.equal(shouldCompactAfterPause(now, ago(61), 150_001), true);
assert.equal(shouldCompactAfterPause(now, undefined, 900_000), false);
assert.equal(shouldCompactAfterPause(now, ago(61), undefined), false);

// Ligação com o Pi: compacta antes da mensagem e espera terminar; não age em mensagem enfileirada,
// em mensagem de extensão nem quando não precisa.
function fakePi() {
	const handlers: Record<string, Function> = {};
	return { on: (name: string, fn: Function) => (handlers[name] = fn), handlers };
}
function fakeCtx(entries: any[], tokens: number | null, fail = false) {
	const log: string[] = [];
	const instructions: unknown[] = [];
	return {
		log,
		instructions,
		sessionManager: { getBranch: () => entries },
		getContextUsage: () => (tokens === null ? undefined : { tokens }),
		compact: (o: any) => {
			log.push("compact");
			instructions.push(o.customInstructions);
			setTimeout(() => (fail ? o.onError(new Error("x")) : o.onComplete({})), 5);
		},
		ui: { notify: (msg: string) => log.push(`notify:${msg}`) },
	};
}
const pi = fakePi();
wire(pi, () => now);
const input = pi.handlers.input;
const old = [user(ago(100)), assistant(ago(90))];

let ctx = fakeCtx(old, 300_000);
let r = await input({ text: "oi", source: "interactive" }, ctx);
assert.equal(r?.action ?? "continue", "continue");
assert.equal(ctx.log[0], "compact");
assert.match(ctx.log.at(-1)!, /^notify:.*pausa/);

ctx = fakeCtx(old, 300_000, true); // falha na compactação: a mensagem segue mesmo assim
r = await input({ text: "oi", source: "interactive" }, ctx);
assert.equal(r?.action ?? "continue", "continue");
assert.equal(ctx.log[0], "compact");

for (const [ev, c] of [
	[{ text: "oi", source: "interactive", streamingBehavior: "followUp" }, fakeCtx(old, 300_000)],
	[{ text: "oi", source: "extension" }, fakeCtx(old, 300_000)],
	[{ text: "oi", source: "interactive" }, fakeCtx(old, 100_000)],
	[{ text: "oi", source: "interactive" }, fakeCtx([user(ago(30)), assistant(ago(20))], 300_000)],
	[{ text: "oi", source: "interactive" }, fakeCtx(old, null)],
] as const) {
	await input(ev, c);
	assert.deepEqual((c as any).log, [], JSON.stringify(ev));
}
// Foco do resumo: a mensagem que está chegando entra nas instruções; vazio ou só um comando, não.
assert.equal(focusInstructions(""), undefined);
assert.equal(focusInstructions("   "), undefined);
assert.equal(focusInstructions("/compact"), undefined);
assert.equal(focusInstructions(undefined), undefined);
assert.match(focusInstructions("agora corrija o aviso em bar.ts")!, /<next_user_message>\nagora corrija o aviso em bar\.ts\n<\/next_user_message>/);
assert.match(focusInstructions("/prove a tela de login")!, /\/prove a tela de login/);
const long = focusInstructions("x".repeat(FOCUS_MAX_CHARS + 500))!;
assert.ok(long.includes("x".repeat(FOCUS_MAX_CHARS) + "…") && !long.includes("x".repeat(FOCUS_MAX_CHARS + 1)));

ctx = fakeCtx(old, 300_000);
await input({ text: "agora corrija o aviso em bar.ts", source: "interactive" }, ctx);
assert.match(String(ctx.instructions[0]), /corrija o aviso em bar\.ts/);
ctx = fakeCtx(old, 300_000); // sem texto: compacta no formato padrão, sem a chave
await input({ text: "", source: "interactive" }, ctx);
assert.deepEqual(ctx.instructions, [undefined]);

console.log("compactar-pausa: ok");
