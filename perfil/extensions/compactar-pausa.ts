// Antes da primeira mensagem depois de mais de 1 h parado, com contexto acima de 150 mil tokens,
// compacta a conversa (mantém os tokens recentes de `keepRecentTokens`) e só então envia a mensagem.
// O resumo recebe a mensagem que está chegando como foco (`focusInstructions`).
import { focusInstructions, lastAssistantAt, shouldCompactAfterPause } from "./compactar-pausa-core.ts";

export function wire(pi: any, clock: () => number) {
	pi.on("input", async (event: any, ctx: any) => {
		// Mensagem enfileirada durante uma resposta ou enviada por extensão: a conversa não está parada.
		if (event.streamingBehavior || event.source === "extension") return;
		const tokens = ctx.getContextUsage?.()?.tokens;
		const last = lastAssistantAt(ctx.sessionManager?.getBranch?.() ?? []);
		if (!shouldCompactAfterPause(clock(), last, tokens)) return;
		// A próxima mensagem já chegou: o resumo é escrito para servi-la.
		const customInstructions = focusInstructions(event.text);
		const ok = await new Promise<boolean>((resolve) =>
			ctx.compact({
				...(customInstructions ? { customInstructions } : {}),
				onComplete: () => resolve(true),
				onError: () => resolve(false),
			}),
		);
		if (ok) ctx.ui?.notify?.("Conversa resumida antes de continuar: depois da pausa, o cache tinha expirado.", "info");
		// Se a compactação falhar, a mensagem segue sem ela.
	});
}

export default function (pi: any) {
	wire(pi, Date.now);
}
