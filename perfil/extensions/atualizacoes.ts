// Aviso de atualizações: no máximo uma consulta ao npm por dia, em segundo plano, sobre os componentes
// fixados do Estúdio. Só avisa; aplicar é com /atualizar, no projeto do Estúdio Desktop, com revisão.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { componentes, DIA_MS, deveAvisar, type Estado, novidades, urlNpm } from "./atualizacoes-core.ts";

function lerEstado(file: string): Estado {
	try { return JSON.parse(readFileSync(file, "utf8")) ?? {}; } catch { return {}; }
}
function gravarEstado(file: string, estado: Estado) {
	try {
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(estado));
		renameSync(`${file}.${process.pid}.tmp`, file);
	} catch { /* Sem estado, a próxima sessão só consulta de novo. */ }
}

async function ultimaVersao(nome: string): Promise<string | undefined> {
	try {
		const r = await fetch(urlNpm(nome), { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
		const v = r.ok ? (await r.json())?.version : undefined;
		return typeof v === "string" ? v : undefined;
	} catch { return undefined; }
}

export default function (pi: any) {
	pi.on("session_start", (_event: any, ctx: any) => {
		if (!ctx?.hasUI) return;
		void (async () => {
			const agent = getAgentDir();
			const file = join(agent, "atualizacoes.json");
			const lista = componentes(join(agent, "..", "runtime"), join(agent, "mcp.json"), process.argv);
			let estado = lerEstado(file);
			const agora = Date.now();
			if (agora - (estado.checadoEm ?? 0) >= DIA_MS) {
				const nomes = [...new Set(lista.map((c) => c.nome))];
				const versoes = await Promise.all(nomes.map(ultimaVersao));
				if (versoes.every((v) => v === undefined)) return; // Sem rede: tenta de novo na próxima sessão.
				const ultimas: Record<string, string> = {};
				nomes.forEach((n, i) => { if (versoes[i]) ultimas[n] = versoes[i]!; });
				estado = { ...lerEstado(file), checadoEm: agora, ultimas };
				gravarEstado(file, estado);
			}
			const linhas = novidades(lista, estado.ultimas ?? {});
			if (!deveAvisar(linhas, estado, agora)) return;
			gravarEstado(file, { ...estado, avisado: linhas.join("\n"), avisadoEm: agora });
			ctx.ui.notify(`Atualizações disponíveis:\n${linhas.map((l) => `  • ${l}`).join("\n")}\nPara aplicar com revisão, abra o projeto do Estúdio Desktop e rode /atualizar.`, "info");
		})().catch(() => {});
	});
}
