// Pesquisa na web por uma chamada lateral: um modelo busca e lê páginas e devolve só a resposta com as
// fontes. O material bruto da busca (dezenas de milhares de tokens) fica fora da conversa principal.
// Busca pela Exa (MCP hospedado, sem chave) e leitura pelo Jina Reader, com a Exa como reserva: as mesmas
// fontes do canal web do Agent-Reach (MIT), que tiveram respostas melhores que a busca da Anthropic nas
// perguntas abertas (DECISOES.md, 2026-12-12). Se a Exa falhar, a pergunta é refeita pela busca da Anthropic.

// Comparação de 2026-12-11 (DECISOES.md): em perguntas abertas o Opus 5.5 medium teve a melhor nota e menos erros.
export const DEFAULT_MODEL = "claude-opus-5-5";
export const EFFORT = "medium";
export const MAX_SEARCHES = 5;
export const MAX_FETCHES = 3;
export const EXA_MCP = "https://mcp.exa.ai/mcp";
export const JINA = "https://r.jina.ai/";
// O bash do Pi corta a saída em 50 KB; foi esse o corte usado na comparação.
export const MAX_TOOL_CHARS = 50_000;
const CALL_TIMEOUT_MS = 30_000;
const MAX_ROUNDS = 12;
const SYSTEM = [
	"You are a research assistant for a software agent. Search the web and answer the request with current facts.",
	"Prefer primary sources: official documentation, release notes, repositories, papers and vendor pages.",
	"Be concise and specific: versions, dates, numbers and exact names, each tied to its source.",
	"Say when sources disagree, when information is older than a year, or when you could not confirm something.",
	"Answer in the language of the request, in at most about 400 words. Do not add a source list; it is appended for you.",
].join(" ");

const CLIENT_TOOLS = [
	{
		name: "search",
		description: "Search the web (Exa semantic search). Returns up to 5 results with title, URL, date and page text.",
		input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
	},
	{
		name: "read",
		description: "Read a public web page as clean Markdown text.",
		input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
	},
];

export type Backend = "exa" | "anthropic";

export function buildRequest(query: string, model: string, backend: Backend = "exa") {
	return {
		model,
		// O modelo da pesquisa pensa antes de responder; com 2048 a resposta era cortada.
		max_tokens: 8000,
		thinking: { type: "adaptive" },
		output_config: { effort: EFFORT },
		system: SYSTEM,
		messages: [{ role: "user", content: query }],
		tools: (backend === "exa"
			? CLIENT_TOOLS
			: [
					{ type: "web_search_20250305", name: "web_search", max_uses: MAX_SEARCHES },
					{ type: "web_fetch_20250910", name: "web_fetch", max_uses: MAX_FETCHES },
				]) as any[],
	};
}

/** `<base>/messages` quando a base já termina em /v1; senão `<base>/v1/messages`. */
export function endpoint(baseUrl: string): string {
	const base = baseUrl.replace(/\/+$/, "");
	return /\/v1$/.test(base) ? `${base}/messages` : `${base}/v1/messages`;
}

/** `seen`: fontes vistas pelas ferramentas locais (Exa e Jina); as que aparecem no texto contam como citadas. */
export function formatAnswer(resp: any, seen = new Map<string, string>()): { text: string; queries: string[] } {
	let answer = "";
	const queries: string[] = [];
	const errors: string[] = [];
	const cited = new Map<string, string>();
	for (const b of resp?.content ?? []) {
		if (b.type === "text") {
			answer += b.text ?? "";
			for (const c of b.citations ?? []) if (c.url) cited.set(c.url, c.title ?? c.url);
		} else if (b.type === "tool_use") {
			if (b.input?.query) queries.push(b.input.query);
			else if (b.input?.url) queries.push(`fetch ${b.input.url}`);
		} else if (b.type === "server_tool_use") {
			if (b.input?.query) queries.push(b.input.query);
			else if (b.input?.url) queries.push(`fetch ${b.input.url}`);
		} else if (b.type === "web_search_tool_result" || b.type === "web_fetch_tool_result") {
			const c = b.content;
			if (Array.isArray(c)) {
				for (const r of c) if (r.url) seen.set(r.url, r.title ?? r.url);
			} else if (c?.url) seen.set(c.url, c.title ?? c.url);
			else if (c?.error_code) errors.push(c.error_code);
		}
	}
	answer = answer.trim();
	for (const [u, t] of seen) if (answer.includes(u)) cited.set(u, t);
	if (answer && resp?.stop_reason === "max_tokens") answer += "\n\n(The answer was cut short; ask a narrower question for the rest.)";
	if (!answer) return { text: `No answer from the web search${errors.length ? ` (${errors.join(", ")})` : ""}.`, queries };
	const sources = [...cited, ...[...seen].filter(([u]) => !cited.has(u))].slice(0, 8);
	const list = sources.length ? `\n\nSources:\n${sources.map(([u, t]) => `- ${t} — ${u}`).join("\n")}` : "";
	return { text: answer + list, queries };
}

