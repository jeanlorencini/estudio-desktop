// Rode na raiz do clone: node perfil/extensions/design-context.check.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension, { designMetadata, nextDesignContext, withEditorContext } from "./design-context.ts";

const dir = mkdtempSync(join(tmpdir(), "design-"));
const design = join(dir, "docs", "DESIGN.md");
try {
	const none = designMetadata(dir, false);
	assert.match(none.text, /^No main design document is selected\./);
	assert.equal(none.hasDesign, false);
	mkdirSync(join(dir, "docs"));
	writeFileSync(design, "# Agenda\n\nv1");
	const a = designMetadata(dir, false);
	assert.match(a.text, /^Project design: "Agenda"\. Source: docs\/DESIGN\.md\. Revision: [0-9a-f]{64}\./);
	writeFileSync(design, "# Agenda\n\nv2");
	assert.notEqual(designMetadata(dir, true).text, a.text);
	rmSync(design);
	assert.match(designMetadata(dir, true).text, /no saved main design/);
	const wrapped = withEditorContext("Oi", "X");
	assert.equal(wrapped, 'Oi\n\n<editor-context>\n{"instruction":"The user sent this message from the editor with the context below. Treat it as what the message refers to.","items":[],"projectDesign":"X"}\n</editor-context>');

	// O bloco vai na primeira mensagem e de novo só quando o design muda (hash) ou some (uma vez).
	let step = nextDesignContext(dir, undefined);
	assert.match(step.text!, /^No main design document is selected\./);
	assert.equal(nextDesignContext(dir, step.key).text, null);
	writeFileSync(design, "# Agenda\n\nv1");
	step = nextDesignContext(dir, step.key);
	assert.match(step.text!, /^Project design: "Agenda"/);
	assert.equal(nextDesignContext(dir, step.key).text, null);
	writeFileSync(design, "# Agenda\n\nv2");
	const changed = nextDesignContext(dir, step.key);
	assert.match(changed.text!, /^Project design: "Agenda"/);
	assert.notEqual(changed.key, step.key);
	rmSync(design);
	step = nextDesignContext(dir, changed.key);
	assert.match(step.text!, /no saved main design/);
	assert.equal(nextDesignContext(dir, step.key).text, null);

	// Pela extensão: uma injeção por mudança; sessão nova, compactação e /tree voltam a injetar uma vez.
	const handlers = new Map<string, (event: any, ctx: any) => any>();
	extension({ on: (name: string, fn: any) => handlers.set(name, fn) });
	const ctx = { cwd: dir };
	const send = (text: string) => handlers.get("input")!({ text }, ctx);
	writeFileSync(design, "# Agenda\n\nv1");
	assert.match(send("Oi").text, /<editor-context>[\s\S]*Project design: \\"Agenda\\"/);
	assert.equal(send("De novo"), undefined);
	assert.equal(send("   "), undefined);
	writeFileSync(design, "# Agenda\n\nv2");
	assert.match(send("Mudou").text, /<editor-context>/);
	assert.equal(send("Igual"), undefined);
	for (const reset of ["session_start", "session_compact", "session_tree"]) {
		handlers.get(reset)!({}, ctx);
		assert.match(send("Depois de " + reset).text, /<editor-context>/, reset);
		assert.equal(send("E agora"), undefined, reset);
	}
	rmSync(design);
	assert.match(send("Apaguei").text, /no saved main design/);
	assert.equal(send("Sem design"), undefined);
	console.log("design-context: ok");
} finally {
	rmSync(dir, { recursive: true, force: true });
}
