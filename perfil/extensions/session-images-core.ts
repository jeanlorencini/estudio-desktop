// Orçamento de imagens no contexto do modelo, adaptado de OhMyGame dist/daemon/session-images.js
// (Apache-2.0; ver ../NOTICE.md). Lá o corte age no payload de cada provedor; aqui age nas mensagens
// do pi, porque o estúdio fala com um provedor só.
export const IMAGE_OFFLOAD_ENTRY = "estudio-image-offload-v1";
export const LIMITS = {
	highBytes: 20 * 1024 * 1024,
	lowBytes: 10 * 1024 * 1024,
	highCount: 64,
	lowCount: 32,
	requestBytes: 32 * 1024 * 1024,
};
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

type Image = { type: "image"; data: string; mimeType: string };
export type Preview = (image: Image, capture: boolean) => Promise<Image>;

const object = (value: any) => !!value && typeof value === "object" && !Array.isArray(value);
export const imageBlocks = (content: any): Image[] => Array.isArray(content)
	? content.filter((block) => object(block) && block.type === "image" && typeof block.data === "string" && typeof block.mimeType === "string") : [];
export const imageText = (id: string) => `Session image: ${id}. Use recall_image with this imageId to inspect the original again.`;
const omittedText = (id: string) => `[Image omitted from model context. ${imageText(id)}]`;
const messageKey = (message: any) => JSON.stringify([message.role === "custom" ? "user" : message.role, message.timestamp, message.toolCallId]);
// As capturas do Playwright e do BgDesk fazem aqui o papel das capturas de jogo (game_use) do OhMyGame.
export const isCapture = (message: any) => message.role === "toolResult" && /^mcp__(playwright|bgdesk)__/.test(message.toolName ?? "");

/** Ids de imagens já tiradas do contexto neste ramo: continuam fora, para o começo da conversa não mudar. */
export function omittedIds(branch: any[]): Set<string> {
	return new Set(branch.flatMap((entry) => entry.type === "custom" && entry.customType === IMAGE_OFFLOAD_ENTRY && Array.isArray(entry.data?.images)
		? entry.data.images.filter((id: any) => typeof id === "string") : []));
}

/**
 * Marca cada imagem com o id da sessão, converte as capturas e as imagens do read, repõe os cortes já
 * gravados e, acima do limite alto, tira as imagens mais antigas até ficar abaixo do limite baixo.
 * Ficam protegidas a última mensagem do usuário e as duas últimas respostas de ferramenta com imagem.
 */
export async function prepare(messages: any[], branch: any[], preview: Preview, limits = LIMITS): Promise<{ messages: any[]; omitted: string[] }> {
	const sources = new Map<string, { id: string; images: Image[] }[]>();
	for (const entry of branch) {
		const message = entry.type === "message" && "content" in entry.message ? entry.message
			: entry.type === "custom_message" ? { role: "user", timestamp: Date.parse(entry.timestamp), content: entry.content } : undefined;
		const images = message ? imageBlocks(message.content) : [];
		if (!images.length) continue;
		const bucket = sources.get(messageKey(message)) ?? [];
		bucket.push({ id: entry.id, images });
		sources.set(messageKey(message), bucket);
	}
	const before = omittedIds(branch);
	const used = new Set<string>();
	const occurrences: { id: string; content: any[]; image: Image; capture: boolean }[] = [];
	const lastUser = messages.findLastIndex((message) => message.role === "user");
	const recentImages = messages.map((message, index) => message.role === "toolResult" && imageBlocks(message.content).length ? index : -1)
		.filter((index) => index >= 0).slice(-2);
	const out: any[] = [];
	for (let messageIndex = 0; messageIndex < messages.length; messageIndex++) {
		const message = messages[messageIndex];
		const images = message.role === "system" || message.role === "assistant" ? [] : imageBlocks(message.content);
		if (!images.length) {
			out.push(message);
			continue;
		}
		const source = sources.get(messageKey(message))?.find(({ id, images: original }) => !used.has(id)
			&& original.length === images.length
			&& original.every((image, index) => image.data === images[index].data && image.mimeType === images[index].mimeType));
		if (source) used.add(source.id);
		let index = 0;
		let convertedRead = false;
		const content: any[] = [];
		for (const block of message.content) {
			if (block.type !== "image") {
				content.push(block);
				continue;
			}
			const id = source ? `${source.id}:${index}` : undefined;
			index++;
			const capture = isCapture(message);
			const read = message.role === "toolResult" && message.toolName === "read";
			const image = capture || read ? await preview(block, capture) : block;
			if (read && image.mimeType !== block.mimeType) convertedRead = true;
			if (id) {
				content.push({ type: "text", text: imageText(id) });
				if (before.has(id)) {
					content.push({ type: "text", text: omittedText(id) });
					continue;
				}
				if (messageIndex !== lastUser && !recentImages.includes(messageIndex)) occurrences.push({ id, content, image, capture });
			}
			content.push(image);
		}
		out.push({ ...message, content: convertedRead ? content.map((block) => block.type === "text"
			? { ...block, text: block.text.replace("Read image file [image/png]", "Read image file [image/jpeg]") } : block) : content });
	}
	const all = out.flatMap((message) => message.role === "system" || message.role === "assistant" ? [] : imageBlocks(message.content));
	let bytes = all.reduce((total, image) => total + Buffer.byteLength(image.data), 0);
	let count = all.length;
	const requestBytes = () => Buffer.byteLength(JSON.stringify(out));
	if (bytes <= limits.highBytes && count <= limits.highCount && requestBytes() <= limits.requestBytes) return { messages: out, omitted: [] };
	const omitted: string[] = [];
	// Ordem estável: capturas primeiro, e dentro de cada grupo da mais antiga para a mais nova.
	for (const { id, content, image } of [...occurrences].sort((a, b) => Number(!a.capture) - Number(!b.capture))) {
		if (bytes <= limits.lowBytes && count <= limits.lowCount && requestBytes() <= limits.requestBytes) break;
		content.splice(content.indexOf(image), 1, { type: "text", text: omittedText(id) });
		omitted.push(id);
		bytes -= Buffer.byteLength(image.data);
		count--;
	}
	return { messages: out, omitted };
}

/** PNG com canal alfa ou transparência de paleta fica como está. */
export function isOpaquePng(bytes: Buffer): boolean {
	if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.toString("ascii", 12, 16) !== "IHDR") return false;
	if (![0, 2, 3].includes(bytes[25])) return false;
	for (let offset = 8; offset + 12 <= bytes.length;) {
		const end = offset + bytes.readUInt32BE(offset) + 12;
		if (end > bytes.length) return false;
		const type = bytes.toString("ascii", offset + 4, offset + 8);
		if (type === "tRNS") return false;
		if (type === "IDAT") return true;
		offset = end;
	}
	return false;
}
