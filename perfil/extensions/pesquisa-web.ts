// Ferramenta web_search do Estúdio: pesquisa na web pela assinatura do CLIProxyAPI (provedor cliproxy).
// O modelo da pesquisa pode ser trocado por ESTUDIO_PESQUISA_MODELO.
import { Type } from "typebox";
import { hasCliproxy, makeTool } from "./pesquisa-web-core.ts";

export default function (pi: any) {
	pi.registerTool(
		makeTool((url, init) => fetch(url, init), Type.Object({
			query: Type.String({ minLength: 3, maxLength: 2_000, description: "The question or the page URL with what to extract" }),
		})),
	);
	pi.on("session_start", async (_event: unknown, ctx: any) => {
		if (!(await hasCliproxy(ctx.modelRegistry))) pi.setActiveTools(pi.getActiveTools().filter((n: string) => n !== "web_search"));
	});
}
