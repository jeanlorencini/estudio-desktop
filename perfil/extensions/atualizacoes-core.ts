// Núcleo do aviso de atualizações: junta as versões em uso dos componentes fixados e compara com o npm.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type Componente = { nome: string; versao: string; origem: string };
export type Estado = { checadoEm?: number; ultimas?: Record<string, string>; avisado?: string; avisadoEm?: number };
export const DIA_MS = 24 * 60 * 60 * 1000;
// O preload do app exige a versão exata do Pi: subir o Pi pede instalador novo.
export const EXIGE_APP = new Set(["@earendil-works/pi-coding-agent"]);

const ler = (file: string) => {
	try { return JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; }
};

/** runtime: pasta `runtime` do perfil. mcpJson: `agent/mcp.json`. argv: o do Pi (extensões `npm:nome@versão`). */
export function componentes(runtime: string, mcpJson: string, argv: string[]): Componente[] {
	const lista: Componente[] = [];
	const add = (nome: string, versao: unknown, origem: string) => {
		if (typeof versao !== "string") return;
		const igual = lista.find((c) => c.nome === nome && c.versao === versao);
		if (!igual) lista.push({ nome, versao, origem });
		else if (!igual.origem.split(", ").includes(origem)) igual.origem += `, ${origem}`;
	};
	for (const nome of Object.keys(ler(join(runtime, "package.json"))?.dependencies ?? {}))
		add(nome, ler(join(runtime, "node_modules", nome, "package.json"))?.version, "runtime do perfil");
	// O mcp.json pode apontar para pacotes fora do runtime (os globais do npm): vale a versão que ele executa.
	for (const server of Object.values<any>(ler(mcpJson)?.mcpServers ?? {})) {
		for (const arg of Array.isArray(server?.args) ? server.args : []) {
			const m = typeof arg === "string" && /^(.*[\\/]node_modules[\\/])(@[^\\/]+[\\/][^\\/]+|[^@\\/][^\\/]*)[\\/]/.exec(arg);
			if (!m) continue;
			const manifesto = join(m[1], m[2], "package.json");
			if (existsSync(manifesto)) add(m[2].replace("\\", "/"), ler(manifesto)?.version, "agent/mcp.json");
		}
	}
	for (const arg of argv) {
		const m = /^npm:((?:@[^/@]+\/)?[^/@]+)@(\d[^\s]*)$/.exec(arg);
		if (m) add(m[1], m[2], "estudio.cmd");
	}
	return lista;
}

const partes = (v: string) => v.split("-")[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
export function maisNova(nova: string, atual: string): boolean {
	const [a, b] = [partes(nova), partes(atual)];
	for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
	return false;
}

export function novidades(lista: Componente[], ultimas: Record<string, string>): string[] {
	return lista
		.filter((c) => ultimas[c.nome] && maisNova(ultimas[c.nome], c.versao))
		.map((c) => `${c.nome} ${c.versao} → ${ultimas[c.nome]} (${c.origem}${EXIGE_APP.has(c.nome) ? ", exige app novo" : ""})`);
}

/** Avisa quando a lista muda, e de novo no máximo uma vez por dia enquanto houver novidade. */
export function deveAvisar(linhas: string[], estado: Estado, agora: number): boolean {
	if (!linhas.length) return false;
	return estado.avisado !== linhas.join("\n") || agora - (estado.avisadoEm ?? 0) >= DIA_MS;
}

export const urlNpm = (nome: string) => `https://registry.npmjs.org/${nome.replace("/", "%2f")}/latest`;
