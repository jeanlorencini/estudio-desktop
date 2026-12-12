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
