// Pesquisa na web por uma chamada lateral: um modelo busca e lê páginas e devolve só a resposta com as
// fontes. O material bruto da busca (dezenas de milhares de tokens) fica fora da conversa principal.
// Busca pela Exa (MCP hospedado, sem chave) e leitura pelo Jina Reader, com a Exa como reserva: as mesmas
// fontes do canal web do Agent-Reach (MIT), que tiveram respostas melhores que a busca da Anthropic nas
// perguntas abertas (DECISOES.md, 2026-12-12). Se a Exa falhar, a pergunta é refeita pela busca da Anthropic.
// Legendas do YouTube e tópicos do Reddit vêm do Agent-Reach instalado à parte em %USERPROFILE%\.pi-estudio\agent-reach,
// quando ele existe; o texto bruto também fica nesta chamada lateral. Se o Agent-Reach falhar no YouTube, a mesma chamada
// passa na hora para o YouTube.js (LuanRT, MIT) instalado em %USERPROFILE%\.pi-estudio\youtubejs.

// Comparação de 2026-12-11 (DECISOES.md): em perguntas abertas o Opus 5.5 medium teve a melhor nota e menos erros.
export const DEFAULT_MODEL = "claude-opus-5-5";
export const EFFORT = "medium";
export const MAX_SEARCHES = 5;
export const MAX_FETCHES = 3;
export const EXA_MCP = "https://mcp.exa.ai/mcp";
export const JINA = "https://r.jina.ai/";
// O bash do Pi corta a saída em 50 KB; foi esse o corte usado na comparação.
export const MAX_TOOL_CHARS = 50_000;
export const MAX_PLATFORM = 4;
const CALL_TIMEOUT_MS = 30_000;
// O Reddit abre o navegador do Agent-Reach e espera na fila dele (até 2 min).
const REACH_TIMEOUT_MS = 180_000;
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

const PLATFORM_TOOLS = [
	{
		name: "youtube",
		description: "YouTube. Given a video link, returns its title, channel, date and full subtitle text (manual or automatic captions). Given anything else, searches videos and returns up to 5 with title, link and description.",
		input_schema: {
			type: "object",
			properties: {
				target: { type: "string", description: "A video link, or a search query" },
				lang: { type: "string", description: "Subtitle language of the video, such as en or pt; default en. Each extra language is another download, and YouTube rate-limits quickly." },
			},
			required: ["target"],
		},
	},
	{
		name: "reddit",
		description: "Reddit. Given a post link, returns the post with its top comments. Given anything else, searches public posts and returns up to 5 with their top comments.",
		input_schema: { type: "object", properties: { target: { type: "string", description: "A post link, or a search query" } }, required: ["target"] },
	},
];

export type Backend = "exa" | "anthropic";

/** `true`: YouTube e Reddit (Agent-Reach); `{ youtube: true }`: só o YouTube (só o YouTube.js instalado). */
export type Platforms = boolean | { youtube?: boolean; reddit?: boolean };

