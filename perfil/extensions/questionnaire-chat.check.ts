// Rode na raiz do clone: node perfil/extensions/questionnaire-chat.check.ts
import assert from "node:assert/strict";
import { askInChat, CHAT_MARK, readAnswers } from "./questionnaire-chat.ts";

const questions = [
	{ id: "cor", label: "Cor", prompt: "Qual cor?", options: [{ value: "a", label: "Azul" }, { value: "v", label: "Verde" }], allowOther: true },
	{ id: "tam", label: "Tam", prompt: "Tamanho?", options: [{ value: "p", label: "P" }], allowOther: false },
];

// Respostas: opção pelo número, texto livre só onde é permitido, lixo ignorado.
assert.deepEqual(readAnswers(questions, [{ id: "cor", text: " roxo " }, { id: "tam", index: 1 }]), [
	{ id: "cor", value: "roxo", label: "roxo", wasCustom: true },
	{ id: "tam", value: "p", label: "P", wasCustom: false, index: 1 },
]);
assert.deepEqual(readAnswers(questions, [{ id: "tam", text: "G" }, { id: "x", index: 1 }, null]), []);
assert.deepEqual(readAnswers(questions, "nada"), []);

function fakePi() {
	const emitted: any[] = [];
	return { pi: { events: { emit: (_: string, data: unknown) => emitted.push(data) } } as any, emitted };
}

// Chat responde: o diálogo leva a marca e as perguntas.
{
	const { pi } = fakePi();
	let seen: any;
	const ctx = { ui: { input: async (title: string, placeholder: string) => ((seen = { title, placeholder }), JSON.stringify([{ id: "cor", index: 2 }, { id: "tam", index: 1 }])) } } as any;
	const r = await askInChat(pi, ctx, "call_1", questions, undefined);
	assert.equal(seen.title, CHAT_MARK);
	assert.equal(JSON.parse(seen.placeholder).id, "call_1");
	assert.equal(r.cancelled, false);
	assert.deepEqual(r.answers.map((a) => a.label), ["Verde", "P"]);
}

// Fechar o cartão cancela.
{
	const { pi } = fakePi();
	const ctx = { ui: { input: async () => undefined } } as any;
	assert.equal((await askInChat(pi, ctx, "c", questions, undefined)).cancelled, true);
}

// O celular responde primeiro: o diálogo do chat é fechado pelo sinal e vale a resposta do celular.
{
	const { pi, emitted } = fakePi();
	const ctx = {
		ui: {
			input: (_t: string, _p: string, opts: { signal: AbortSignal }) =>
				new Promise((res) => opts.signal.addEventListener("abort", () => res(undefined))),
		},
	} as any;
	const p = askInChat(pi, ctx, "c", questions, undefined);
	emitted[0].responder([{ id: "cor", index: 1 }]); // incompleto: continua esperando
	emitted[0].responder([{ id: "cor", index: 1 }, { id: "tam", index: 1 }]);
	const r = await p;
	assert.equal(r.cancelled, false);
	assert.deepEqual(r.answers.map((a) => a.value), ["a", "p"]);
}

// A resposta parada (Esc) também fecha o diálogo.
{
	const { pi } = fakePi();
	const stop = new AbortController();
	const ctx = {
		ui: { input: (_t: string, _p: string, opts: { signal: AbortSignal }) => new Promise((res) => opts.signal.addEventListener("abort", () => res(undefined))) },
	} as any;
	const p = askInChat(pi, ctx, "c", questions, stop.signal);
	stop.abort();
	assert.equal((await p).cancelled, true);
}

console.log("questionnaire-chat ok");
