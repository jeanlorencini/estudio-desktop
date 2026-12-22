// Injeta o índice da memória entre projetos como mensagem oculta: na primeira mensagem da conversa,
// depois de uma compactação ou de /tree, e quando o índice muda. Configuração em `memoria.json` no
// perfil (ou no arquivo de ESTUDIO_MEMORIA_CONFIG, usado nos testes). Sem configuração, não faz nada.
import { homedir } from "node:os";
import { join } from "node:path";
import { currentBlock } from "./memoria-core.ts";

export const configPath = (env: Record<string, string | undefined> = process.env) =>
	env.ESTUDIO_MEMORIA_CONFIG || join(env.ESTUDIO || join(homedir(), ".pi-estudio"), "memoria.json");

export function wire(pi: any, file: () => string) {
	let last: string | undefined;
	const forget = () => {
		last = undefined;
	};
	pi.on("session_start", forget);
	pi.on("session_compact", forget);
	pi.on("session_tree", forget);
	pi.on("before_agent_start", (event: any) => {
		if (event.messageType !== "user") return;
		const block = currentBlock(file());
		if (!block || block.key === last) return;
		last = block.key;
		return { message: { customType: "memoria", content: block.text, display: false } };
	});
}

export default function (pi: any) {
	wire(pi, () => configPath());
}
