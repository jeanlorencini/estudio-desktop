'use strict';
// O banco privado guarda IDs e escolhas, nunca definições, comandos, headers ou tokens de MCP.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const hint = require('./public-error.cjs');

const APP = 0x45535443, MAX = 8 * 1024 * 1024;
const has = (o, k) => Object.hasOwn(o, k);
const key = s => process.platform === 'win32' ? path.normalize(s).toLowerCase() : path.normalize(s);
const legacyKey = s => path.normalize(s).replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();
function localPath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.split(/[\\/]/).includes('..') || /[\0-\x1f]/.test(value)) throw hint('Escolha uma pasta local com caminho absoluto.');
  if (process.platform === 'win32') {
    value = value.replace(/^\\\\\?\\([a-z]:\\)/i, '$1');
    if (!/^[a-z]:[\\/]/i.test(value) || /[<>:"|?*]/.test(value.slice(2))) throw hint('Escolha uma pasta de um disco local.');
  }
  return path.resolve(value);
}
function plainDir(value, create = false) {
  const dir = localPath(value), parent = path.dirname(dir);
  if (parent !== dir && !plainDir(parent, create)) return false;
  let st = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!st && create) {
    try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (err) { if (err.code !== 'EEXIST') throw err; }
    st = fs.lstatSync(dir);
  }
  if (st && !st.isDirectory()) throw hint('A biblioteca precisa de uma pasta comum, sem atalhos ou junções.');
  return Boolean(st);
}
function regular(file, limit = MAX) {
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (st && (!st.isFile() || st.nlink !== 1 || st.size > limit)) throw hint('Arquivo de preferências inválido. A biblioteca foi preservada.');
  return Boolean(st);
}
function legacy(storeDir) {
  const file = path.join(storeDir, 'addons.json');
  if (!plainDir(storeDir) || !regular(file)) return { items: {}, skills: {} };
  const invalid = 'O cadastro da versão anterior é inválido. Corrija addons.json nas preferências do Desktop; nada foi substituído.';
  let data; try { data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { throw hint(invalid); }
  const obj = v => Boolean(v && typeof v === 'object' && !Array.isArray(v));
  if (!obj(data?.items) || !obj(data.skills) || Object.entries(data.items).some(([id, d]) => !/^[a-f0-9]{16}$/.test(id) || !obj(d) ||
      !['skill', 'stdio', 'http'].includes(d.kind) || typeof d.source !== 'string' || typeof d.name !== 'string' || (d.args !== undefined && (!Array.isArray(d.args) || !d.args.every(a => typeof a === 'string')))) ||
      Object.values(data.skills).some(ids => !Array.isArray(ids) || !ids.every(id => typeof id === 'string'))) throw hint(invalid);
  return data;
}
function open(storeDir, write) {
  const dir = localPath(storeDir);
  if (!plainDir(dir, write)) return;
  const file = path.join(dir, 'catalogo.sqlite3'), exists = regular(file);
  if (!exists && !write) return;
  for (const suffix of ['-journal', '-shm', '-wal']) regular(file + suffix, 32 * 1024 * 1024);
  const db = new DatabaseSync(file, { readOnly: !write, enableLoadExtension: false });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000;');
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    const { application_id: app } = db.prepare('PRAGMA application_id').get();
    if (!app && write && !db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get()) {
      db.exec(`PRAGMA application_id=${APP}; PRAGMA user_version=1;
        CREATE TABLE roots (key TEXT PRIMARY KEY, path TEXT NOT NULL) STRICT;
        CREATE TABLE projects (key TEXT PRIMARY KEY, revision INTEGER NOT NULL) STRICT;
        CREATE TABLE choices (project TEXT NOT NULL, id TEXT NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
          name TEXT NOT NULL, kind TEXT NOT NULL, origin TEXT NOT NULL, PRIMARY KEY(project,id)) STRICT;
        COMMIT; BEGIN IMMEDIATE;`); // um primeiro pedido rejeitado não deixa um arquivo vazio e ilegível
    } else if (app !== APP || db.prepare('PRAGMA user_version').get().user_version !== 1) throw Error('Formato de catálogo incompatível.');
    return db;
  } catch (err) { db.close(); throw err; }
}
function withStore(storeDir, write, fn) {
  let db;
  try { db = open(storeDir, write); }
  catch { throw hint('Não foi possível abrir as preferências dos complementos. Verifique a pasta privada do Desktop; nenhuma seleção foi substituída.'); }
  try { const value = fn(db); if (write) db.exec('COMMIT'); return value; }
  finally { db?.close(); } // close sem commit faz rollback, inclusive de um cadastro de pasta.
}
function settings(db, folder) {
  const project = key(folder);
  return { roots: db?.prepare('SELECT path FROM roots ORDER BY key').all().map(r => r.path) ?? [],
    saved: db?.prepare('SELECT id, enabled, name, kind, origin FROM choices WHERE project=? ORDER BY id').all(project) ?? [],
    revision: db?.prepare('SELECT revision FROM projects WHERE key=?').get(project)?.revision ?? 0 };
}
function projectChoices({ storeDir, folder }) {
  return withStore(storeDir, false, db => Object.fromEntries((db?.prepare('SELECT id,enabled FROM choices WHERE project=?').all(key(folder)) ?? []).map(r => [r.id, !!r.enabled])));
}
function setChoice(db, folder, item, enabled) {
  const project = key(folder);
  db.prepare(`INSERT INTO choices(project,id,enabled,name,kind,origin) VALUES (?,?,?,?,?,?)
    ON CONFLICT(project,id) DO UPDATE SET enabled=excluded.enabled,name=excluded.name,kind=excluded.kind,origin=excluded.origin`).run(project, item.id, Number(enabled), item.name, item.kind, item.origin);
  db.prepare('INSERT INTO projects(key,revision) VALUES (?,1) ON CONFLICT(key) DO UPDATE SET revision=revision+1').run(project);
}
function addRoot(db, dir) {
  if (!plainDir(dir)) throw hint('A pasta escolhida não existe mais.');
  if (!path.relative(path.parse(dir).root, dir)) throw hint('Escolha a pasta de complementos, não a raiz de um disco.');
  if (db.prepare('SELECT 1 FROM roots WHERE key=?').get(key(dir))) return;
  if (db.prepare('SELECT count(*) AS n FROM roots').get().n >= 32) throw hint('O limite é de 32 pastas de descoberta. Escolha uma pasta que reúna os complementos.');
  db.prepare('INSERT INTO roots(key,path) VALUES (?,?)').run(key(dir), dir);
}
// Pastas do projeto: onde um subagente pode nascer. Tabelas opcionais, criadas na primeira gravação, para que
// uma versão anterior do Desktop continue abrindo o mesmo catálogo (user_version 1).
const SCOPE = `CREATE TABLE IF NOT EXISTS folders (project TEXT NOT NULL, key TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(project,key)) STRICT;
  CREATE TABLE IF NOT EXISTS reach (project TEXT PRIMARY KEY, everywhere INTEGER NOT NULL CHECK(everywhere IN (0,1))) STRICT;`;
