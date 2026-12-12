// Rode: node C:\Users\voce\.pi-estudio\extensions\pesquisa-web.check.ts
import assert from "node:assert/strict";
import { buildRequest, DEFAULT_MODEL, endpoint, EXA_MCP, formatAnswer, hasCliproxy, JINA, makeTool, MAX_FETCHES, MAX_SEARCHES, MAX_TOOL_CHARS } from "./pesquisa-web-core.ts";

// Pedido padrão: busca pela Exa e leitura pelo Jina, rodadas aqui (ferramentas do cliente, com os mesmos limites).
const exaReq: any = buildRequest("Qual a versão do Tauri?", DEFAULT_MODEL);
assert.deepEqual(exaReq.tools.map((t: any) => [t.name, t.type, Object.keys(t.input_schema.properties)]), [["search", undefined, ["query"]], ["read", undefined, ["url"]]]);
// Reserva: busca e leitura do servidor da Anthropic, com limites, pergunta como mensagem.
const req = buildRequest("Qual a versão do Tauri?", DEFAULT_MODEL, "anthropic");
assert.equal(req.model, "claude-opus-5-5");
assert.deepEqual([req.thinking, req.output_config], [{ type: "adaptive" }, { effort: "medium" }]);
assert.deepEqual(req.tools.map((t: any) => [t.type, t.name, t.max_uses]), [
	["web_search_20250305", "web_search", MAX_SEARCHES],
	["web_fetch_20250910", "web_fetch", MAX_FETCHES],
]);
assert.equal(req.messages[0].content, "Qual a versão do Tauri?");
assert.match(req.system, /source/i);
assert.equal(endpoint("http://127.0.0.1:8317/v1"), "http://127.0.0.1:8317/v1/messages");
assert.equal(endpoint("http://127.0.0.1:8317/v1/"), "http://127.0.0.1:8317/v1/messages");
assert.equal(endpoint("https://api.anthropic.com"), "https://api.anthropic.com/v1/messages");

