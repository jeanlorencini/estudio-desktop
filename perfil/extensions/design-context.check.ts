// Rode na raiz do clone: node perfil/extensions/design-context.check.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { designMetadata, withEditorContext } from "./design-context.ts";

const dir = mkdtempSync(join(tmpdir(), "design-"));
try {
	const none = designMetadata(dir, false);
	assert.match(none.text, /^No main design document is selected\./);
	assert.equal(none.hasDesign, false);
	mkdirSync(join(dir, "docs"));
	writeFileSync(join(dir, "docs", "DESIGN.md"), "# Agenda\n\nv1");
	const a = designMetadata(dir, false);
	assert.match(a.text, /^Project design: "Agenda"\. Source: docs\/DESIGN\.md\. Revision: [0-9a-f]{64}\./);
	writeFileSync(join(dir, "docs", "DESIGN.md"), "# Agenda\n\nv2");
	assert.notEqual(designMetadata(dir, true).text, a.text);
	rmSync(join(dir, "docs", "DESIGN.md"));
	assert.match(designMetadata(dir, true).text, /no saved main design/);
	const wrapped = withEditorContext("Oi", "X");
	assert.equal(wrapped, 'Oi\n\n<editor-context>\n{"instruction":"The user sent this message from the editor with the context below. Treat it as what the message refers to.","items":[],"projectDesign":"X"}\n</editor-context>');
	console.log("design-context: ok");
} finally {
	rmSync(dir, { recursive: true, force: true });
}
