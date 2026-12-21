/**
 * No terminal, faz o papel do `builtin:mcp` do Pi 1.8.0, com uma diferença: cada servidor stdio só sobe na
 * primeira chamada, porque o handshake vem do cache (`sob-demanda.js`, cópia do módulo da ponte do Desktop).
 * No Desktop, o preload dos Complementos tira esta extensão e põe a ponte no lugar. O `--no-mcp` que ele
 * acrescenta também a desliga, para que ela nunca conecte servidores fora da seleção do painel.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { sobDemanda } from "./sob-demanda.js";

const PI = "@earendil-works/pi-coding-agent";

function piPackageDir(entry: string): string | undefined {
	for (let dir = dirname(realpathSync(entry)); dir !== dirname(dir); dir = dirname(dir)) {
		const file = join(dir, "package.json");
		if (existsSync(file) && JSON.parse(readFileSync(file, "utf8")).name === PI) return dir;
	}
}

export default function (pi: any) {
	const args = process.argv.slice(2);
	const end = args.indexOf("--");
	if ((end < 0 ? args : args.slice(0, end)).includes("--no-mcp")) return;
	const dir = process.argv[1] && piPackageDir(process.argv[1]);
	if (!dir) throw new Error("mcp-sob-demanda: pacote do Pi não encontrado");
	// Mesma compilação do Pi para extensão, configuração e transporte, como na ponte do Desktop.
	const installed = (rel: string) => createRequire(import.meta.url)(join(dir, "dist", rel));
	const { createMcpExtension } = installed("extensions/mcp/index.js");
	const { createDefaultTransport } = installed("extensions/mcp/runtime.js");
	const { getAgentDir } = installed("config.js");
	const cache = join(getAgentDir(), "mcp-sob-demanda");
	return createMcpExtension({
		createTransport(entry: any, cwd: string, authProvider: unknown) {
			const create = () => createDefaultTransport(entry, cwd, authProvider);
			if (typeof entry.config?.command !== "string") return create();
			return sobDemanda({ dir: cache, entry, cwd, create });
		},
	})(pi);
}
