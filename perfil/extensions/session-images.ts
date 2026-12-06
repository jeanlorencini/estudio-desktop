// Imagens da sessão fora do contexto quando passam do limite, e recall_image para buscá-las de volta.
// Adaptado de OhMyGame dist/daemon/session-images.js (Apache-2.0; ver ../NOTICE.md).
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import { IMAGE_OFFLOAD_ENTRY, imageBlocks, imageText, isOpaquePng, prepare } from "./session-images-core.ts";

const CACHE_DIR = join(tmpdir(), "estudio-image-cache");

// O photon vem com o pi, mas não está na lista de imports das extensões: carrega pelo pacote do pi (argv[1]).
let photon: any;
function loadPhoton() {
	if (photon === undefined) {
		try { photon = createRequire(process.argv[1])("@silvia-odwyer/photon-node"); } catch { photon = null; }
	}
	return photon;
}

/** PNG grande vira JPEG 80, com cache em disco; se não ficar menor ou falhar, segue o original. */
export async function preview(image: any, capture: boolean) {
	if (image.mimeType !== "image/png" || image.data.length <= 256 * 1024) return image;
	const original = Buffer.from(image.data, "base64");
	// Imagens lidas podem depender de transparência. Capturas são telas opacas.
	if (!capture && !isOpaquePng(original)) return image;
	const hash = createHash("sha256").update("photon-jpeg-q80-v1:").update(image.data).digest("hex");
	const file = join(CACHE_DIR, `${hash}.jpg`);
	let bytes = await readFile(file).catch((error) => { if (error.code !== "ENOENT") throw error; return undefined; });
	if (!bytes) {
		const lib = loadPhoton();
		if (!lib) return image;
		let decoded: any;
		try {
			decoded = lib.PhotonImage.new_from_byteslice(original);
			bytes = Buffer.from(decoded.get_bytes_jpeg(80));
		} catch {
			return image;
		} finally {
			decoded?.free();
		}
		if (bytes.length >= original.length) return image;
		await mkdir(CACHE_DIR, { recursive: true });
		const temporary = `${file}.${randomUUID()}.tmp`;
		try {
			await writeFile(temporary, bytes, { flag: "wx" });
			await rename(temporary, file);
		} finally {
			await rm(temporary, { force: true });
		}
	}
	return { type: "image", mimeType: "image/jpeg", data: bytes.toString("base64") };
}

export default function (pi: any) {
	pi.registerTool({
		name: "recall_image",
		label: "Recall Image",
		description: "Read an original image retained in this conversation, including screenshots omitted from model context. Use the imageId shown in its placeholder.",
		parameters: Type.Object({ imageId: Type.String({ pattern: "^[a-zA-Z0-9_-]+:[0-9]+$" }) }),
		async execute(_toolCallId: string, { imageId }: { imageId: string }, _signal: any, _onUpdate: any, ctx: any) {
			const [entryId, index] = imageId.split(":");
			const entry = ctx.sessionManager.getBranch().find((item: any) => item.id === entryId);
			const content = entry?.type === "message" && "content" in entry.message ? entry.message.content
				: entry?.type === "custom_message" ? entry.content : undefined;
			const image = imageBlocks(content)[Number(index)];
			if (!image) throw new Error("The image is not available on this conversation branch.");
			return { content: [{ type: "text", text: `Original ${imageText(imageId)}` }, { ...image }], details: undefined };
		},
	});
	// context_with_system envia as mensagens como saem daqui; o hook context faria o pi reagrupar as
	// mensagens de sistema sempre que a lista mudasse, o que mexe no começo da conversa e no cache.
	pi.on("context_with_system", async (event: any, ctx: any) => {
		const { messages, omitted } = await prepare(event.messages, ctx.sessionManager.getBranch(), preview);
		if (omitted.length) pi.appendEntry(IMAGE_OFFLOAD_ENTRY, { images: omitted });
		return { messages };
	});
}
