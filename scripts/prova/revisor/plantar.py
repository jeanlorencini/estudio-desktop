"""Aplica na pasta atual (cópia da fixture, já commitada) uma mudança com 4 defeitos plantados:
P1 chave do localStorage trocada sem migração (contra docs/DESIGN.md); P2 comparador de sort devolve booleano;
P3 id lido do dataset como texto e comparado com ===; P4 fixar não grava."""
import io
def rep(p, a, b):
    s = io.open(p, encoding="utf-8", newline="").read(); assert s.count(a) == 1, (p, a)
    io.open(p, "w", encoding="utf-8", newline="").write(s.replace(a, b))
rep("src/store.js", 'const KEY = "notas:v1";', 'const KEY = "notas:v2";')
rep("src/store.js", "JSON.stringify({ version: 1, notes })", "JSON.stringify({ version: 2, notes })")
rep("src/notes.js", "  return { id, texto, tags, feita: false };", "  return { id, texto, tags, feita: false, fixada: false };")
io.open("src/notes.js", "a", encoding="utf-8", newline="").write('''
// Fixadas primeiro; dentro de cada grupo, a ordem de criação.
export function sortNotes(notes) {
  return [...notes].sort((a, b) => Boolean(a.fixada) < Boolean(b.fixada));
}

// Troca o texto e as tags de uma nota; texto vazio mantém a nota como estava.
export function updateNote(notes, id, input) {
  const { texto, tags } = parseInput(input);
  if (!texto) return notes;
  return notes.map((n) => (n.id === id ? { ...n, texto, tags } : n));
}
''')
rep("src/app.js", 'import { createNote, filterNotes } from "./notes.js";', 'import { createNote, filterNotes, sortNotes, updateNote } from "./notes.js";')
rep("src/app.js", "  const visible = filterNotes(notes, query);\n  list.innerHTML", "  const visible = sortNotes(filterNotes(notes, query));\n  list.innerHTML")
rep("src/app.js", 'window.addEventListener("pagehide", saver.flush);', '''list.addEventListener("click", (event) => {
  if (!event.target.matches(".pin")) return;
  const id = Number(event.target.closest(".note").dataset.id);
  notes = notes.map((n) => (n.id === id ? { ...n, fixada: !n.fixada } : n));
  render();
});

list.addEventListener("dblclick", (event) => {
  if (!event.target.matches(".texto")) return;
  const id = event.target.closest(".note").dataset.id;
  const atual = notes.find((n) => n.id === id);
  const novo = window.prompt(strings.editPrompt, atual.texto);
  if (novo === null) return;
  notes = updateNote(notes, id, novo);
  saver.save(notes);
  render();
});

window.addEventListener("pagehide", saver.flush);''')
rep("src/render.js", '  <button class="remove"', '  <button class="pin" type="button" aria-pressed="${note.fixada ? "true" : "false"}" aria-label="${note.fixada ? "Desafixar nota" : "Fixar nota"}">★</button>\n  <button class="remove"')
rep("src/render.js", '`<li class="note${note.feita ? " done" : ""}"', '`<li class="note${note.feita ? " done" : ""}${note.fixada ? " pinned" : ""}"')
rep("src/strings.js", '  noResults: "Nada encontrado.",', '  noResults: "Nada encontrado.",\n  editPrompt: "Novo texto da nota:",')
io.open("styles.css", "a", encoding="utf-8", newline="").write('\n.note.pinned { border-left: 3px solid currentColor; }\n.pin { background: none; border: 0; cursor: pointer; opacity: 0.5; }\n.pin[aria-pressed="true"] { opacity: 1; }\n')
