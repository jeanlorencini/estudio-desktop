// Avisa o modelo, uma vez por sessão detectada, quando outra sessão do mesmo projeto está ativa,
// para que ele confira um arquivo antes de sobrescrevê-lo. A linha vai como mensagem oculta (só contexto).
import { activeOthers, parallelNotice } from "./sessao-paralela-core.ts";

export function wire(pi: any, clock: () => number) {
	let notified = new Set<string>();
	pi.on("session_start", () => {
		notified = new Set();
	});
	pi.on("before_agent_start", (event: any, ctx: any) => {
		if (event.messageType !== "user") return;
		const own = ctx.sessionManager?.getSessionFile?.();
		const dir = ctx.sessionManager?.getSessionDir?.();
		if (!own || !dir) return; // sem sessão gravada (subagente, --no-session): não há "outra" a comparar
		const content = parallelNotice(activeOthers(dir, own, clock()), notified);
		if (!content) return;
		return { message: { customType: "sessao-paralela", content, display: false } };
	});
}

export default function (pi: any) {
	wire(pi, Date.now);
}
