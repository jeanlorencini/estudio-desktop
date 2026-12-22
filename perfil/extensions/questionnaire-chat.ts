/**
 * Estúdio: o questionnaire no chat do Desktop (pi --mode rpc, docs/CHAT.md do Estúdio Desktop).
 *
 * As perguntas vão inteiras num diálogo `input` do protocolo RPC: o título é a marca abaixo e o
 * placeholder leva o JSON das perguntas. O chat desenha o cartão e devolve as respostas em JSON.
 * O celular (extensions/celular.ts) também pode responder; quem responder primeiro fecha.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export const CHAT_MARK = "estudio:questionnaire";

interface Option {
	value: string;
	label: string;
	description?: string;
}
interface Question {
	id: string;
	label: string;
	prompt: string;
	options: Option[];
	allowOther: boolean;
}
interface Answer {
	id: string;
	value: string;
	label: string;
	wasCustom: boolean;
	index?: number;
}
export interface ChatResult {
	questions: Question[];
	answers: Answer[];
	cancelled: boolean;
}

/** Respostas no formato do celular: `[{ id, index? (1 em diante), text? }]`. */
export function readAnswers(questions: Question[], list: unknown): Answer[] {
	const answers = new Map<string, Answer>();
	if (!Array.isArray(list)) return [];
	for (const raw of list) {
		const r = (raw ?? {}) as { id?: unknown; index?: unknown; text?: unknown };
		const q = questions.find((x) => x.id === r.id);
		if (!q) continue;
		const text = typeof r.text === "string" ? r.text.trim() : "";
		const opt = typeof r.index === "number" && Number.isInteger(r.index) ? q.options[r.index - 1] : undefined;
		if (text && q.allowOther) answers.set(q.id, { id: q.id, value: text, label: text, wasCustom: true });
		else if (opt) answers.set(q.id, { id: q.id, value: opt.value, label: opt.label, wasCustom: false, index: r.index as number });
	}
	return questions.flatMap((q) => answers.get(q.id) ?? []);
}

export async function askInChat(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	toolCallId: string,
	questions: Question[],
	signal: AbortSignal | undefined,
): Promise<ChatResult> {
	const stop = new AbortController();
	const onAbort = () => stop.abort();
	signal?.addEventListener("abort", onAbort, { once: true });
	let phone: ChatResult | undefined;
	pi.events.emit("celular:pergunta", {
		id: toolCallId,
		questions,
		responder(list: unknown[] | null) {
			if (phone || stop.signal.aborted) return;
			const answers = list ? readAnswers(questions, list) : [];
			if (list && answers.length < questions.length) return;
			phone = { questions, answers, cancelled: !list };
			stop.abort();
		},
	});
	try {
		const payload = JSON.stringify({ id: toolCallId, questions });
		const raw = await ctx.ui.input(CHAT_MARK, payload, { signal: stop.signal, blockedKind: "question" });
		if (phone) return phone;
		if (raw === undefined) return { questions, answers: [], cancelled: true };
		let list: unknown;
		try {
			list = JSON.parse(raw);
		} catch {
			list = null;
		}
		const answers = readAnswers(questions, list);
		return { questions, answers, cancelled: answers.length === 0 };
	} finally {
		signal?.removeEventListener("abort", onAbort);
	}
}