// Resposta: junta o texto, lista as fontes citadas e consultadas sem repetir e conta as buscas.
const resp = {
	content: [
		{ type: "server_tool_use", name: "web_search", input: { query: "tauri release" } },
		{ type: "web_search_tool_result", content: [{ type: "web_search_result", title: "Blog", url: "https://v2.tauri.app/blog/" }, { type: "web_search_result", title: "Notas", url: "https://v2.tauri.app/release/" }] },
		{ type: "text", text: "A versão é a 2.13.0", citations: [{ type: "web_search_result_location", url: "https://v2.tauri.app/release/", title: "Notas" }] },
		{ type: "text", text: ", de novembro." },
	],
	usage: { server_tool_use: { web_search_requests: 1, web_fetch_requests: 0 } },
};
const out = formatAnswer(resp);
assert.match(out.text, /^A versão é a 2\.13\.0, de novembro\./);
assert.match(out.text, /Sources:\n- Notas — https:\/\/v2\.tauri\.app\/release\/\n- Blog — https:\/\/v2\.tauri\.app\/blog\//);
assert.equal(out.text.match(/v2\.tauri\.app\/release\//g)!.length, 1);
assert.deepEqual(out.queries, ["tauri release"]);
// Busca que falhou no servidor vira aviso, não resposta vazia.
assert.match(formatAnswer({ content: [{ type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } }] }).text, /No answer.*max_uses_exceeded/);

// Ferramenta: usa a autenticação do provedor cliproxy, repassa o sinal e devolve erro legível.
let sent: any;
const tool: any = makeTool(async (url: string, init: any) => {
	sent = { url, init };
	return new Response(JSON.stringify(resp), { status: 200 });
}, {});
assert.equal(tool.name, "web_search");
assert.ok(tool.promptGuidelines.every((g: string) => g.includes("web_search")));
// Formatos reais do Pi 1.8.0: getProviderAuth -> { auth: { apiKey }, source }; getProvider -> { baseUrl, ... }.
const ctx = {
	modelRegistry: {
		getProviderAuth: async (id: string) => (id === "cliproxy" ? { auth: { apiKey: "k" }, source: "stored credential" } : undefined),
		getProvider: (id: string) => (id === "cliproxy" ? { baseUrl: "http://127.0.0.1:8317/v1" } : undefined),
	},
};
const onlyModel = { modelRegistry: { getProviderAuth: ctx.modelRegistry.getProviderAuth, find: () => ({ baseUrl: "http://127.0.0.1:8317" }) } };
const r = await tool.execute("1", { query: "Qual a versão do Tauri?" }, undefined, undefined, ctx);
assert.equal(sent.url, "http://127.0.0.1:8317/v1/messages");
assert.equal(sent.init.headers["x-api-key"], "k");
assert.match(r.content[0].text, /2\.13\.0/);
await tool.execute("1b", { query: "Qual a versão do Tauri?" }, undefined, undefined, onlyModel);
assert.equal(sent.url, "http://127.0.0.1:8317/v1/messages");

const failing: any = makeTool(async () => new Response('{"error":"quota"}', { status: 429 }), {});
await assert.rejects(failing.execute("2", { query: "x" }, undefined, undefined, ctx), /web_search failed \(HTTP 429\)/);
const noAuth = { modelRegistry: { getProviderAuth: async () => undefined, getProvider: ctx.modelRegistry.getProvider } };
await assert.rejects(failing.execute("3", { query: "x" }, undefined, undefined, noAuth), /cliproxy/);
assert.equal(r.details.backend, "exa");
// Limite de saída folgado: o modelo da pesquisa também pensa, e 2048 tokens cortavam a resposta.
assert.ok(buildRequest("x", DEFAULT_MODEL).max_tokens >= 8000);
// Resposta cortada no limite vem com aviso.
assert.match(formatAnswer({ stop_reason: "max_tokens", content: [{ type: "text", text: "Parte" }] }).text, /^Parte\n\n\(The answer was cut short/);
// pause_turn: a API pausou a busca; reenvia com o que já veio até terminar (no máximo 3 rodadas).
const rounds: any[] = [];
const paused: any = makeTool(async (_u: string, init: any) => {
	const body = JSON.parse(init.body);
	rounds.push(body.messages.length);
	const done = rounds.length === 2;
	return new Response(JSON.stringify({ stop_reason: done ? "end_turn" : "pause_turn", content: done ? [{ type: "text", text: "Fim" }] : [{ type: "server_tool_use", name: "web_search", input: { query: "q" } }] }), { status: 200 });
}, {});
const pr = await paused.execute("4", { query: "x" }, undefined, undefined, ctx);
assert.deepEqual(rounds, [1, 2]);
assert.match(pr.content[0].text, /^Fim/);
assert.deepEqual(pr.details.queries, ["q"]); // a busca da primeira rodada não se perde
// Sem credencial do cliproxy (ou com erro ao resolver), a ferramenta é desligada na sessão.
assert.equal(await hasCliproxy(ctx.modelRegistry), true);
assert.equal(await hasCliproxy(noAuth.modelRegistry), false);
assert.equal(await hasCliproxy({ getProviderAuth: async () => { throw new Error("x"); } }), false);

// Busca pela Exa e leitura pelo Jina: um servidor falso por endereço.
const EXA_HIT = "Title: tauri\nURL: https://crates.io/crates/tauri\nPublished: N/A\nAuthor: N/A\nHighlights:\nStable: 2.13.0";
function fake(model: any[], opts: { exaStatus?: number; jina?: string } = {}) {
	const calls = { model: [] as any[], exa: [] as any[], jina: [] as string[] };
	const doFetch = async (url: string, init: any) => {
		if (url === EXA_MCP) {
			const b = JSON.parse(init.body);
			calls.exa.push(b.params);
			if (opts.exaStatus) return new Response("Too many requests", { status: opts.exaStatus });
			const text = b.params.name === "web_fetch_exa" ? "Title: Página\nURL: https://ex.com/p\nTexto pela Exa" : EXA_HIT;
			return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }] } })}\n\n`, { status: 200 });
		}
		if (url.startsWith(JINA)) {
			calls.jina.push(url);
			return new Response(opts.jina ?? "Title: Crate tauri\nURL Source: https://crates.io/crates/tauri\nMarkdown Content:\nVersão 2.13.0, de 2026-11-28", { status: 200 });
		}
		const body = JSON.parse(init.body);
		calls.model.push(body);
		return new Response(JSON.stringify(model[calls.model.length - 1]), { status: 200 });
	};
	return { calls, tool: makeTool(doFetch, {}) as any };
}
const use = (id: string, name: string, input: any) => ({ type: "tool_use", id, name, input });
const answer = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });

// Busca, leitura e resposta: os resultados voltam ao modelo da pesquisa, e só a resposta com as fontes volta à conversa.
{
	const { calls, tool: t } = fake([
		{ stop_reason: "tool_use", content: [{ type: "thinking", thinking: "", signature: "s" }, use("u1", "search", { query: "tauri crate" })] },
		{ stop_reason: "tool_use", content: [use("u2", "read", { url: "https://crates.io/crates/tauri" })] },
		answer("A versão estável é a 2.13.0 (https://crates.io/crates/tauri)."),
	]);
	const res = await t.execute("5", { query: "Versão do tauri?" }, undefined, undefined, ctx);
	assert.deepEqual(calls.exa[0], { name: "web_search_exa", arguments: { query: "tauri crate", objective: "tauri crate", numResults: 5 } });
	assert.equal(calls.jina[0], `${JINA}https://crates.io/crates/tauri`);
	const second = calls.model[1].messages;
	assert.deepEqual(second.map((m: any) => m.role), ["user", "assistant", "user"]);
	assert.equal(second[1].content[0].type, "thinking"); // o raciocínio volta intacto, como a API exige
	assert.equal(second[2].content[0].tool_use_id, "u1");
	assert.match(second[2].content[0].content, /2\.13\.0/);
	assert.equal(calls.model[2].messages.length, 5);
	assert.match(res.content[0].text, /^A versão estável é a 2\.13\.0/);
	assert.match(res.content[0].text, /Sources:\n- tauri — https:\/\/crates\.io\/crates\/tauri$/);
	assert.deepEqual(res.details, { queries: ["tauri crate", "fetch https://crates.io/crates/tauri"], backend: "exa" });
}