export function buildRequest(query: string, model: string, backend: Backend = "exa", platforms: Platforms = false) {
	const on = platforms === true ? { youtube: true, reddit: true } : platforms || {};
	return {
		model,
		// O modelo da pesquisa pensa antes de responder; com 2048 a resposta era cortada.
		max_tokens: 8000,
		thinking: { type: "adaptive" },
		output_config: { effort: EFFORT },
		system: SYSTEM,
		messages: [{ role: "user", content: query }],
		tools: (backend === "exa"
			? [...CLIENT_TOOLS, ...PLATFORM_TOOLS.filter((t) => on[t.name as "youtube" | "reddit"])]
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
			if (b.name === "youtube" || b.name === "reddit") queries.push(`${b.name} ${b.input?.target ?? ""}`);
			else if (b.input?.query) queries.push(b.input.query);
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
/** Roda o Agent-Reach com os argumentos em lista (sem shell) e devolve o JSON que ele imprime. */
export type Reach = { run: (args: string[], signal?: AbortSignal) => Promise<string>; launcher?: string };

const SITES = { youtube: /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)$/i, reddit: /^(?:www\.|old\.|new\.|np\.)?(?:reddit\.com|redd\.it)$/i };

/** Link do próprio site lê; outro texto busca. Nada que comece com hífen chega ao Agent-Reach como opção. */
export function platformArgs(site: "youtube" | "reddit", target: string, lang = "en"): string[] | null {
	const t = target.trim();
	let host = "";
	try {
		const u = new URL(t);
		if (u.protocol === "https:" || u.protocol === "http:") host = u.hostname;
	} catch {}
	if (SITES[site].test(host)) return site === "youtube" ? ["youtube", "subtitle", t, "--lang", subLangs(lang)] : ["reddit", "read", t];
	const q = t.replace(/^[-\s]+/, "");
	return q ? [site, "search", q, "--limit", "5"] : null;
}

/** Um idioma por pedido, com a faixa original (`-orig`) quando a legenda é automática: cada idioma a mais é outro
 *  download, e o YouTube devolve 429 depressa. */
function subLangs(lang: string): string {
	const code = (lang.trim().match(/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/)?.[0] ?? "en").split("-")[0].toLowerCase();
	return `${code},${code}-orig`;
}

/** Item no formato do Agent-Reach, que o YouTube.js também devolve. */
export type Item = { title?: string; url?: string; author?: string; published_at?: string; text?: string };
/** YouTube.js: legenda de um vídeo (um item) ou busca (até 5). */
export type YouTubeJs = { subtitle: (url: string, lang: string, signal?: AbortSignal) => Promise<Item[]>; search: (query: string, signal?: AbortSignal) => Promise<Item[]> };

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
function videoId(link: string): string | null {
	try {
		const u = new URL(link);
		if (!SITES.youtube.test(u.hostname)) return null;
		const parts = u.pathname.split("/").filter(Boolean);
		const id = /youtu\.be$/i.test(u.hostname) ? parts[0] : parts[0] === "watch" ? u.searchParams.get("v") : ["shorts", "live", "embed", "v"].includes(parts[0]) ? parts[1] : null;
		return id && VIDEO_ID.test(id) ? id : null;
	} catch {
		return null;
	}
}

/** Corre contra o cancelamento e o prazo: o Innertube não aceita AbortSignal. */
function race<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
	const s = withTimeout(signal);
	return new Promise<T>((resolve, reject) => {
		const stop = () => reject(signal?.aborted ? signal.reason : new Error(`YouTube.js took more than ${CALL_TIMEOUT_MS / 1000} s`));
		if (s.aborted) return stop();
		s.addEventListener("abort", stop, { once: true });
		p.then(resolve, reject).finally(() => s.removeEventListener("abort", stop));
	});
}

/** YouTube.js a partir do módulo carregado: sessão gerada localmente e sem cache em disco, legenda em json3. */
export function youtubeJsFrom(load: () => Promise<any>, doFetch: Fetch): YouTubeJs {
	let client: Promise<any> | undefined;
	const yt = () =>
		(client ??= load()
			.then((m) => m.Innertube.create({ generate_session_locally: true, lang: "en" }))
			.catch((e: unknown) => {
				client = undefined;
				throw e;
			}));
	const str = (v: any) => (v == null ? undefined : String(v).trim() || undefined);
	return {
		async subtitle(link, lang, signal) {
			const id = videoId(link);
			if (!id) throw new Error("not a YouTube video link");
			const info = await race(yt().then((c) => c.getInfo(id)), signal);
			const tracks: any[] = info?.captions?.caption_tracks ?? [];
			const code = lang.toLowerCase();
			const mine = tracks.filter((t) => { const l = String(t.language_code ?? "").toLowerCase(); return l === code || l.startsWith(`${code}-`); });
			const pick = (ts: any[]) => ts.find((t) => t.kind !== "asr") ?? ts[0];
			const track = pick(mine) ?? pick(tracks.filter((t) => t.kind === "asr")) ?? tracks[0];
			if (!track) throw new Error("the video has no subtitles");
			const url = new URL(track.base_url);
			if (!/(^|\.)(youtube\.com|googlevideo\.com)$/i.test(url.hostname) || url.protocol !== "https:") throw new Error("unexpected caption server");
			url.searchParams.set("fmt", "json3");
			const res = await doFetch(url.href, { signal: withTimeout(signal) });
			if (!res.ok) throw new Error(`caption download failed: HTTP ${res.status}`);
			const events: any[] = (await res.json())?.events ?? [];
			const text = events
				.map((e) => (e?.segs ?? []).map((s: any) => (typeof s?.utf8 === "string" ? s.utf8 : "")).join("").replace(/\s+/g, " ").trim())
				.filter(Boolean)
				.join(" ");
			const note = mine.length ? "" : `(Subtitle language: ${track.language_code}; ${code} is not available.)\n`;
			const b = info.basic_info ?? {};
			return [{ title: str(b.title), url: `https://www.youtube.com/watch?v=${id}`, author: str(b.channel?.name ?? b.author), published_at: str(info.primary_info?.published), text: text && note + text }];
		},
		async search(query, signal) {
			const found = await race(yt().then((c) => c.search(query, { type: "video" })), signal);
			return (found?.videos ?? [])
				.filter((v: any) => VIDEO_ID.test(v?.video_id ?? ""))
				.slice(0, 5)
				.map((v: any) => ({
					title: str(v.title),
					url: `https://www.youtube.com/watch?v=${v.video_id}`,
					author: str(v.author?.name),
					published_at: str(v.published),
					text: typeof v.description === "string" ? v.description : str(v.description_snippet) ?? "",
				}));
		},
	};
}

/** YouTube.js instalado no perfil, carregado só quando o Agent-Reach falha. */
export function youtubeJsAt(dir: string, exists: (p: string) => boolean, doFetch: Fetch): YouTubeJs | undefined {
	const entry = `${dir}\\node_modules\\youtubei.js\\dist\\src\\platform\\node.js`;
	if (!exists(entry)) return undefined;
	return youtubeJsFrom(() => import(`file:///${entry.replace(/\\/g, "/")}`), doFetch);
}

/** Ambiente do Agent-Reach isolado: tudo que ele grava fica em `<dir>\home`, e o npm global do usuário (onde mora
 *  um OpenCLI antigo) sai do PATH para ele instalar e usar o próprio. */
export function reachEnv(dir: string, env: Record<string, string | undefined>): Record<string, string> {
	const home = `${dir}\\home`;
	const npm = env.APPDATA ? `${env.APPDATA}\\npm`.toLowerCase() : null;
	const path = (env.PATH ?? env.Path ?? "").split(";").filter((p) => p && p.replace(/\\+$/, "").toLowerCase() !== npm).join(";");
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(env)) if (v !== undefined && k.toUpperCase() !== "PATH") out[k] = v;
	return { ...out, PATH: path, HOME: home, USERPROFILE: home, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" };
}

/** Itens em texto: título, link, autor, data e texto, sem o campo `raw`. */
function itemsText(items: Item[], seen: Map<string, string>): string {
	return items
		.map((i) => {
			if (i.url) seen.set(i.url, i.title || i.url);
			const head = [i.title && `Title: ${i.title}`, i.url && `URL: ${i.url}`, i.author && `Author: ${i.author}`, i.published_at && `Published: ${i.published_at}`];
			return [...head.filter(Boolean), "", String(i.text ?? "").trim()].join("\n");
		})
		.join("\n\n---\n\n");
}

/** Nada útil: nenhum item, ou uma legenda sem texto. */
const empty = (items: Item[], subtitle: boolean) => !items.length || (subtitle && !items.some((i) => String(i.text ?? "").trim()));

/** Saída do Agent-Reach em texto; `empty` quando ele não devolveu nada. */
function reachText(out: string, seen: Map<string, string>, launcher = "agent-reach", subtitle = false): { text: string; error: boolean; empty?: boolean } {
	let d: any;
	try {
		d = JSON.parse(out);
	} catch {
		return { text: `Agent-Reach returned no JSON: ${out.slice(0, 300)}`, error: true };
	}
	if (!d.ok) {
		const e = d.error ?? {};
		// O comando da dica é o lançador isolado; o login abre uma janela, então vai pelo BgDesk, e quem entra na conta é o usuário.
		const hint = e.hint ? String(e.hint).replace(/`?\bagent-reach (\w+)/g, (_m: string, cmd: string) => `\`"${launcher}" ${cmd}`) : "";
		const login = e.code === "NEED_LOGIN" ? `\nTo log in, start "${launcher}" with arguments "login <site>" through the BgDesk launch tool and ask the user to sign in there; never type credentials.` : "";
		return { text: `${e.code ?? "ERROR"}: ${e.message ?? "failed"}${hint ? `\nHint: ${hint}` : ""}${login}`, error: true };
	}
	const items: Item[] = d.items ?? [];
	if (empty(items, subtitle)) return { text: "No results.", error: false, empty: true };
	return { text: itemsText(items, seen), error: false };
}

type YoutubeLog = { target: string; source: "agent-reach" | "youtube.js" | "none"; fallback?: string };

/** YouTube: o Agent-Reach primeiro; qualquer falha (429, outro erro, falha ao executar, nada devolvido) passa na hora para
 *  o YouTube.js, sem esperar nem repetir o Agent-Reach. A fonte que respondeu abre o texto e vai para `log`. */
async function youtube(args: string[], target: string, seen: Map<string, string>, log: YoutubeLog[], signal?: AbortSignal, reach?: Reach, ytjs?: YouTubeJs) {
	const subtitle = args[1] === "subtitle";
	let why = "Agent-Reach is not installed";
	if (reach) {
		try {
			const r = reachText(await reach.run(args, signal), seen, reach.launcher, subtitle);
			if (!r.error && !r.empty) {
				log.push({ target, source: "agent-reach" });
				return { text: `Source: Agent-Reach\n\n${r.text}`, error: false };
			}
			why = `Agent-Reach: ${r.empty ? "no results" : r.text}`;
		} catch (e: any) {
			if (signal?.aborted) throw e;
			why = `Agent-Reach failed: ${e?.message ?? e}`;
		}
	}
	const fail = (more: string) => {
		log.push({ target, source: "none", fallback: why.slice(0, 300) });
		return { text: `${why}\n${more}`, error: true };
	};
	if (!ytjs) return fail("YouTube.js is not installed, so there is no second source.");
	try {
		const items = subtitle ? await ytjs.subtitle(args[2], args[4].split(",")[0], signal) : await ytjs.search(args[2], signal);
		if (empty(items, subtitle)) return fail("YouTube.js: no results.");
		log.push({ target, source: "youtube.js", fallback: why.slice(0, 300) });
		return { text: `Source: YouTube.js (${why.split("\n")[0].slice(0, 200)})\n\n${itemsText(items, seen)}`, error: false };
	} catch (e: any) {
		if (signal?.aborted) throw e;
		return fail(`YouTube.js failed: ${e?.message ?? e}`);
	}
}

/** Agent-Reach real: o executável do venv isolado, sem shell, com prazo e cancelamento. */
export function reachAt(dir: string, spawn: typeof import("node:child_process").execFile, exists: (p: string) => boolean): Reach | undefined {
	const exe = `${dir}\\venv\\Scripts\\agent-reach.exe`;
	if (!exists(exe)) return undefined;
	const call = (file: string, args: string[], opts: object) =>
		new Promise<string>((resolve, reject) => {
			spawn(file, args, { windowsHide: true, encoding: "utf8", ...opts }, (err: any, stdout: string) => {
				// O Agent-Reach sai com código diferente de zero quando o resultado é um erro, mas imprime o JSON mesmo assim.
				if (stdout?.trim()) resolve(stdout);
				else if (file === exe) reject(err ?? new Error("Agent-Reach printed nothing"));
				else resolve("");
			});
		});
	const ps = `${process.env.SystemRoot || "C:\\Windows"}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
	return {
		launcher: `${dir}\\agent-reach.cmd`,
		run: async (args, signal) => {
			// O Reddit usa o navegador pelo OpenCLI na porta 19825; um daemon de outra instalação ali levaria o pedido ao Chrome do usuário.
			if (args[0] === "reddit") {
				const owner = await call(ps, ["-NoProfile", "-Command", BRIDGE_OWNER], { timeout: 15_000, signal });
				const blocked = bridgeBlocked(owner, dir);
				if (blocked) throw new Error(blocked);
			}
			return call(exe, args, { env: reachEnv(dir, process.env), timeout: REACH_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024, signal });
		},
	};
}

const BRIDGE_OWNER =
	"Get-NetTCPConnection -LocalPort 19825 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { (Get-CimInstance Win32_Process -Filter \"ProcessId=$_\").CommandLine }";

/** `owner`: linha de comando de quem escuta na 19825 (vazio se ninguém). Só o daemon da pasta isolada pode estar lá. */
export function bridgeBlocked(owner: string, dir: string): string | null {
	const lines = owner.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
	if (lines.every((l) => l.toLowerCase().includes(`${dir}\\home\\`.toLowerCase()))) return null;
	return "Port 19825 is held by another OpenCLI installation, so Reddit was not used: it would run in the user's own browser. Tell the user to close that OpenCLI and try again.";
}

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
async function runExa(post: (body: any) => Promise<any>, doFetch: Fetch, query: string, model: string, signal?: AbortSignal, reach?: Reach, ytjs?: YouTubeJs) {
	const body = buildRequest(query, model, "exa", { youtube: !!(reach || ytjs), reddit: !!reach });
	const log: YoutubeLog[] = [];
	const msgs: any[] = [...body.messages];
	const seen = new Map<string, string>();
	const uses: Record<string, number> = { search: 0, read: 0, platform: 0 };
	const limits: Record<string, number> = { search: MAX_SEARCHES, read: MAX_FETCHES, ...(reach || ytjs ? { youtube: MAX_PLATFORM } : {}), ...(reach ? { reddit: MAX_PLATFORM } : {}) };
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
				const counter = b.name === "youtube" || b.name === "reddit" ? "platform" : b.name;
				if (++uses[counter] > limits[b.name]) return out(`Limit reached: at most ${limits[b.name]} calls to ${counter === "platform" ? "youtube and reddit together" : b.name}. Answer with what you have.`, true);
				if (counter === "platform") {
					const target = String(b.input?.target ?? "");
					const args = platformArgs(b.name, target, String(b.input?.lang ?? "en"));
					if (!args) return out("Give a link or a search query.", true);
					if (b.name === "youtube") {
						const r = await youtube(args, target, seen, log, signal, reach, ytjs);
						return out(cap(r.text), r.error);
					}
					if (!reach) return out("Reddit needs Agent-Reach, which is not installed.", true);
					try {
						const r = reachText(await reach.run(args, signal), seen, reach.launcher);
						return out(cap(r.text), r.error);
					} catch (e: any) {
						if (signal?.aborted) throw e;
						return out(`Agent-Reach failed: ${e?.message ?? e}`, true);
					}
				}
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
	return { ...formatAnswer({ ...resp, content }, seen), youtube: log };
}

/** A definição da ferramenta; `parameters` vem do typebox no arquivo de entrada. */
export function makeTool(doFetch: Fetch, parameters: unknown, reach?: Reach, ytjs?: YouTubeJs) {
	return {
		name: "web_search",
		label: "Web Search",
		description:
			"Search the web and get a short answer with its sources. Ask a full question with the context that matters (versions, platform, dates). To read a page you already have, pass its URL and say what to extract." +
			(reach
				? " It can also read YouTube videos through their subtitles and Reddit posts with their comments; pass the link or ask about them."
				: ytjs
					? " It can also read YouTube videos through their subtitles; pass the link or ask about them."
					: ""),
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
					const { text, queries, youtube: yt } = await runExa(post, doFetch, input.query, model, signal, reach, ytjs);
					return { content: [{ type: "text", text }], details: { queries, backend: "exa", ...(yt.length ? { youtube: yt } : {}) } };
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
