'use strict';
// Catálogo e runtime partem da mesma política. A interface recebe uma projeção pública, nunca a definição do MCP.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { scan, normalizeManual } = require('./inventory.cjs');
const { installedEntries, installGithub } = require('./github.cjs');
const store = require('./store.cjs');
const hint = require('./public-error.cjs');
const compare = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;
const impacts = {
  playwright: 'os testes de apps web com o navegador do Playwright', bgdesk: 'a operação e os testes Windows na área privada do BgDesk',
  codegraph: 'a navegação pelo índice e pelas relações entre símbolos', codigo: 'o guia de construção e verificação de código',
  estudio: 'o guia de entrega completa de novos projetos', fundacoes: 'o guia de arquitetura e organização do projeto',
  qa: 'o guia de testes reais e regressão', ui: 'o guia de direção visual e interface', repositorio: 'o guia de repositório e README',
  'ux-heuristics': 'a revisão de usabilidade por heurísticas', 'design-everyday-things': 'a revisão de controles, ações e feedback',
};
const manualServer = (id, name) => `estudio_${(name.match(/[a-z\d]+/ig) ?? ['mcp']).join('_').toLowerCase().slice(0, 20).replace(/_+$/, '')}_${id}`;
const skillId = f => 'skill_' + createHash('sha256').update(JSON.stringify([store.key(f)])).digest('hex').slice(0, 24);
const repoDir = storeDir => path.join(storeDir, 'biblioteca');
const safeDisplay = (s, fallback) => typeof s === 'string' && s.trim() && s.length <= 180 && !/[\p{Cc}\p{Cf}]|(?:gh[pousr]_|github_pat_|sk-proj-|-----BEGIN |bearer\s)/iu.test(s) ? s.trim() : fallback;
function folderPath(v) {
  const p = store.localPath(v);
  try { if (fs.statSync(p).isDirectory()) return store.localPath(fs.realpathSync.native(p)); } catch { /* não substituir a pasta por cwd */ }
  throw hint('A pasta do projeto não está disponível. Reabra a pasta correta antes de mudar a seleção.');
}
function context(o) {
  return { folder: folderPath(o.folder), storeDir: store.localPath(o.storeDir), home: o.home ?? os.homedir(), roaming: o.roaming ?? process.env.APPDATA };
}
function entries(ctx, settings, runtime) {
  const old = store.legacy(ctx.storeDir), manual = Object.entries(old.items);
  if (manual.length > 4096) throw hint('O cadastro da biblioteca anterior excede o limite de itens.');
  const skillDirs = manual.filter(([, d]) => d.kind === 'skill').map(([, d]) => d.source);
  // No caminho comum de boot não há motivo para examinar perfis de outros aplicativos. Em tool_call só se lê choices.
  const baseOnly = runtime && !settings.saved.some(s => s.enabled);
  const inv = scan({ ...ctx, roots: settings.roots, manualSkills: skillDirs, baseOnly });
  const items = inv.entries, manualFile = path.join(ctx.storeDir, 'addons.json');
  const oldOn = new Set(old.skills[store.legacyKey(ctx.folder)] ?? []), native = new Map(items.filter(e => e.nativeName).map(e => [e.nativeName, e]));
  if (manual.length) inv.sources.push(manualFile);
  for (const [id, d] of manual) {
    const display = safeDisplay(d.name, d.kind === 'skill' ? 'Skill cadastrada' : 'MCP cadastrado');
    if (d.kind === 'skill') {
      const e = items.find(s => s.kind === 'skill' && store.key(s.source) === store.key(d.source));
      if (e) { e.defaultEnabled ||= oldOn.has(id); e.display = display; }
      else items.push({ id: skillId(path.join(d.source, 'SKILL.md')), kind: 'skill', name: display, origin: 'Biblioteca', source: manualFile,
        defaultEnabled: oldOn.has(id), problem: 'A pasta da skill cadastrada não está disponível. Confira o cadastro ou desligue a seleção antiga.' });
      continue;
    }
    const name = manualServer(id, display), inherited = native.get(manualServer(id, d.name));
    if (inherited && !safeDisplay(d.name, '')) { inherited.hideServer = true; inherited.name = display; }
    if (inherited?.legacyOwner === id) { inherited.id = 'manual_' + id; inherited.display = display; continue; }
    const e = { id: 'manual_' + id, name: display, kind: d.kind, server: name, origin: 'Biblioteca', source: manualFile,
      detail: 'Cadastro privado do Estúdio. Endereço, comando e argumentos não são exibidos.', projectLocal: false, defaultEnabled: false };
    try {
      if (inherited) throw 0; // um cadastro manual nunca toma o lugar de um servidor nativo de mesmo nome
      e.definition = normalizeManual({ ...(d.kind === 'http' ? { url: d.source } : { command: d.source, args: d.args ?? [] }), exposure: 'direct' });
    } catch { e.problem = inherited ? 'Um servidor nativo já usa este identificador. A definição original foi preservada.' : 'Cadastro MCP inválido ou dependente de credenciais. Use a configuração de origem.'; }
    items.push(e);
  }
  if (!baseOnly || settings.saved.some(s => s.enabled && s.id.startsWith('gh-'))) {
    const gh = installedEntries(repoDir(ctx.storeDir));
    if (gh.length) inv.sources.push(repoDir(ctx.storeDir));
    for (const g of gh) {
      const duplicate = g.skillFile ? items.findIndex(e => e.skillFile && store.key(e.skillFile) === store.key(g.skillFile)) : -1;
      if (duplicate >= 0) items.splice(duplicate, 1);
      items.push(g);
    }
  }
  const byId = new Map(items.map(e => [e.id, e]));
  for (const s of settings.saved) if (!byId.has(s.id) && s.enabled) {
    const lost = { id: s.id, name: s.name, kind: s.kind, origin: s.origin, source: 'Origem não encontrada',
      problem: 'O item selecionado não foi encontrado. Restaure a origem ou desligue a seleção desta pasta.' };
    byId.set(s.id, lost); items.push(lost);
  }
  return { items, byId, sources: [...new Set(inv.sources)], warnings: inv.warnings };
}
function effective(list, settings) {
  const choices = new Map(settings.saved.map(s => [s.id, !!s.enabled])), skillNames = new Map(), serverNames = new Map();
  for (const e of list.items) {
    e.enabled = choices.get(e.id) ?? !!e.defaultEnabled;
    e.issue = e.problem;
    // Um executável importado pode usar a pasta de trabalho e o PATH do projeto, mesmo com manifesto no perfil do usuário.
    if (e.kind === 'stdio' && !e.nativeName) e.projectLocal = true;
    if (!e.enabled || e.issue) continue;
    const names = e.kind === 'skill' ? skillNames : serverNames;
    const key = e.kind === 'skill' ? e.name : e.server?.replaceAll('-', '_');
    // Se duas origens já ligadas passaram a declarar o mesmo nome, nenhuma ganha só por ter sido encontrada primeiro.
    if (names.has(key)) e.issue = names.get(key).issue = 'Dois complementos selecionados usam o mesmo nome no Pi. Desligue um deles para resolver.';
    else names.set(key, e);
  }
}
function publicCatalog(list, revision) {
  const items = list.items.map(e => {
    const base = e.origin === 'Estúdio' && (e.nativeName || e.kind === 'skill' && e.defaultEnabled);
    return { id: e.id, name: e.display ?? e.name, kind: e.kind, source: e.source, origin: e.origin, enabled: e.enabled, projectLocal: !!e.projectLocal,
      problem: !!e.issue, detail: e.issue || e.detail || '', ...(e.server && !e.hideServer ? { server: e.server } : {}),
      ...(base ? { impact: `Ao desligar, esta pasta perde ${impacts[e.name] ?? `as orientações ou ferramentas de ${e.name}`}. Outras pastas não mudam.` } : {}) };
  }).sort((a, b) => Number(b.origin === 'Estúdio') - Number(a.origin === 'Estúdio') || compare(a.name, b.name) || compare(a.origin, b.origin) || compare(a.id, b.id));
  return { items, revision, sources: list.sources, warnings: list.warnings };
}
function catalog(o) {
  const ctx = context(o), settings = store.withStore(ctx.storeDir, false, db => store.settings(db, ctx.folder));
  const list = entries(ctx, settings, false); effective(list, settings);
  return publicCatalog(list, settings.revision);
}
function choose(o) {
  if (typeof o.id !== 'string' || o.id.length > 80 || typeof o.enabled !== 'boolean') throw hint('Escolha um complemento e seu estado.');
  const ctx = context(o);
  return store.withStore(ctx.storeDir, true, db => {
    let s = store.settings(db, ctx.folder);
    const list = entries(ctx, s, false); effective(list, s);
    const e = list.byId.get(o.id);
    if (!e) throw hint('O item não está mais no catálogo desta pasta. Reabra Complementos.');
    if (o.enabled && e.issue) throw hint('Este item não pode ser ligado. Abra seus detalhes e confira a origem.');
    if (e.enabled !== o.enabled) {
      if (o.enabled && list.items.some(other => other.enabled && (e.kind === 'skill' ? other.kind === 'skill' && other.name === e.name : other.server && other.server.replaceAll('-', '_') === e.server?.replaceAll('-', '_')))) {
        throw hint('Já existe um complemento ligado com esse nome no Pi. Desligue a outra origem antes de trocar.');
      }
      store.setChoice(db, ctx.folder, e, o.enabled); s = store.settings(db, ctx.folder);
      effective(list, s);
    }
    return publicCatalog(list, s.revision);
  });
}
function root(o) {
  const ctx = context(o), dir = store.localPath(o.path);
  store.withStore(ctx.storeDir, true, db => store.addRoot(db, dir));
  return catalog(ctx);
}
async function githubInstall(o) {
  const ctx = context(o);
  // Se alguém apagou os arquivos no Explorer, reinstalar não deve reativar uma permissão antiga em outra pasta.
  if (Array.isArray(o.ids) && o.ids.length <= 192) store.withStore(ctx.storeDir, false, db => {
    const on = db?.prepare('SELECT 1 FROM choices WHERE id=? AND enabled=1 LIMIT 1');
    if (on && o.ids.some(id => typeof id === 'string' && on.get(id))) throw hint('Um item desta seleção já foi ligado em um projeto. Se a instalação sumiu, desligue a seleção antiga antes de reinstalar. Nenhum projeto foi alterado.');
  });
  await installGithub({ url: o.url, revision: o.revision, ids: o.ids, storeDir: repoDir(ctx.storeDir) });
  return catalog(ctx);
}
function loadProject(o) {
  const ctx = context(o), s = store.withStore(ctx.storeDir, false, db => store.settings(db, ctx.folder));
  const list = entries(ctx, s, true); effective(list, s);
  const skills = [], servers = [], native = []; let complete = true;
  for (const e of list.items) {
    const item = { id: e.id, projectLocal: !!e.projectLocal };
    if (e.enabled && e.issue) complete = false;
    if (e.issue) continue;
    if (e.nativeName) native.push({ ...item, name: e.nativeName, source: e.source, enabled: e.enabled });
    else if (e.enabled && e.kind === 'skill' && e.skillFile) skills.push({ ...item, name: e.name, file: e.skillFile });
    else if (e.enabled && e.definition) servers.push({ ...item, name: e.server, config: { exposure: 'direct', ...e.definition } });
  }
  return { skills, servers, native, warnings: list.warnings, complete, revision: s.revision };
}
function folders(o) {
  const ctx = context(o);
  return { folder: ctx.folder, ...store.withStore(ctx.storeDir, false, db => store.folders(db, ctx.folder)) };
}
const within = (root, file) => { const rel = path.relative(root, file); return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel); };
function extraFolder(ctx, value) {
  let dir; try { dir = store.localPath(value); } catch { throw hint('Escolha uma pasta deste computador, com o caminho completo.'); }
  try { if (!fs.statSync(dir).isDirectory()) throw 0; dir = store.localPath(fs.realpathSync.native(dir)); }
  catch { throw hint('Essa pasta não existe ou não está acessível.'); }
  if (!path.relative(path.parse(dir).root, dir)) throw hint('Para liberar um disco inteiro, use Computador todo.');
  if (within(store.key(ctx.folder), store.key(dir))) throw hint('Essa pasta já faz parte do projeto.');
  return dir;
}
// op: add | remove | everywhere. Devolve a lista inteira, como o catálogo.
function setFolders(o) {
  const ctx = context(o);
  if (o.op === 'everywhere' && typeof o.everywhere !== 'boolean') throw hint('Escolha ligar ou desligar Computador todo.');
  if (o.op !== 'everywhere' && o.op !== 'add' && o.op !== 'remove') throw hint('Operação de pastas desconhecida.');
  const dir = o.op === 'add' ? extraFolder(ctx, o.path) : o.op === 'remove' ? store.localPath(o.path) : undefined;
  store.withStore(ctx.storeDir, true, db => {
    if (o.op === 'everywhere') store.setEverywhere(db, ctx.folder, o.everywhere);
    else store.setFolder(db, ctx.folder, dir, o.op === 'add');
  });
  return folders(ctx);
}
module.exports = { catalog, choose, root, githubInstall, loadProject, projectChoices: store.projectChoices, folders, setFolders };
