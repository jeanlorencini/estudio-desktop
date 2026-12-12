// Ferramenta web_search do Estúdio: pesquisa na web pela assinatura do CLIProxyAPI (provedor cliproxy).
// O modelo da pesquisa pode ser trocado por ESTUDIO_PESQUISA_MODELO.
// Com o Agent-Reach em %USERPROFILE%\.pi-estudio\agent-reach, também lê YouTube (legendas) e Reddit; no YouTube, o
// YouTube.js em %USERPROFILE%\.pi-estudio\youtubejs é a segunda opção.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import { hasCliproxy, makeTool, reachAt, youtubeJsAt } from "./pesquisa-web-core.ts";

export default function (pi: any) {
	const profile = join(process.env.USERPROFILE || homedir(), ".pi-estudio");
	const doFetch = (url: string, init: any) => fetch(url, init);
	const reach = reachAt(join(profile, "agent-reach"), execFile, existsSync);
	const ytjs = youtubeJsAt(join(profile, "youtubejs"), existsSync, doFetch);
	pi.registerTool(
		makeTool(doFetch, Type.Object({
			query: Type.String({ minLength: 3, maxLength: 2_000, description: "The question or the page URL with what to extract" }),
		}), reach, ytjs),
	);
	pi.on("session_start", async (_event: unknown, ctx: any) => {
		if (!(await hasCliproxy(ctx.modelRegistry))) pi.setActiveTools(pi.getActiveTools().filter((n: string) => n !== "web_search"));
	});
}