// Página de verificação anti-robô no Jina: lê pela Exa. Endereço que não é http(s) vira erro sem rede.
{
	const { calls, tool: t } = fake([
		{ stop_reason: "tool_use", content: [use("r1", "read", { url: "https://ex.com/p" }), use("r2", "read", { url: "file:///C:/x" })] },
		answer("Texto lido."),
	], { jina: "Title: Just a moment...\n## Performing security verification\nWarning: Target URL returned error 403: Forbidden" });
	await t.execute("6", { query: "Leia https://ex.com/p" }, undefined, undefined, ctx);
	assert.deepEqual(calls.exa.map((p: any) => p.name), ["web_fetch_exa"]);
	const results = calls.model[1].messages[2].content;
	assert.match(results[0].content, /Texto pela Exa/);
	assert.equal(results[1].is_error, true);
	assert.equal(calls.jina.length, 1);
}
// Página sem título no Jina (uma API JSON): a fonte usa o endereço, não a linha seguinte.
{
	const { tool: t } = fake([{ stop_reason: "tool_use", content: [use("j", "read", { url: "https://ex.com/api" })] }, answer("Ok.")], { jina: "Title: \nURL Source: https://ex.com/api\nMarkdown Content:\n{}" });
	const res = await t.execute("6b", { query: "x" }, undefined, undefined, ctx);
	assert.match(res.content[0].text, /Sources:\n- https:\/\/ex\.com\/api — https:\/\/ex\.com\/api$/);
}

// Limite: a sexta busca não chega à Exa e o modelo é avisado. Saída grande é cortada.
{
	const many = Array.from({ length: MAX_SEARCHES + 1 }, (_, i) => use(`s${i}`, "search", { query: `q${i}` }));
	const { calls, tool: t } = fake([{ stop_reason: "tool_use", content: many }, answer("Ok.")], { jina: "x".repeat(MAX_TOOL_CHARS * 2) });
	await t.execute("7", { query: "x" }, undefined, undefined, ctx);
	assert.equal(calls.exa.length, MAX_SEARCHES);
	const results = calls.model[1].messages[2].content;
	assert.equal(results.at(-1).is_error, true);
	assert.match(results.at(-1).content, /limit/i);
	const { calls: c2, tool: t2 } = fake([{ stop_reason: "tool_use", content: [use("b", "read", { url: "https://ex.com/big" })] }, answer("Ok.")], { jina: "x".repeat(MAX_TOOL_CHARS * 2) });
	await t2.execute("8", { query: "x" }, undefined, undefined, ctx);
	assert.ok(c2.model[1].messages[2].content[0].content.length <= MAX_TOOL_CHARS + 200);
	assert.equal(MAX_FETCHES, 3);
}

// Exa fora do ar ou no limite gratuito (429): a pergunta é refeita pela busca da Anthropic, e o motivo fica nos detalhes.
{
	const { calls, tool: t } = fake([{ stop_reason: "tool_use", content: [use("e", "search", { query: "q" })] }, resp], { exaStatus: 429 });
	const res = await t.execute("9", { query: "Qual a versão do Tauri?" }, undefined, undefined, ctx);
	assert.equal(calls.model[1].tools[0].type, "web_search_20250305");
	assert.equal(calls.model[1].messages.length, 1);
	assert.match(res.content[0].text, /2\.13\.0/);
	assert.equal(res.details.backend, "anthropic");
	assert.match(res.details.fallback, /429/);
}

// ESTUDIO_PESQUISA_BUSCA=anthropic força a busca da Anthropic.
{
	process.env.ESTUDIO_PESQUISA_BUSCA = "anthropic";
	const { calls, tool: t } = fake([resp]);
	await t.execute("10", { query: "x" }, undefined, undefined, ctx);
	delete process.env.ESTUDIO_PESQUISA_BUSCA;
	assert.equal(calls.model[0].tools[0].type, "web_search_20250305");
	assert.equal(calls.exa.length, 0);
}
console.log("pesquisa-web: ok");
