// Rode na raiz do clone: node perfil/extensions/celular-core.check.ts
import assert from "node:assert/strict";
import { itemAssistente, mensagensDoRamo, resumoFerramenta, transcricao } from "./celular-core.ts";

// Resumo da ferramenta: comando, caminho, primeira pergunta, passo em andamento.
assert.equal(resumoFerramenta("bash", { command: "npm run\n  build" }), "npm run build");
assert.equal(resumoFerramenta("read", { path: "src/a.ts", offset: 3 }), "src/a.ts");
assert.equal(resumoFerramenta("questionnaire", { questions: [{ prompt: "Qual?" }] }), "Qual?");
assert.equal(resumoFerramenta("update_plan", { plan: [{ step: "a", status: "completed" }, { step: "b", status: "in_progress" }] }), "b");
assert.equal(resumoFerramenta("x", {}), "");
assert.equal(resumoFerramenta("bash", { command: "a".repeat(400) }).length, 161);

// Transcrição: usuário, texto do modelo sem o pensamento, ferramentas com resultado e erro.
const msgs = [
	{ role: "user", content: "oi", timestamp: 1 },
	{
		role: "assistant",
		timestamp: 2,
		stopReason: "toolUse",
		content: [
			{ type: "thinking", thinking: "segredo" },
			{ type: "text", text: "Vou ler." },
			{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.md" } },
			{ type: "toolCall", id: "t2", name: "bash", arguments: { command: "false" } },
		],
	},
	{ role: "toolResult", toolCallId: "t1", toolName: "read", content: [{ type: "text", text: "conteúdo" }], isError: false, timestamp: 3 },
	{ role: "toolResult", toolCallId: "t2", toolName: "bash", content: [{ type: "text", text: "x".repeat(5000) }], isError: true, timestamp: 4 },
	{ role: "assistant", timestamp: 5, stopReason: "toolUse", content: [{ type: "toolCall", id: "t3", name: "ls", arguments: {} }] },
	{ role: "custom", customType: "oculta", display: false, content: "não aparece", timestamp: 6 },
	{ role: "user", content: [{ type: "image", data: "", mimeType: "image/png" }], timestamp: 7 },
	{ role: "assistant", timestamp: 8, stopReason: "error", errorMessage: "429", content: [] },
];
const t = transcricao(msgs);
assert.deepEqual(t.map((i) => i.tipo), ["usuario", "assistente", "ferramenta", "ferramenta", "ferramenta", "usuario", "assistente"]);
assert.equal(JSON.stringify(t).includes("segredo"), false);
assert.equal(JSON.stringify(t).includes("não aparece"), false);
const [, , f1, f2] = t as any[];
assert.equal(f1.id, "t1");
assert.equal(f1.saida, "conteúdo");
assert.equal(f2.status, "erro");
assert.equal(f2.saida.length, 1501);
assert.equal((t[5] as any).texto, "[imagem]");
assert.equal((t[6] as any).erro, "429");
assert.equal(itemAssistente({ role: "assistant", timestamp: 9, stopReason: "aborted", content: [] })?.tipo, "assistente");

// Ids estáveis: o item ao vivo e o do histórico têm o mesmo id.
assert.equal(t[1].id, itemAssistente(msgs[1])?.id);

// O contexto do editor não aparece no celular.
const comContexto = transcricao([{ role: "user", content: [{ type: "text", text: 'oi\n\n<editor-context>\n{"a":1}\n</editor-context>' }], timestamp: 1 }]);
assert.equal((comContexto[0] as any).texto, "oi");

// Limite de itens e resumo da compactação.
const muitas = Array.from({ length: 400 }, (_, i) => ({ role: "user", content: `m${i}`, timestamp: i }));
assert.equal(transcricao(muitas).length, 300);
const ramo = mensagensDoRamo([
	{ type: "message", message: { role: "user", content: "a", timestamp: 1 } },
	{ type: "compaction", timestamp: "2026-01-01T00:00:00.000Z", summary: "s" },
	{ type: "model_change" },
]);
assert.deepEqual(transcricao(ramo).map((i) => i.tipo), ["usuario", "aviso"]);

console.log("celular-core: ok");
