import { strings } from "./strings.js";
import { load, createSaver } from "./store.js";
import { createNote, filterNotes } from "./notes.js";
import { listHtml } from "./render.js";

const form = document.querySelector("#nova");
const input = document.querySelector("#texto");
const search = document.querySelector("#busca");
const list = document.querySelector("#lista");
const empty = document.querySelector("#vazio");

document.querySelector("#adicionar").textContent = strings.addButton;
search.placeholder = strings.searchPlaceholder;

const saver = createSaver();
let notes = load();
let query = "";

function render() {
  const visible = filterNotes(notes, query);
  list.innerHTML = listHtml(visible);
  empty.hidden = visible.length > 0;
  empty.textContent = notes.length ? strings.noResults : strings.empty;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const note = createNote(input.value);
  if (!note) return;
  notes.push(note);
  saver.save(notes);
  input.value = "";
  render();
});

search.addEventListener("input", () => {
  query = search.value;
  render();
});

list.addEventListener("change", (event) => {
  if (!event.target.matches("input[type=checkbox]")) return;
  const id = Number(event.target.closest(".note").dataset.id);
  const visible = filterNotes(notes, query);
  const note = visible.find((n) => n.id === id);
  note.feita = event.target.checked;
  saver.save(visible);
  render();
});

list.addEventListener("click", (event) => {
  if (!event.target.matches(".remove")) return;
  const id = Number(event.target.closest(".note").dataset.id);
  notes = notes.filter((n) => n.id !== id);
  saver.save(notes);
  render();
});

window.addEventListener("pagehide", saver.flush);

render();
