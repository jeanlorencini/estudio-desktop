// Compactar quando o usuário volta de uma pausa longa. O cache de prompt dura 1 h; depois disso, a
// próxima mensagem paga a regravação da conversa inteira e todos os turnos seguintes releem tudo.
// Resumir nesse momento custa menos que a regravação e deixa os turnos seguintes mais baratos.

/** Pausa a partir da qual o cache de 1 h já expirou. */
export const PAUSE_MS = 60 * 60_000;
/** Abaixo disso, regravar o cache custa pouco e o resumo não compensa. */
export const MIN_TOKENS = 150_000;

/** Hora (ms) da última resposta do modelo no ramo atual; undefined sem resposta ou logo após uma compactação. */
export function lastAssistantAt(entries: any[]): number | undefined {
	for (let i = entries.length - 1; i >= 0; i--) {
		const e = entries[i];
		if (e?.type === "compaction") return undefined;
		if (e?.type === "message" && e.message?.role === "assistant") {
			const t = typeof e.message.timestamp === "number" ? e.message.timestamp : Date.parse(e.timestamp);
			return Number.isFinite(t) ? t : undefined;
		}
	}
	return undefined;
}

export function shouldCompactAfterPause(now: number, lastAssistant: number | undefined, tokens: number | undefined | null): boolean {
	if (lastAssistant === undefined || tokens == null) return false;
	return now - lastAssistant > PAUSE_MS && tokens > MIN_TOKENS;
}

/** Tamanho máximo da mensagem citada nas instruções do resumo. */
export const FOCUS_MAX_CHARS = 1500;

/**
 * Instruções do resumo a partir da próxima mensagem do usuário. Um resumo sai ruim quando o modelo
 * não sabe para onde o trabalho vai; aqui a mensagem já chegou, então o resumo pode servi-la.
 * Sem texto útil (vazio ou só um comando), devolve undefined e o resumo sai no formato padrão.
 */
export function focusInstructions(text: unknown): string | undefined {
	if (typeof text !== "string") return undefined;
	const t = text.trim();
	if (!t || /^\/\S+$/.test(t)) return undefined;
	const quoted = t.length > FOCUS_MAX_CHARS ? `${t.slice(0, FOCUS_MAX_CHARS)}…` : t;
	return [
		"The user was away and is about to send the message below; it will arrive right after this summary.",
		"Use it only to choose what to keep: where the conversation contains decisions, reasons, constraints, files,",
		"commands, open problems or unverified items that this message depends on, keep them in full, even ones that",
		"looked secondary earlier, and keep the rest of the standard summary shorter.",
		"Do not answer the message, do not mention it or turn it into a goal or next step, and do not note what the",
		"conversation lacks about it.",
		"",
		"<next_user_message>",
		quoted,
		"</next_user_message>",
	].join("\n");
}
