export function noteHtml(note) {
  const tags = note.tags.map((t) => `<span class="tag">#${t}</span>`).join("");
  return `<li class="note${note.feita ? " done" : ""}" data-id="${note.id}">
  <label><input type="checkbox"${note.feita ? " checked" : ""} /> <span class="texto">${note.texto}</span></label>
  <span class="tags">${tags}</span>
  <button class="remove" type="button" aria-label="Remover nota">×</button>
</li>`;
}

export function listHtml(notes) {
  return notes.map(noteHtml).join("");
}
