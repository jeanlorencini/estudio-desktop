// Celular: liga esta conversa ao app do celular pelo hub do Estúdio Desktop (docs/CELULAR.md no repositório).
// Só age quando o Desktop passa ESTUDIO_CELULAR_URL e ESTUDIO_CELULAR_TOKEN; no terminal comum não faz nada.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	type Item,
	itemAssistente,
	itemFerramenta,
	itemUsuario,
	mensagensDoRamo,
	saidaFerramenta,
	transcricao,
} from "./celular-core.ts";

/** O que o questionnaire anuncia em `celular:pergunta` (ver questionnaire.ts). */
export interface PerguntaRemota {
	id: string;
	questions: unknown[];
	responder: (answers: unknown[] | null) => void;
}

export default function celular(pi: ExtensionAPI) {
	const base = process.env.ESTUDIO_CELULAR_URL;
	const token = process.env.ESTUDIO_CELULAR_TOKEN;
	if (!base || !token) return;

	let ctx: ExtensionContext | undefined;
	let ws: WebSocket | undefined;
	let espera = 500;
	let encerrado = false;
	let trabalhando = false;
	let esperaPc: string | null = null;
	const perguntas = new Map<string, PerguntaRemota>();
	// Texto ao vivo: uma atualização a cada 150 ms no máximo.
	let pendente: Item | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const manda = (msg: unknown) => {
		if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
	};
	const solta = () => {
		if (timer) clearTimeout(timer);
		timer = undefined;
		if (pendente) manda({ t: "item", item: pendente });
		pendente = null;
	};
	const item = (it: Item | null, aoVivo = false) => {
		if (!it) return;
		if (aoVivo) {
			pendente = it;
			timer ??= setTimeout(solta, 150);
			return;
		}
		if (pendente && pendente.id !== it.id) solta();
		pendente = null;
		manda({ t: "item", item: it });
	};
	const estado = () =>
		manda({
			t: "estado",
			trabalhando,
			esperaPc,
			sessionId: ctx?.sessionManager.getSessionId(),
			nome: ctx?.sessionManager.getSessionName() ?? null,
			pergunta: [...perguntas.values()].map(({ id, questions }) => ({ id, questions }))[0] ?? null,
		});
	const retrato = () => {
		if (!ctx) return;
		let itens: Item[] = [];
		try {
			itens = transcricao(mensagensDoRamo(ctx.sessionManager.getBranch()));
		} catch {}
		manda({ t: "transcricao", itens });
		estado();
	};

	const recebe = (msg: any) => {
		switch (msg?.t) {
			case "retrato":
				return retrato();
			case "enviar": {
				const t = typeof msg.texto === "string" ? msg.texto.trim() : "";
				if (!t) return;
				try {
					if (ctx && !ctx.isIdle()) pi.sendUserMessage(t, { deliverAs: "steer" });
					else pi.sendUserMessage(t);
				} catch (e) {
					manda({ t: "erro", texto: `Não consegui enviar: ${(e as Error).message}` });
				}
				return;
			}
			case "parar":
				ctx?.abort();
				return;
			case "responder": {
				const p = perguntas.get(msg.id);
				if (p) p.responder(Array.isArray(msg.answers) ? msg.answers : null);
				return;
			}
		}
	};

	const conecta = () => {
		if (encerrado) return;
		const url = `${base}${base.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
		let s: WebSocket;
		try {
			s = new WebSocket(url);
		} catch {
			return void setTimeout(conecta, espera);
		}
		ws = s;
		s.onopen = () => {
			espera = 500;
			retrato();
		};
		s.onmessage = (ev) => {
			try {
				recebe(JSON.parse(String(ev.data)));
			} catch {}
		};
		s.onclose = () => {
			if (ws === s) ws = undefined;
			if (encerrado) return;
			setTimeout(conecta, espera);
			espera = Math.min(espera * 2, 5_000);
		};
		s.onerror = () => {};
	};

	pi.events.on("celular:pergunta", (data) => {
		const p = data as PerguntaRemota;
		perguntas.set(p.id, p);
		estado();
	});
	pi.events.on("celular:pergunta-fim", (data) => {
		perguntas.delete((data as { id: string }).id);
		estado();
	});

	pi.on("session_start", async (_e, c) => {
		ctx = c;
		if (!ws) conecta();
		else retrato();
	});
	pi.on("session_shutdown", async (e) => {
		if (e.reason !== "quit") return;
		encerrado = true;
		solta();
		ws?.close();
	});
	pi.on("agent_start", async (_e, c) => {
		ctx = c;
		trabalhando = true;
		estado();
	});
	pi.on("agent_settled", async (_e, c) => {
		ctx = c;
		solta();
		trabalhando = false;
		estado();
	});
	pi.on("ui_prompt_start", async (e) => {
		esperaPc = (e as any).title || "Uma pergunta espera você no PC.";
		estado();
	});
	pi.on("ui_prompt_end", async () => {
		esperaPc = null;
		estado();
	});
	pi.on("message_start", async (e, c) => {
		ctx = c;
		if (e.message.role === "user") item(itemUsuario(e.message));
	});
	pi.on("message_update", async (e) => {
		if (e.message.role === "assistant") item(itemAssistente(e.message), true);
	});
	pi.on("message_end", async (e) => {
		const m = e.message as any;
		if (m.role === "assistant") item(itemAssistente(m));
		else if (m.role === "custom" || m.role === "bashExecution") item(transcricao([m])[0] ?? null);
	});
	const argsDe = new Map<string, unknown>();
	pi.on("tool_execution_start", async (e) => {
		solta();
		argsDe.set(e.toolCallId, e.args);
		item(itemFerramenta(e.toolCallId, e.toolName, e.args));
	});
	pi.on("tool_execution_end", async (e) => {
		const f = itemFerramenta(e.toolCallId, e.toolName, argsDe.get(e.toolCallId)) as Item & { tipo: "ferramenta" };
		argsDe.delete(e.toolCallId);
		f.status = e.isError ? "erro" : "ok";
		f.saida = saidaFerramenta(e.result);
		item(f);
	});
}
