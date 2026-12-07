import test from "node:test";
import assert from "node:assert/strict";
import { load, save, createSaver } from "../src/store.js";

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

test("grava e carrega notas", () => {
  const storage = memoryStorage();
  save([{ id: 1, texto: "a", tags: [], feita: false }], storage);
  assert.equal(load(storage)[0].texto, "a");
});

test("dados corrompidos viram lista vazia", () => {
  const storage = memoryStorage();
  storage.setItem("notas:v1", "{");
  assert.deepEqual(load(storage), []);
});

test("flush grava o que está pendente", () => {
  const storage = memoryStorage();
  const saver = createSaver(storage, 10_000);
  saver.save([{ id: 1, texto: "b", tags: [], feita: false }]);
  assert.deepEqual(load(storage), []);
  saver.flush();
  assert.equal(load(storage).length, 1);
});