type Fetch = (url: string, init: any) => Promise<Response>;

class SearchDown extends Error {}

const cap = (s: string) => (s.length > MAX_TOOL_CHARS ? `${s.slice(0, MAX_TOOL_CHARS)}\n\n(Cut at ${MAX_TOOL_CHARS} characters.)` : s);
const withTimeout = (signal?: AbortSignal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(CALL_TIMEOUT_MS)]) : AbortSignal.timeout(CALL_TIMEOUT_MS));

/** Blocos `Title:` / `URL:` da Exa e o cabeçalho do Jina viram fontes. */
function collectSources(text: string, seen: Map<string, string>) {
	for (const block of `\n${text}`.split(/\n(?=Title: )/)) {
		const url = block.match(/^URL(?: Source)?:\s*(https?:\/\/\S+)/m)?.[1];
		if (url && !seen.has(url)) seen.set(url, block.match(/^Title:[ \t]*(.+)$/m)?.[1]?.trim() || url);
	}
}

/** Chama uma ferramenta do MCP hospedado da Exa (sem chave), que responde em JSON ou em SSE. */
async function exa(doFetch: Fetch, name: string, args: object, signal?: AbortSignal): Promise<string> {
	const res = await doFetch(EXA_MCP, {
		method: "POST",
		signal: withTimeout(signal),
		headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
	});
	const raw = await res.text();
	if (!res.ok) throw new Error(`Exa HTTP ${res.status}: ${raw.slice(0, 200)}`);
	const data = raw.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
	const msg = JSON.parse(data.at(-1) ?? raw);
	if (msg.error) throw new Error(`Exa: ${String(msg.error.message ?? JSON.stringify(msg.error)).slice(0, 200)}`);
	const text = (msg.result?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
	if (msg.result?.isError) throw new Error(`Exa: ${text.slice(0, 200)}`);
	return text;
}

function isChallenge(body: string): boolean {
	const s = body.slice(0, 4096).toLowerCase();
	const page = s.includes("title: just a moment...") || s.includes("## performing security verification") || s.includes("title: attention required! | cloudflare");
	return page || (s.includes("warning:") && s.includes("requiring captcha"));
}

/** Lê a página pelo Jina Reader; se ele falhar ou trouxer uma verificação anti-robô, pela Exa. */
async function readPage(doFetch: Fetch, url: string, signal?: AbortSignal): Promise<string> {
	try {
		const res = await doFetch(JINA + url, { signal: withTimeout(signal), headers: { accept: "text/plain" } });
		const body = await res.text();
		if (res.ok && body.trim() && !isChallenge(body)) return body;
	} catch (e) {
		if (signal?.aborted) throw e;
	}
	return exa(doFetch, "web_fetch_exa", { urls: [url], maxCharacters: 20_000 }, signal);
}

/** A busca pela Exa e a leitura pelo Jina rodam aqui; só a resposta final sai deste laço. */
async function runExa(post: (body: any) => Promise<any>, doFetch: Fetch, query: string, model: string, signal?: AbortSignal) {
	const body = buildRequest(query, model, "exa");
	const msgs: any[] = [...body.messages];
	const seen = new Map<string, string>();
	const uses: Record<string, number> = { search: 0, read: 0 };
	const limits: Record<string, number> = { search: MAX_SEARCHES, read: MAX_FETCHES };
	let pending: any[] = [];
	let resp: any;
	for (let round = 0; round < MAX_ROUNDS; round++) {
		body.messages = (pending.length ? [...msgs, { role: "assistant", content: pending }] : msgs) as any;
		resp = await post(body);
		pending.push(...(resp.content ?? []));
		if (resp.stop_reason === "pause_turn") continue;
		if (resp.stop_reason !== "tool_use") break;
		const calls = (resp.content ?? []).filter((b: any) => b.type === "tool_use");
		const results = await Promise.all(
			calls.map(async (b: any) => {
				const out = (content: string, is_error = false) => ({ type: "tool_result", tool_use_id: b.id, content, ...(is_error ? { is_error } : {}) });
				if (!(b.name in limits)) return out(`Unknown tool ${b.name}.`, true);
				if (++uses[b.name] > limits[b.name]) return out(`Limit reached: at most ${limits[b.name]} calls to ${b.name}. Answer with what you have.`, true);
				if (b.name === "search") {
					const q = String(b.input?.query ?? "");
					let text: string;
					try {
						text = await exa(doFetch, "web_search_exa", { query: q, objective: q, numResults: 5 }, signal);
					} catch (e: any) {
						if (signal?.aborted) throw e;
						throw new SearchDown(e?.message ?? String(e));
					}
					if (!/^Title: /m.test(text)) throw new SearchDown("Exa returned no recognizable results");
					collectSources(text, seen);
					return out(cap(text));
				}
				const url = String(b.input?.url ?? "");
				if (!/^https?:\/\//i.test(url)) return out("Only public http(s) URLs can be read.", true);
				try {
					const text = await readPage(doFetch, url, signal);
					collectSources(text, seen);
					if (!seen.has(url)) seen.set(url, url);
					return out(cap(text));
				} catch (e: any) {
					if (signal?.aborted) throw e;
					return out(`Could not read ${url}: ${e?.message ?? e}`, true);
				}
			}),
		);
		msgs.push({ role: "assistant", content: pending }, { role: "user", content: results });
		pending = [];
	}
	const content = [...msgs.filter((m) => m.role === "assistant").flatMap((m) => m.content), ...pending];
	return formatAnswer({ ...resp, content }, seen);
}

/** A definição da ferramenta; `parameters` vem do typebox no arquivo de entrada. */
export function makeTool(doFetch: Fetch, parameters: unknown) {
	return {
		name: "web_search",
		label: "Web Search",
		description:
			"Search the web and get a short answer with its sources. Ask a full question with the context that matters (versions, platform, dates). To read a page you already have, pass its URL and say what to extract.",
		promptSnippet: "Search the web for current facts and get a short answer with sources",
		promptGuidelines: [
			"Use web_search without waiting to be asked when the work depends on facts that may have changed after your training: versions, APIs and limits of libraries, tools and services, prices, recent studies and benchmarks, or how a product, site or platform works today.",
			"Use web_search before recommending or adopting a library, tool or approach, and cite the sources it returns; skip it when the project files or stable knowledge answer the question.",
		],
		parameters,
		async execute(_id: string, input: { query: string }, signal: AbortSignal | undefined, _onUpdate: unknown, ctx: any) {
			// Resposta do Pi: { auth: { apiKey, headers? }, source }; a URL vem do provedor ou de um modelo dele.
			const reg = ctx?.modelRegistry;
			const auth = (await reg?.getProviderAuth?.("cliproxy"))?.auth;
			const baseUrl = reg?.getProvider?.("cliproxy")?.baseUrl ?? reg?.find?.("cliproxy", "claude-opus-5-5")?.baseUrl;
			if (!auth?.apiKey || !baseUrl) throw new Error("web_search needs the cliproxy provider (CLIProxyAPI) configured and logged in.");
			const model = process.env.ESTUDIO_PESQUISA_MODELO || DEFAULT_MODEL;
			const headers = { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": auth.apiKey, authorization: `Bearer ${auth.apiKey}`, ...(auth.headers ?? {}) };
			const post = async (body: any) => {
				const res = await doFetch(endpoint(baseUrl), { method: "POST", signal, headers, body: JSON.stringify(body) });
				const raw = await res.text();
				if (!res.ok) throw new Error(`web_search failed (HTTP ${res.status}): ${raw.slice(0, 300)}`);
				return JSON.parse(raw);
			};
			let fallback: string | undefined;
			if (process.env.ESTUDIO_PESQUISA_BUSCA !== "anthropic") {
				try {
					const { text, queries } = await runExa(post, doFetch, input.query, model, signal);
					return { content: [{ type: "text", text }], details: { queries, backend: "exa" } };
				} catch (e) {
					if (!(e instanceof SearchDown)) throw e;
					fallback = e.message;
				}
			}
			const body = buildRequest(input.query, model, "anthropic");
			let resp: any;
			const all: any[] = [];
			// pause_turn: a API pausou uma busca longa; reenvia com o que já veio para ela continuar.
			for (let round = 0; round < 3; round++) {
				resp = await post(body);
				all.push(...(resp.content ?? []));
				if (resp.stop_reason !== "pause_turn") break;
				body.messages = [body.messages[0], { role: "assistant", content: [...all] }] as any;
			}
			const { text, queries } = formatAnswer({ ...resp, content: all });
			return { content: [{ type: "text", text }], details: { queries, backend: "anthropic", ...(fallback ? { fallback } : {}) } };
		},
	};
}

/** Se o provedor cliproxy tem credencial; sem ela, a ferramenta fica desligada para o modelo não tentar à toa. */
export async function hasCliproxy(reg: any): Promise<boolean> {
	try {
		return !!(await reg?.getProviderAuth?.("cliproxy"))?.auth?.apiKey;
	} catch {
		return false;
	}
}
