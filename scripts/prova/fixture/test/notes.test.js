import test from "node:test";
import assert from "node:assert/strict";
import { parseInput, createNote, filterNotes } from "../src/notes.js";

test("separa texto e tags", () => {
  assert.deepEqual(parseInput("Comprar pão #mercado #hoje"), { texto: "Comprar pão", tags: ["mercado", "hoje"] });
});

test("nota sem texto é ignorada", () => {
  assert.equal(createNote("  #so-tag "), null);
});

test("filtra por texto e por tag", () => {
  const notes = [createNote("Comprar pão #mercado", 1), createNote("Ligar para Ana", 2)];
  assert.deepEqual(filterNotes(notes, "Ana").map((n) => n.id), [2]);
  assert.deepEqual(filterNotes(notes, "merc").map((n) => n.id), [1]);
  assert.equal(filterNotes(notes, "  ").length, 2);
});
