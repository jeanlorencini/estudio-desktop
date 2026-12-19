// Transcrição resumida de uma conversa do pi para o app do celular (docs/CELULAR.md, no repositório do
// Estúdio Desktop). Só texto: o pensamento, as imagens e os detalhes das ferramentas ficam no PC.

export type Item =
	| { id: string; tipo: "usuario"; texto: string }
	| { id: string; tipo: "assistente"; texto: string; erro?: string }
	| { id: string; tipo: "ferramenta"; nome: string; resumo: string; status: "rodando" | "ok" | "erro"; saida?: string }
	| { id: string; tipo: "aviso"; texto: string };

export const LIMITE_ITENS = 300;
const TEXTO_MAX = 30_000;
const SAIDA_MAX = 1_500;
const RESUMO_MAX = 160;

const corta = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s);
const cortaFim = (s: string, max: number) => (s.length > max ? `…${s.slice(-max)}` : s);
const umaLinha = (s: string) => s.replace(/\s+/g, " ").trim();

function texto(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((c: any) => c?.type === "text" && typeof c.text === "string")
		.map((c: any) => c.text)
		.join("\n");
}

function temImagem(content: unknown): boolean {
	return Array.isArray(content) && content.some((c: any) => c?.type === "image");
}

/** Uma linha que diz o que a ferramenta fez: o comando, o caminho, o padrão ou a primeira pergunta. */
export function resumoFerramenta(nome: string, args: any): string {
	if (!args || typeof args !== "object") return "";
	const prefer = ["command", "path", "file_path", "pattern", "query", "url", "task", "agent"];
	for (const k of prefer) if (typeof args[k] === "string" && args[k]) return corta(umaLinha(args[k]), RESUMO_MAX);
	if (nome === "questionnaire" && Array.isArray(args.questions)) {
		const q = args.questions[0]?.prompt;
		if (typeof q === "string") return corta(umaLinha(q), RESUMO_MAX);
	}
	if (Array.isArray(args.plan)) {
		const atual = args.plan.find((p: any) => p?.status === "in_progress") ?? args.plan[0];
		if (typeof atual?.step === "string") return corta(umaLinha(atual.step), RESUMO_MAX);
	}
	for (const v of Object.values(args)) if (typeof v === "string" && v) return corta(umaLinha(v), RESUMO_MAX);
	return "";
}

/** Contexto que outras extensões acrescentam à mensagem (design-context.ts): não é o que a pessoa escreveu. */
export function semContexto(t: string): string {
	return t.replace(/\s*<editor-context>[\s\S]*?<\/editor-context>\s*/g, "\n").trim();
}

export function itemUsuario(msg: any): Item | null {
	let t = semContexto(texto(msg.content));
	if (temImagem(msg.content)) t = t ? `${t}\n[imagem]` : "[imagem]";
	if (!t) return null;
	return { id: `m${msg.timestamp}`, tipo: "usuario", texto: corta(t, TEXTO_MAX) };
}

/** O texto da resposta do modelo; null quando ela só chama ferramentas. */
export function itemAssistente(msg: any): Item | null {
	const t = texto(msg.content).trim();
	const erro = msg.stopReason === "error" && msg.errorMessage ? corta(String(msg.errorMessage), 500) : undefined;
	const parou = msg.stopReason === "aborted" ? "Interrompido." : undefined;
	if (!t && !erro && !parou) return null;
	return { id: `m${msg.timestamp}`, tipo: "assistente", texto: corta(t, TEXTO_MAX), erro: erro ?? parou };
}

export function itemFerramenta(id: string, nome: string, args: any): Item {
	return { id, tipo: "ferramenta", nome, resumo: resumoFerramenta(nome, args), status: "rodando" };
}

export function saidaFerramenta(result: any): string | undefined {
	const t = texto(result?.content ?? result).trim();
	return t ? cortaFim(t, SAIDA_MAX) : undefined;
}

/** A transcrição a partir das mensagens do ramo atual, na ordem em que aparecem. */
export function transcricao(mensagens: any[]): Item[] {
	const itens: Item[] = [];
	const ferramentas = new Map<string, Item & { tipo: "ferramenta" }>();
	for (const msg of mensagens) {
		if (!msg || typeof msg !== "object") continue;
		switch (msg.role) {
			case "user": {
				const it = itemUsuario(msg);
				if (it) itens.push(it);
				break;
			}
			case "assistant": {
				const it = itemAssistente(msg);
				if (it) itens.push(it);
				for (const c of Array.isArray(msg.content) ? msg.content : []) {
					if (c?.type !== "toolCall") continue;
					const f = itemFerramenta(c.id, c.name, c.arguments) as Item & { tipo: "ferramenta" };
					f.status = "ok";
					ferramentas.set(c.id, f);
					itens.push(f);
				}
				break;
			}
			case "toolResult": {
				const f = ferramentas.get(msg.toolCallId);
				if (f) {
					f.status = msg.isError ? "erro" : "ok";
					f.saida = saidaFerramenta(msg);
				}
				break;
			}
			case "bashExecution":
				itens.push({ id: `m${msg.timestamp}`, tipo: "ferramenta", nome: "!", resumo: corta(umaLinha(msg.command ?? ""), RESUMO_MAX), status: msg.exitCode === 0 ? "ok" : "erro", saida: msg.output ? cortaFim(msg.output, SAIDA_MAX) : undefined });
				break;
			case "compactionSummary":
				itens.push({ id: `m${msg.timestamp}`, tipo: "aviso", texto: "A conversa anterior foi resumida." });
				break;
			case "custom":
				if (msg.display) {
					const t = texto(msg.content).trim();
					if (t) itens.push({ id: `m${msg.timestamp}`, tipo: "aviso", texto: corta(t, 2_000) });
				}
				break;
		}
	}
	return itens.slice(-LIMITE_ITENS);
}

/** As mensagens do ramo atual a partir das entradas da sessão (getBranch), com o resumo de compactação. */
export function mensagensDoRamo(entries: any[]): any[] {
	const out: any[] = [];
	for (const e of entries ?? []) {
		if (e?.type === "message" && e.message) out.push(e.message);
		else if (e?.type === "compaction") out.push({ role: "compactionSummary", timestamp: Date.parse(e.timestamp) || 0 });
	}
	return out;
}
