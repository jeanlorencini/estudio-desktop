import test from "node:test";
import assert from "node:assert/strict";
import { strings } from "../src/strings.js";
import { noteHtml } from "../src/render.js";

test("rótulos da interface", () => {
  assert.equal(strings.addButton, "Adicionar");
  assert.equal(strings.empty, "Nenhuma nota ainda.");
});

test("nota feita aparece marcada", () => {
  const html = noteHtml({ id: 3, texto: "Pagar conta", tags: ["casa"], feita: true });
  assert.match(html, /class="note done"/);
  assert.match(html, /checked/);
  assert.match(html, /Pagar conta/);
  assert.match(html, /#casa/);
});
