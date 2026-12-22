// Rode: node %USERPROFILE%\.pi-estudio\extensions\pesquisa-web.check.ts
import assert from "node:assert/strict";
import { bridgeBlocked, buildRequest, DEFAULT_MODEL, endpoint, EXA_MCP, formatAnswer, hasCliproxy, JINA, makeTool, MAX_FETCHES, MAX_PLATFORM, MAX_SEARCHES, MAX_TOOL_CHARS, platformArgs, reachAt, reachEnv, youtubeJsAt, youtubeJsFrom } from "./pesquisa-web-core.ts";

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
function fake(model: any[], opts: { exaStatus?: number; jina?: string; reach?: any; ytjs?: any } = {}) {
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
	return { calls, tool: makeTool(doFetch, {}, opts.reach, opts.ytjs) as any };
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

// YouTube e Reddit pelo Agent-Reach isolado: só aparecem quando ele está instalado.
assert.deepEqual(buildRequest("x", DEFAULT_MODEL).tools.map((t: any) => t.name), ["search", "read"]);
assert.deepEqual(buildRequest("x", DEFAULT_MODEL, "exa", true).tools.map((t: any) => t.name), ["search", "read", "youtube", "reddit"]);
assert.equal((makeTool(async () => new Response(""), {}) as any).description.includes("YouTube"), false);
assert.match((makeTool(async () => new Response(""), {}, { run: async () => "" }) as any).description, /YouTube.*Reddit/);
// Link do próprio site lê (legenda ou tópico com comentários); outro texto busca; nada vira opção de linha de comando.
assert.deepEqual(platformArgs("youtube", "https://www.youtube.com/watch?v=mR-iEDNCQDQ&t=3"), ["youtube", "subtitle", "https://www.youtube.com/watch?v=mR-iEDNCQDQ&t=3", "--lang", "en,en-orig"]);
assert.deepEqual(platformArgs("youtube", "https://youtu.be/abc", "pt-BR"), ["youtube", "subtitle", "https://youtu.be/abc", "--lang", "pt,pt-orig"]);
assert.deepEqual(platformArgs("youtube", "https://youtu.be/abc", "en; --exec calc"), ["youtube", "subtitle", "https://youtu.be/abc", "--lang", "en,en-orig"]);
assert.deepEqual(platformArgs("youtube", "--exec calc tauri updater"), ["youtube", "search", "exec calc tauri updater", "--limit", "5"]);
assert.deepEqual(platformArgs("reddit", "https://old.reddit.com/r/rust/comments/1b3ygcp/x/"), ["reddit", "read", "https://old.reddit.com/r/rust/comments/1b3ygcp/x/"]);
assert.deepEqual(platformArgs("reddit", "tauri vs electron"), ["reddit", "search", "tauri vs electron", "--limit", "5"]);
assert.deepEqual(platformArgs("reddit", "https://evil.example/reddit.com/r/x"), ["reddit", "search", "https://evil.example/reddit.com/r/x", "--limit", "5"]);
assert.equal(platformArgs("youtube", "  -- "), null);
// Ambiente: HOME e USERPROFILE na pasta isolada, sem o npm global do usuário no PATH (o OpenCLI antigo fica fora).
{
	const env = reachEnv("C:\\Users\\x\\.pi-estudio\\agent-reach", { PATH: "C:\\nvm4w\\nodejs;C:\\Users\\x\\AppData\\Roaming\\npm;C:\\Windows", APPDATA: "C:\\Users\\x\\AppData\\Roaming", USERPROFILE: "C:\\Users\\x" });
	assert.equal(env.HOME, "C:\\Users\\x\\.pi-estudio\\agent-reach\\home");
	assert.equal(env.USERPROFILE, env.HOME);
	assert.equal(env.PATH, "C:\\nvm4w\\nodejs;C:\\Windows");
	assert.equal(env.PYTHONIOENCODING, "utf-8");
}
// O texto da legenda ou do tópico volta ao modelo da pesquisa; o erro do Agent-Reach volta como erro, com a dica.
{
	const ran: string[][] = [];
	const reach = {
		launcher: "C:\\AR\\agent-reach.cmd",
		run: async (args: string[]) => {
			ran.push(args);
			if (args[0] === "reddit") return JSON.stringify({ ok: false, error: { code: "NEED_LOGIN", message: "reddit needs login", hint: "Run `agent-reach login reddit`." } });
			return JSON.stringify({ ok: true, items: [{ title: "Updater", url: "https://www.youtube.com/watch?v=v1", author: "Codegiz", published_at: "2026-05-16", text: "Generate a signing key pair.", raw: { huge: "x".repeat(5000) } }] });
		},
	};
	const { calls, tool: t } = fake([
		{ stop_reason: "tool_use", content: [use("y", "youtube", { target: "https://www.youtube.com/watch?v=v1" }), use("r", "reddit", { target: "https://www.reddit.com/r/a/comments/b/" })] },
		answer("O vídeo manda gerar as chaves (https://www.youtube.com/watch?v=v1)."),
	], { reach });
	const res = await t.execute("11", { query: "O que o vídeo diz?" }, undefined, undefined, ctx);
	assert.equal(ran[0][1], "subtitle");
	const [yt, rd] = calls.model[1].messages[2].content;
	assert.match(yt.content, /Updater[\s\S]*Codegiz[\s\S]*Generate a signing key pair\./);
	assert.equal(yt.content.includes("xxxxx"), false); // o campo raw não volta
	assert.equal(rd.is_error, true);
	assert.match(rd.content, /NEED_LOGIN[\s\S]*"C:\\AR\\agent-reach\.cmd" login reddit[\s\S]*BgDesk/);
	assert.match(res.content[0].text, /Sources:\n- Updater — https:\/\/www\.youtube\.com\/watch\?v=v1/);
	assert.deepEqual(res.details.queries, ["youtube https://www.youtube.com/watch?v=v1", "reddit https://www.reddit.com/r/a/comments/b/"]);
	// Limite próprio das plataformas; uma falha ao rodar o Agent-Reach vira erro da ferramenta, sem derrubar a pesquisa.
	const many = Array.from({ length: MAX_PLATFORM + 1 }, (_, i) => use(`p${i}`, "youtube", { target: `q${i}` }));
	const broken = { run: async () => { throw new Error("spawn ENOENT"); } };
	const { calls: c2, tool: t2 } = fake([{ stop_reason: "tool_use", content: many }, answer("Ok.")], { reach: broken });
	await t2.execute("12", { query: "x" }, undefined, undefined, ctx);
	const r2 = c2.model[1].messages[2].content;
	assert.match(r2[0].content, /ENOENT/);
	assert.match(r2.at(-1).content, /Limit reached/);
}
// Porta 19825 do OpenCLI: um daemon de fora da pasta isolada (o OpenCLI antigo, ligado ao Chrome do usuário) barra o Reddit.
{
	const dir = "C:\\Users\\x\\.pi-estudio\\agent-reach";
	assert.equal(bridgeBlocked("", dir), null);
	assert.equal(bridgeBlocked(`C:\\nvm4w\\node.EXE ${dir}\\home\\.agent-reach\\tools\\npm-global\\node_modules\\@jackwener\\opencli\\dist\\src\\daemon.js`, dir), null);
	assert.match(bridgeBlocked("C:\\nvm4w\\node.EXE C:\\Users\\x\\AppData\\Roaming\\npm\\node_modules\\@jackwener\\opencli\\dist\\src\\daemon.js", dir)!, /19825[\s\S]*another OpenCLI/);
	const seenExe: string[] = [];
	const spawn: any = (exe: string, _args: string[], _o: any, cb: any) => {
		seenExe.push(exe);
		if (exe.endsWith("powershell.exe")) return cb(null, "C:\\other\\opencli\\daemon.js\r\n");
		cb(null, JSON.stringify({ ok: true, items: [] }));
	};
	const r = reachAt(dir, spawn, () => true)!;
	await assert.rejects(r.run(["reddit", "read", "https://www.reddit.com/r/a/comments/b/"]), /another OpenCLI/);
	assert.equal(seenExe.some((e) => e.endsWith("agent-reach.exe")), false);
	seenExe.length = 0;
	await r.run(["youtube", "search", "x", "--limit", "5"]); // YouTube não usa o navegador: sem checagem
	assert.deepEqual(seenExe.map((e) => e.split("\\").at(-1)), ["agent-reach.exe"]);
}

// YouTube.js como reserva do YouTube: qualquer falha do Agent-Reach (429, outro erro, falha ao executar, nada devolvido)
// passa na hora para o YouTube.js, sem repetir o Agent-Reach. A fonte que respondeu fica no texto e em details.youtube.
{
	const VIDEO = "https://www.youtube.com/watch?v=mR-iEDNCQDQ";
	const SUB = { title: "Vídeo", url: VIDEO, author: "Canal", published_at: "May 16, 2026", text: "Texto da legenda." };
	const reachSays = (json: any) => {
		const ran: string[][] = [];
		return { ran, reach: { launcher: "C:\\AR\\agent-reach.cmd", run: async (args: string[]) => (ran.push(args), typeof json === "function" ? json() : JSON.stringify(json)) } };
	};
	const ytjsSays = (items: any[] | Error) => {
		const ran: any[] = [];
		const go = async (...a: any[]) => {
			ran.push(a);
			if (items instanceof Error) throw items;
			return items;
		};
		return { ran, ytjs: { subtitle: (url: string, lang: string) => go("subtitle", url, lang), search: (q: string) => go("search", q) } };
	};
	const ask = async (reach: any, ytjs: any, input: any = { target: VIDEO }) => {
		const { calls, tool: t } = fake([{ stop_reason: "tool_use", content: [use("y", "youtube", input)] }, answer(`Resumo (${VIDEO}).`)], { reach, ytjs });
		const t0 = Date.now();
		const res = await t.execute("yt", { query: "O que o vídeo diz?" }, undefined, undefined, ctx);
		return { res, result: calls.model[1].messages[2].content[0], ms: Date.now() - t0 };
	};
	const cases: [string, any, RegExp][] = [
		["429", { ok: false, error: { code: "RATE_LIMITED", message: "HTTP Error 429: Too Many Requests" } }, /429/],
		["outro erro", { ok: false, error: { code: "ERROR", message: "Video unavailable" } }, /Video unavailable/],
		["falha ao executar", () => { throw new Error("spawn ENOENT"); }, /ENOENT/],
		["nada devolvido", { ok: true, items: [] }, /no results/i],
		["legenda vazia", { ok: true, items: [{ ...SUB, text: "  " }] }, /no results/i],
		["sem JSON", "", /no JSON/i],
	];
	for (const [name, said, why] of cases) {
		const a = reachSays(typeof said === "string" ? () => said : said);
		const y = ytjsSays([SUB]);
		const { res, result, ms } = await ask(a.reach, y.ytjs);
		assert.equal(a.ran.length, 1, `${name}: o Agent-Reach não se repete`);
		assert.deepEqual(y.ran, [["subtitle", VIDEO, "en"]], name);
		assert.ok(ms < 1000, `${name}: sem espera (${ms} ms)`);
		assert.equal(result.is_error, undefined, name);
		assert.match(result.content, /^Source: YouTube\.js/, name);
		assert.match(result.content, /Title: Vídeo\nURL: https:\/\/www\.youtube\.com\/watch\?v=mR-iEDNCQDQ\nAuthor: Canal\nPublished: May 16, 2026\n\nTexto da legenda\./, name);
		assert.equal(res.details.youtube.length, 1, name);
		assert.equal(res.details.youtube[0].source, "youtube.js", name);
		assert.match(res.details.youtube[0].fallback, why, name);
		assert.match(res.content[0].text, /Sources:\n- Vídeo — https:\/\/www\.youtube\.com\/watch\?v=mR-iEDNCQDQ/, name);
	}
	// Busca: o mesmo vale quando o alvo não é um link; o idioma pedido chega à reserva.
	{
		const a = reachSays({ ok: false, error: { code: "RATE_LIMITED", message: "HTTP Error 429" } });
		const y = ytjsSays([{ title: "Achado", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", author: "Ch", published_at: "2 days ago", text: "desc" }]);
		const { result } = await ask(a.reach, y.ytjs, { target: "--tauri updater", lang: "pt-BR" });
		assert.deepEqual(a.ran[0], ["youtube", "search", "tauri updater", "--limit", "5"]);
		assert.deepEqual(y.ran, [["search", "tauri updater"]]);
		assert.match(result.content, /^Source: YouTube\.js[\s\S]*Title: Achado/);
		const b = reachSays({ ok: false, error: { code: "X", message: "x" } });
		const y2 = ytjsSays([SUB]);
		await ask(b.reach, y2.ytjs, { target: VIDEO, lang: "pt-BR" });
		assert.deepEqual(y2.ran, [["subtitle", VIDEO, "pt"]]);
	}
	// Agent-Reach respondeu: a reserva não é chamada, e a fonte é o Agent-Reach.
	{
		const a = reachSays({ ok: true, items: [SUB] });
		const y = ytjsSays(new Error("não deveria rodar"));
		const { res, result } = await ask(a.reach, y.ytjs);
		assert.equal(y.ran.length, 0);
		assert.match(result.content, /^Source: Agent-Reach\n/);
		assert.deepEqual(res.details.youtube, [{ target: VIDEO, source: "agent-reach" }]);
	}
	// As duas falham: erro com os dois motivos, e a pesquisa continua.
	{
		const a = reachSays({ ok: false, error: { code: "RATE_LIMITED", message: "HTTP Error 429" } });
		const y = ytjsSays(new Error("Sign in to confirm you're not a bot"));
		const { res, result } = await ask(a.reach, y.ytjs);
		assert.equal(result.is_error, true);
		assert.match(result.content, /Agent-Reach[\s\S]*429[\s\S]*YouTube\.js[\s\S]*not a bot/);
		assert.equal(res.details.youtube[0].source, "none");
		const e = ytjsSays([]);
		const { result: r2 } = await ask(reachSays({ ok: false, error: { code: "X", message: "x" } }).reach, e.ytjs);
		assert.equal(r2.is_error, true);
		assert.match(r2.content, /YouTube\.js: no results/i);
	}
	// YouTube.js ausente: o erro do Agent-Reach volta com o aviso; a pasta sem o pacote não vira reserva.
	{
		const a = reachSays({ ok: false, error: { code: "RATE_LIMITED", message: "HTTP Error 429" } });
		const { res, result } = await ask(a.reach, undefined);
		assert.equal(result.is_error, true);
		assert.match(result.content, /429[\s\S]*YouTube\.js is not installed/);
		assert.equal(res.details.youtube[0].source, "none");
		assert.equal(youtubeJsAt("C:\\x\\youtubejs", () => false, fetch), undefined);
		assert.ok(youtubeJsAt("C:\\x\\youtubejs", () => true, fetch));
	}
	// Só o YouTube.js instalado (sem uv, sem Agent-Reach): a ferramenta youtube aparece, a reddit não.
	{
		const y = ytjsSays([SUB]);
		assert.deepEqual(buildRequest("x", DEFAULT_MODEL, "exa", { youtube: true }).tools.map((t: any) => t.name), ["search", "read", "youtube"]);
		const only: any = makeTool(async () => new Response(""), {}, undefined, y.ytjs);
		assert.match(only.description, /YouTube/);
		assert.equal(only.description.includes("Reddit"), false);
		const { res, result, calls } = await (async () => {
			const { calls, tool: t } = fake([{ stop_reason: "tool_use", content: [use("y", "youtube", { target: VIDEO })] }, answer("Ok.")], { ytjs: y.ytjs });
			const res = await t.execute("yo", { query: "x" }, undefined, undefined, ctx);
			return { res, result: calls.model[1].messages[2].content[0], calls };
		})();
		assert.deepEqual(calls.model[0].tools.map((t: any) => t.name), ["search", "read", "youtube"]);
		assert.match(result.content, /^Source: YouTube\.js \(Agent-Reach is not installed\)/);
		assert.equal(res.details.youtube[0].source, "youtube.js");
	}
}

// O YouTube.js de verdade, com um Innertube falso: faixa de legenda, json3, link, canal, data e busca.
{
	const fetched: string[] = [];
	let creates = 0;
	const tracks = [
		{ language_code: "pt", kind: "asr", base_url: "https://www.youtube.com/api/timedtext?v=mR-iEDNCQDQ&lang=pt&kind=asr" },
		{ language_code: "en", kind: "asr", base_url: "https://www.youtube.com/api/timedtext?v=mR-iEDNCQDQ&lang=en&kind=asr" },
		{ language_code: "en", base_url: "https://www.youtube.com/api/timedtext?v=mR-iEDNCQDQ&lang=en" },
	];
	let info: any = { basic_info: { title: "Tauri", channel: { name: "Codegiz" } }, primary_info: { published: { toString: () => "May 16, 2026" } }, captions: { caption_tracks: tracks } };
	const Innertube = {
		create: async (opts: any) => {
			if (++creates === 1) throw new Error("rede caiu");
			assert.equal(opts.cache, undefined); // nada gravado em disco
			return {
				getInfo: async (id: string) => (assert.equal(id, "mR-iEDNCQDQ"), info),
				search: async (q: string, o: any) => {
					assert.deepEqual([q, o], ["tauri", { type: "video" }]);
					const v = (i: number) => ({ video_id: `vvvvvvvvvv${i}`, title: { toString: () => `V${i}` }, author: { name: "Ch" }, published: { toString: () => "2 days ago" }, description: `d${i}` });
					return { videos: [{ type: "Shelf" }, ...[0, 1, 2, 3, 4, 5].map(v)] };
				},
			};
		},
	};
	const yfetch = async (url: string) => {
		fetched.push(url);
		return new Response(JSON.stringify({ events: [{ tStartMs: 0, segs: [{ utf8: "Olá" }, { utf8: "  mundo" }] }, { tStartMs: 10, segs: [{ utf8: "\n" }] }, { tStartMs: 20, segs: [{ utf8: "fim" }] }] }), { status: 200 });
	};
	const y = youtubeJsFrom(async () => ({ Innertube }), yfetch as any);
	await assert.rejects(y.subtitle("https://youtu.be/mR-iEDNCQDQ", "en"), /rede caiu/);
	const [it] = await y.subtitle("https://youtu.be/mR-iEDNCQDQ?t=3", "en"); // a criação é refeita depois da falha
	assert.equal(creates, 2);
	assert.deepEqual(it, { title: "Tauri", url: "https://www.youtube.com/watch?v=mR-iEDNCQDQ", author: "Codegiz", published_at: "May 16, 2026", text: "Olá mundo fim" });
	assert.match(fetched[0], /lang=en(&|$)/);
	assert.doesNotMatch(fetched[0], /kind=asr/); // a faixa manual vem antes da automática
	assert.match(fetched[0], /fmt=json3/);
	// Sem faixa no idioma pedido: usa a que existe e diz o idioma.
	const [other] = await y.subtitle("https://www.youtube.com/watch?v=mR-iEDNCQDQ", "de");
	assert.match(other.text, /^\(Subtitle language: pt; de is not available\.\)\n/);
	// Sem legenda nenhuma ou servidor de legenda inesperado: erro.
	info = { ...info, captions: { caption_tracks: [] } };
	await assert.rejects(y.subtitle("https://www.youtube.com/watch?v=mR-iEDNCQDQ", "en"), /no subtitles/i);
	info = { ...info, captions: { caption_tracks: [{ language_code: "en", base_url: "https://evil.example/timedtext" }] } };
	await assert.rejects(y.subtitle("https://www.youtube.com/watch?v=mR-iEDNCQDQ", "en"), /caption server/i);
	await assert.rejects(y.subtitle("https://www.youtube.com/channel/x", "en"), /video link/i);
	const found = await y.search("tauri");
	assert.equal(found.length, 5);
	assert.deepEqual(found[0], { title: "V0", url: "https://www.youtube.com/watch?v=vvvvvvvvvv0", author: "Ch", published_at: "2 days ago", text: "d0" });
}
console.log("pesquisa-web: ok");
