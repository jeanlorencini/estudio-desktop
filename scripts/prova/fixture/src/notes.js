// "Comprar pão #mercado #hoje" -> { texto: "Comprar pão", tags: ["mercado", "hoje"] }
export function parseInput(input) {
  const tags = [];
  const texto = input
    .replace(/#([\p{L}\p{N}_-]+)/gu, (_, tag) => {
      tags.push(tag);
      return "";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { texto, tags };
}

export function createNote(input, id = Date.now()) {
  const { texto, tags } = parseInput(input);
  if (!texto) return null;
  return { id, texto, tags, feita: false };
}

export function filterNotes(notes, query) {
  const q = query.trim();
  if (!q) return notes;
  return notes.filter((n) => n.texto.includes(q) || n.tags.some((t) => t.includes(q)));
}
