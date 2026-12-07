const KEY = "notas:v1";

export function load(storage = globalThis.localStorage) {
  const raw = storage.getItem(KEY);
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data.notes) ? data.notes : [];
  } catch {
    return [];
  }
}

export function save(notes, storage = globalThis.localStorage) {
  storage.setItem(KEY, JSON.stringify({ version: 1, notes }));
}

// Agrupa gravações seguidas; flush() grava na hora (usado ao sair da página).
export function createSaver(storage = globalThis.localStorage, delay = 300) {
  let pending = null;
  let timer = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending) save(pending, storage);
    pending = null;
  };
  return {
    save(notes) {
      pending = notes;
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, delay);
    },
    flush,
  };
}