const MAX_FOLDERS = 32;
function folders(db, folder) {
  const project = key(folder);
  if (!db?.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='folders'").get()) return { extra: [], everywhere: false };
  return { extra: db.prepare('SELECT path FROM folders WHERE project=? ORDER BY key').all(project).map(r => r.path),
    everywhere: !!db.prepare('SELECT everywhere FROM reach WHERE project=?').get(project)?.everywhere };
}
function setFolder(db, folder, dir, present) {
  db.exec(SCOPE);
  const project = key(folder);
  if (!present) { db.prepare('DELETE FROM folders WHERE project=? AND key=?').run(project, key(dir)); return; }
  if (db.prepare('SELECT 1 FROM folders WHERE project=? AND key=?').get(project, key(dir))) return;
  if (db.prepare('SELECT count(*) AS n FROM folders WHERE project=?').get(project).n >= MAX_FOLDERS) throw hint(`O limite é de ${MAX_FOLDERS} pastas por projeto. Use Computador todo ou tire uma pasta da lista.`);
  db.prepare('INSERT INTO folders(project,key,path) VALUES (?,?,?)').run(project, key(dir), dir);
}
function setEverywhere(db, folder, everywhere) {
  db.exec(SCOPE);
  db.prepare('INSERT INTO reach(project,everywhere) VALUES (?,?) ON CONFLICT(project) DO UPDATE SET everywhere=excluded.everywhere').run(key(folder), Number(everywhere));
}
module.exports = { key, legacyKey, has, legacy, localPath, withStore, settings, projectChoices, setChoice, addRoot, folders, setFolder, setEverywhere };
