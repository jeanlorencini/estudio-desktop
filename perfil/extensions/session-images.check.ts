// Rode: node perfil/extensions/session-images.check.ts CAMINHO_DO_RUNTIME_INSTALADO
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { IMAGE_OFFLOAD_ENTRY, isOpaquePng, omittedIds, prepare } from "./session-images-core.ts";

const img = (n: number, size = 100) => ({ type: "image", mimeType: "image/png", data: String(n).padEnd(size, "A") });
const same = async (image: any) => image;
const user = (t: number, content: any[]) => ({ role: "user", timestamp: t, content });
const tool = (t: number, name: string, content: any[]) => ({ role: "toolResult", timestamp: t, toolCallId: `c${t}`, toolName: name, content });
const entry = (id: string, message: any) => ({ type: "message", id, message });

// Cinco respostas com uma imagem cada, mais a mensagem do usuário com uma imagem.
const msgs = [
	tool(1, "read", [img(1)]),
	tool(2, "mcp__playwright__browser_take_screenshot", [img(2)]),
	tool(3, "read", [img(3)]),
	tool(4, "mcp__bgdesk__screenshot", [img(4)]),
	tool(5, "read", [img(5)]),
	user(6, [{ type: "text", text: "oi" }, img(6)]),
];
const branch = msgs.map((m, i) => entry(`e${i + 1}`, structuredClone(m)));
const texts = (m: any) => m.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("|");

// Abaixo do limite: nada sai, e cada imagem ganha o id da sessão.
const small = await prepare(structuredClone(msgs), branch, same);
assert.deepEqual(small.omitted, []);
assert.match(texts(small.messages[0]), /^Session image: e1:0\. Use recall_image/);

// Acima do limite alto (5 imagens > 4): sai até ficar no baixo (2). Protegidas: usuário (e6) e as 2 últimas respostas com imagem (e4, e5).
// Capturas saem primeiro (e2), depois as outras da mais antiga para a mais nova (e1, e3).
const limits = { highBytes: 1e9, lowBytes: 1e9, highCount: 4, lowCount: 2, requestBytes: 1e9 };
const cut = await prepare(structuredClone(msgs), branch, same, limits);
assert.deepEqual(cut.omitted, ["e2:0", "e1:0", "e3:0"]);
assert.match(texts(cut.messages[1]), /\[Image omitted from model context\. Session image: e2:0\./);
assert.equal(cut.messages[4].content.some((b: any) => b.type === "image"), true);
assert.equal(cut.messages[5].content.some((b: any) => b.type === "image"), true);

// Corte gravado: na próxima requisição as mesmas imagens continuam fora, com o mesmo texto, mesmo abaixo do limite.
const saved = [...branch, { type: "custom", id: "x", customType: IMAGE_OFFLOAD_ENTRY, data: { images: cut.omitted } }];
assert.deepEqual([...omittedIds(saved)], cut.omitted);
const again = await prepare(structuredClone(msgs), saved, same);
assert.deepEqual(again.omitted, []);
assert.deepEqual(again.messages, cut.messages);

// Mensagem sem entrada correspondente na sessão: fica sem id e nunca é cortada.
const orphan = await prepare([tool(9, "read", [img(9)])], [], same, { ...limits, highCount: 0, lowCount: 0 });
assert.deepEqual(orphan.omitted, []);

// PNG: opaco (RGB, sem tRNS) e com alfa (RGBA).
const png = (colorType: number) => {
	const ihdr = Buffer.alloc(25);
	ihdr.writeUInt32BE(13, 0); ihdr.write("IHDR", 4, "ascii"); ihdr[8 + 9] = colorType;
	const idat = Buffer.alloc(12); idat.write("IDAT", 4, "ascii");
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, idat]);
};
assert.equal(isOpaquePng(png(2)), true);
assert.equal(isOpaquePng(png(6)), false);

// O photon do pi existe e converte para JPEG.
const runtime = process.argv[2];
assert(runtime, "Informe o caminho do runtime instalado pelo setup.");
const fromPi = createRequire(resolve(runtime, "node_modules/@earendil-works/pi-coding-agent/package.json"));
const { PhotonImage } = fromPi("@silvia-odwyer/photon-node");
const raw = new Uint8Array(64 * 64 * 4).fill(200);
const pic = new PhotonImage(raw, 64, 64);
const pngBytes = Buffer.from(pic.get_bytes());
pic.free();
const back = PhotonImage.new_from_byteslice(pngBytes);
const jpeg = Buffer.from(back.get_bytes_jpeg(80));
back.free();
assert.equal(jpeg[0] === 0xff && jpeg[1] === 0xd8, true);
console.log("session-images: ok");
