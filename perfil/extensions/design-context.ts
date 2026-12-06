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

export function designMetadata(cwd: string, hadDesign: boolean): { text: string; hasDesign: boolean } {
	let markdown: string;
	try {
		markdown = readFileSync(join(cwd, SOURCE), "utf8");
	} catch (cause: any) {
		if (cause?.code !== "ENOENT")
			return { text: `The current design document could not be read: ${cause?.message ?? cause}. Inspect ${SOURCE} if it is relevant to the request; do not assume an earlier snapshot is current.`, hasDesign: hadDesign };
		if (hadDesign) return { text: `This project currently has no saved main design in ${SOURCE}. Do not rely on an earlier document snapshot as the current design.`, hasDesign: false };
		return { text: ["No main design document is selected.", READ].join("\n"), hasDesign: false };
	}
	const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() || "DESIGN.md";
	const revision = createHash("sha256").update(markdown).digest("hex");
	return { text: [`Project design: ${JSON.stringify(title)}. Source: ${SOURCE}. Revision: ${revision}.`, READ].join("\n"), hasDesign: true };
}

export function withEditorContext(text: string, projectDesign: string): string {
	return `${text}${OPENING}${JSON.stringify({ instruction: INSTRUCTION, items: [], projectDesign })}${CLOSING}`;
}

export default function (pi: any) {
	let hadDesign = false;
	pi.on("input", (event: any, ctx: any) => {
		if (!event.text?.trim()) return;
		const meta = designMetadata(ctx.cwd, hadDesign);
		hadDesign = meta.hasDesign;
		return { action: "transform", text: withEditorContext(event.text, meta.text) };
	});
}
