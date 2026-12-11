// Contexto de design por mensagem, adaptado de OhMyGame dist/daemon/game-design-context.js e
// prompt-context.js (Apache-2.0; ver ../NOTICE.md): o canvas vira docs/DESIGN.md.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "docs/DESIGN.md";
const OPENING = "\n\n<editor-context>\n";
const CLOSING = "\n</editor-context>";
const INSTRUCTION = "The user sent this message from the editor with the context below. Treat it as what the message refers to.";
const READ = "Read relevant design documents for the requested work. A project's main design document guides implementation. Read actual image files to inspect visuals. Reread current files before editing. Casual conversation needs no design reads.";

export function designMetadata(cwd: string, hadDesign: boolean): { text: string; hasDesign: boolean; key: string } {
	let markdown: string;
	try {
		markdown = readFileSync(join(cwd, SOURCE), "utf8");
	} catch (cause: any) {
		if (cause?.code !== "ENOENT")
			return { text: `The current design document could not be read: ${cause?.message ?? cause}. Inspect ${SOURCE} if it is relevant to the request; do not assume an earlier snapshot is current.`, hasDesign: hadDesign, key: "error" };
		if (hadDesign) return { text: `This project currently has no saved main design in ${SOURCE}. Do not rely on an earlier document snapshot as the current design.`, hasDesign: false, key: "none" };
		return { text: ["No main design document is selected.", READ].join("\n"), hasDesign: false, key: "none" };
	}
	const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() || "DESIGN.md";
	const revision = createHash("sha256").update(markdown).digest("hex");
	return { text: [`Project design: ${JSON.stringify(title)}. Source: ${SOURCE}. Revision: ${revision}.`, READ].join("\n"), hasDesign: true, key: revision };
}

/**
 * O que injetar agora, dado o estado da última injeção (`last`, undefined no começo): o texto só
 * quando o estado mudou (primeira mensagem, outra revisão, design removido ou ilegível); senão, null.
 * O modelo já tem o bloco anterior na conversa, e repeti-lo em toda mensagem só gasta tokens.
 */
export function nextDesignContext(cwd: string, last: string | undefined): { text: string | null; key: string } {
	const meta = designMetadata(cwd, last !== undefined && /^[0-9a-f]{64}$/.test(last));
	return { text: meta.key === last ? null : meta.text, key: meta.key };
}

export function withEditorContext(text: string, projectDesign: string): string {
	return `${text}${OPENING}${JSON.stringify({ instruction: INSTRUCTION, items: [], projectDesign })}${CLOSING}`;
}

export default function (pi: any) {
	let last: string | undefined;
	// Sessão nova ou retomada, compactação e /tree podem tirar o bloco anterior do contexto: injeta de novo uma vez.
	const forget = () => {
		last = undefined;
	};
	pi.on("session_start", forget);
	pi.on("session_compact", forget);
	pi.on("session_tree", forget);
	pi.on("input", (event: any, ctx: any) => {
		if (!event.text?.trim()) return;
		const next = nextDesignContext(ctx.cwd, last);
		last = next.key;
		if (next.text === null) return;
		return { action: "transform", text: withEditorContext(event.text, next.text) };
	});
}
