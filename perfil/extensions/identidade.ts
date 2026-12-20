// Identidade: troca o cabeçalho de abertura do Pi pelo do Estúdio, em português, e dá ao indicador
// de trabalho o cursor do logo. Só muda a aparência; atalhos e comandos continuam os do Pi.
import { basename } from "node:path";
import { type ExtensionAPI, type ExtensionContext, keyText, type Theme, VERSION } from "@earendil-works/pi-coding-agent";
import { foregroundAnsi, parseColor, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { type Atalho, cabecalho, PALETA, type Pintura, quadrosTrabalho } from "./identidade-core.ts";

function pintura(theme: Theme): Pintura {
	const marca = (hex: string) => (t: string) => `${foregroundAnsi(parseColor(hex), theme.getColorMode())}${t}\x1b[39m`;
	return {
		malva: marca(PALETA.malva),
		azul: marca(PALETA.azul),
		texto: (t) => theme.fg("text", t),
		negrito: (t) => theme.bold(t),
		suave: (t) => theme.fg("muted", t),
		fraco: (t) => theme.fg("dim", t),
		largura: visibleWidth,
		quebrar: (t, max) => wrapTextWithAnsi(t, max),
	};
}

// keyText devolve a tecla configurada em keybindings.json, então a ajuda acompanha mudanças do usuário.
type Tecla = Parameters<typeof keyText>[0];
const k = (id: string) => keyText(id as Tecla);

function curtos(): Atalho[] {
	return [
		{ tecla: k("app.interrupt"), acao: "interrompe" },
		{ tecla: `${k("app.clear")}/${k("app.exit")}`, acao: "limpa/sai" },
		{ tecla: "/", acao: "comandos" },
		{ tecla: "!", acao: "terminal" },
	];
}

function todos(): Atalho[] {
	return [
		{ tecla: k("app.interrupt"), acao: "interrompe o agente" },
		{ tecla: k("app.clear"), acao: "limpa o texto" },
		{ tecla: k("app.clear"), acao: "duas vezes sai" },
		{ tecla: k("app.exit"), acao: "sai (com o campo vazio)" },
		{ tecla: k("tui.editor.deleteToLineEnd"), acao: "apaga até o fim da linha" },
		{ tecla: k("app.model.select"), acao: "escolhe o modelo" },
		{ tecla: `${k("app.model.cycleForward")}/${k("app.model.cycleBackward")}`, acao: "alterna modelos" },
		{ tecla: k("app.thinking.cycle"), acao: "muda o nível de raciocínio" },
		{ tecla: k("app.thinking.toggle"), acao: "mostra ou oculta o raciocínio" },
		{ tecla: k("app.tools.expand"), acao: "expande ferramentas e esta ajuda" },
		{ tecla: k("app.editor.external"), acao: "abre um editor externo" },
		{ tecla: "/", acao: "comandos" },
		{ tecla: "!", acao: "roda no terminal" },
		{ tecla: "!!", acao: "roda no terminal sem enviar ao agente" },
		{ tecla: k("app.message.followUp"), acao: "enfileira a próxima mensagem" },
		{ tecla: k("app.message.dequeue"), acao: "edita as mensagens na fila" },
		{ tecla: k("app.clipboard.pasteImage"), acao: "cola imagem, arquivo ou texto" },
		{ tecla: "arrastar arquivos", acao: "anexa" },
	];
}

export default function identidade(pi: ExtensionAPI) {
	// O Pi reescreve o título ("π - pasta") ao renomear a conversa e depois de checagens na abertura;
	// por isso ele é refeito logo depois desses momentos e a cada pedido.
	const titulo = (ctx: ExtensionContext) => {
		if (ctx.mode !== "tui") return;
		const nome = pi.getSessionName();
		ctx.ui.setTitle(["Estúdio", nome, basename(ctx.cwd)].filter(Boolean).join(" - "));
	};
	const depois = (ctx: ExtensionContext) => setTimeout(() => titulo(ctx), 0);
	pi.on("session_info_changed", (_e, ctx) => void depois(ctx));
	pi.on("agent_start", (_e, ctx) => titulo(ctx));

	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		titulo(ctx);
		setTimeout(() => titulo(ctx), 3000).unref();
		const p = pintura(ctx.ui.theme);
		ctx.ui.setWorkingMessage("Trabalhando");
		ctx.ui.setWorkingIndicator({ frames: quadrosTrabalho(p), intervalMs: 220 });
		ctx.ui.setHiddenThinkingLabel("Raciocinando…");
		ctx.ui.setHeader((_tui, theme) => {
			let expandido = false;
			return {
				// Pi chama setExpanded com a tecla de expandir (ctrl+o), como no cabeçalho original.
				setExpanded(valor: boolean) {
					expandido = valor;
				},
				render(width: number): string[] {
					const linhas = cabecalho(
						pintura(theme),
						{ versaoPi: VERSION, curtos: curtos(), todos: todos(), teclaMais: k("app.tools.expand") },
						Math.max(1, width - 1),
						expandido,
					);
					// Uma coluna de margem, como o cabeçalho original; nada passa da largura.
					return linhas.map((l) => truncateToWidth(l ? ` ${l}` : "", width));
				},
				invalidate() {},
			};
		});
	});
}
