'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { once } = require('node:events');
const readline = require('node:readline');
const repo = path.resolve(__dirname, '../..');
const components = path.join(repo, 'components/complementos');
const policy = require(path.join(components, 'policy.cjs'));
const { PI_VERSION } = require(path.join(components, 'preload.cjs'));

function fixture(t) {
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-policy-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const dir = n => { const p = path.join(tmp, n); fs.mkdirSync(p); return p; };
  const home = dir('Casa'), folder = dir('Projeto A'), other = dir('Projeto B'), roaming = dir('Roaming'), temp = dir('Tmp');
  const env = { HOME: home, USERPROFILE: home, APPDATA: roaming, LOCALAPPDATA: dir('Local'), XDG_CONFIG_HOME: dir('Xdg'),
    TMP: temp, TEMP: temp, TMPDIR: temp, PI_OFFLINE: '1', PI_SKIP_VERSION_CHECK: '1', PI_TELEMETRY: '0', JITI_FS_CACHE: 'false' };
  for (const k of ['PATH', 'SystemRoot', 'windir', 'COMSPEC', 'PATHEXT', 'SystemDrive', 'LANG']) if (process.env[k]) env[k] = process.env[k];
  return { tmp, home, folder, other, roaming, storeDir: path.join(tmp, 'Preferências'), env, cli: path.join(components, 'cli.cjs') };
}
function put(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data)); return file;
}
const skill = (dir, name) => put(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Prova local.\n---\nInstruções de prova.\n`);
const mcp = (file, mcpServers) => put(file, { mcpServers });
const oldKey = dir => dir.replaceAll('/', '\\').toLowerCase(); // grafia gravada pelo Desktop 0.6, inclusive quando a prova roda em Unix
function snapshot(file) {
  const st = fs.statSync(file, { bigint: true });
  const value = st.isFile() ? createHash('sha256').update(fs.readFileSync(file)).digest('hex') :
    fs.readdirSync(file).sort().map(name => [name, snapshot(path.join(file, name))]);
  return [st.mtimeNs.toString(), value];
}
const sources = f => [f.home, f.roaming, f.folder, f.other].map(snapshot);
const choose = (f, id, enabled) => policy.choose({ ...f, id, enabled });
function item(c, name, origin) {
  const matches = c.items.filter(e => e.name === name && (!origin || e.origin === origin));
  assert.equal(matches.length, 1, `Uma entrada para ${name} (${origin || 'qualquer origem'})`); return matches[0];
}
const ids = rows => rows.map(e => e.id).sort();
const activeIds = r => ids([...r.skills, ...r.servers, ...r.native.filter(e => e.enabled)]);
function checkRuntime(f, c = policy.catalog(f)) {
  const r = policy.loadProject(f);
  assert.deepEqual(activeIds(r), ids(c.items.filter(e => e.enabled && !e.problem)), 'a ponte deve receber os mesmos IDs utilizáveis do painel');
  assert.equal(r.revision, c.revision); assert.equal(r.complete, !c.items.some(e => e.enabled && e.problem)); return r;
}
function checkPublic(c, canaries) {
  assert.deepEqual(Object.keys(c).sort(), ['items', 'revision', 'sources', 'warnings']);
  const required = ['id', 'name', 'kind', 'source', 'origin', 'enabled', 'projectLocal', 'problem', 'detail'];
  for (const e of c.items) {
    assert.ok(required.every(k => Object.hasOwn(e, k)));
    assert.ok(Object.keys(e).every(k => [...required, 'server', 'impact'].includes(k)), 'campo não público no item');
  }
  assert.equal(new Set(ids(c.items)).size, c.items.length);
  assert.ok(canaries.every(s => !JSON.stringify(c).includes(s)), 'valor privado presente no catálogo público');
}
function cli(f, op, data = {}) {
  const input = typeof data === 'string' ? data : JSON.stringify({ storeDir: f.storeDir, folder: f.folder, ...data });
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [f.cli, op], { env: f.env, cwd: path.dirname(f.cli), windowsHide: true, timeout: 20000 }, (err, out) => {
      if (err && typeof err.code !== 'number') return reject(err);
      try { resolve({ status: err?.code ?? 0, reply: JSON.parse(out) }); } catch (e) { reject(e); }
    });
    child.stdin.end(input);
  });
}
function ok({ status, reply }) {
  assert.equal(status, 0, reply.error); assert.deepEqual(Object.keys(reply).sort(), ['ok', 'value']); assert.equal(reply.ok, true); return reply.value;
}
function refused({ status, reply }, match) {
  assert.equal(status, 1); assert.deepEqual(Object.keys(reply).sort(), ['error', 'ok']); assert.equal(reply.ok, false);
  assert.match(reply.error, match); assert.doesNotMatch(reply.error, /[\p{Cc}\p{Cf}]/u); return reply.error;
}

test('CLI pública mantém MCPs homônimos distintos; só o runtime recebe comando, URL, env, headers e argumentos', async t => {
  const f = fixture(t), b = { ...f, folder: f.other };
  const hidden = { cmd: 'probe-private-command', arg: 'probe-private-argument', env: 'probe-private-env-value',
    url: 'probe-private-url-value', header: 'probe-private-header-value', description: 'probe-private-description' };
  const marks = Object.values(hidden);
  const aFile = mcp(path.join(f.home, '.claude.json'), { shared: { command: hidden.cmd, args: [hidden.arg], env: { PROOF: hidden.env }, description: hidden.description } });
  const bFile = mcp(path.join(f.roaming, 'Claude/claude_desktop_config.json'), { shared: { url: 'https://example.invalid/mcp?q=' + hidden.url, headers: { 'X-Proof': hidden.header } } });
  const old = put(path.join(f.storeDir, 'addons.json'), { items: { '1234567890abcdef': { kind: 'http', name: 'Cadastro antigo', source: 'https://example.invalid/?q=' + hidden.url } }, skills: {} });
  const before = sources(f), oldBefore = snapshot(old);
  const first = ok(await cli(f, 'catalog')); checkPublic(first, marks); assert.deepEqual(first, policy.catalog(f));
  const a = item(first, 'shared', 'Claude Code'), d = item(first, 'shared', 'Claude Desktop'), manual = item(first, 'Cadastro antigo');
  assert.deepEqual([a.source, d.source, manual.source], [aFile, bFile, old]); assert.equal(manual.problem, true);
  assert.notEqual(a.id, d.id); assert.notEqual(a.server, d.server); assert.deepEqual([a.enabled, d.enabled], [false, false]);
  assert.deepEqual([a.projectLocal, d.projectLocal], [true, false]); assert.deepEqual(activeIds(checkRuntime(f)), []);
  const partial = ok(await cli(f, 'choose', { id: a.id, enabled: true })); checkPublic(partial, marks);
  assert.deepEqual(activeIds(checkRuntime(f, partial)), [a.id]);
  const both = ok(await cli(f, 'choose', { id: d.id, enabled: true })); checkPublic(both, marks);
  const r = checkRuntime(f, both), stdio = r.servers.find(s => s.id === a.id), http = r.servers.find(s => s.id === d.id);
  assert.deepEqual([stdio.name, http.name], [a.server, d.server]);
  assert.ok(stdio.config.command === hidden.cmd && stdio.config.args[0] === hidden.arg && stdio.config.env.PROOF === hidden.env);
  assert.ok(http.config.url.endsWith(hidden.url) && http.config.headers['X-Proof'] === hidden.header);
  assert.equal(ok(await cli(f, 'choose', { id: a.id, enabled: true })).revision, 2);
  assert.deepEqual(policy.projectChoices(f), { [a.id]: true, [d.id]: true });
  assert.deepEqual(activeIds(checkRuntime(b)), []); assert.equal(policy.catalog(b).revision, 0);
  refused(await cli(f, 'choose', { id: manual.id, enabled: true }), /origem|ligad/i);
  const bytes = fs.readFileSync(path.join(f.storeDir, 'catalogo.sqlite3'));
  assert.ok(marks.every(s => !bytes.includes(s) && !bytes.includes(Buffer.from(s, 'utf16le'))), 'definição privada persistida no SQLite');
  assert.deepEqual(sources(f), before); assert.deepEqual(snapshot(old), oldBefore);
});

test('um rótulo legado com dado privado também não o devolve no nome público do servidor', async t => {
  const f = fixture(t), canary = 'provaficticia';
  put(path.join(f.storeDir, 'addons.json'), { items: {
    '1234567890abcdef': { kind: 'http', name: 'Bearer ' + canary, source: 'https://example.invalid/mcp' },
  }, skills: {} });
  checkPublic(ok(await cli(f, 'catalog')), [canary]);
});

test('base: consulta sem criar a biblioteca; opt-out, opt-in e revisão idempotentes por pasta', t => {
  const f = fixture(t), b = { ...f, folder: f.other };
  skill(path.join(f.home, '.pi-estudio/skills/qa'), 'qa');
  mcp(path.join(f.home, '.pi-estudio/agent/mcp.json'), { codegraph: { command: 'fixture' }, suspenso: { command: 'fixture', enabled: false } });
  const before = sources(f), c = policy.catalog(f), qa = item(c, 'qa'), graph = item(c, 'codegraph'), off = item(c, 'suspenso');
  assert.deepEqual([qa.enabled, graph.enabled, off.enabled], [true, true, false]);
  for (const e of [qa, graph]) assert.match(e.impact, /desligar/i);
  assert.deepEqual(activeIds(checkRuntime(f)), ids([qa, graph])); assert.deepEqual(policy.projectChoices(f), {});
  assert.equal(fs.existsSync(f.storeDir), false);
  assert.equal(choose(f, qa.id, false).revision, 1); assert.equal(choose(f, qa.id, false).revision, 1);
  assert.equal(choose(f, graph.id, false).revision, 2); assert.deepEqual(activeIds(checkRuntime(f)), []);
  assert.equal(choose(f, off.id, true).revision, 3); assert.deepEqual(activeIds(checkRuntime(f)), [off.id]);
  assert.equal(choose(f, graph.id, true).revision, 4); assert.equal(choose(f, qa.id, true).revision, 5);
  assert.deepEqual(activeIds(checkRuntime(f)), ids([qa, graph, off]));
  assert.equal(policy.catalog(b).revision, 0); assert.deepEqual(activeIds(checkRuntime(b)), ids([qa, graph]));
  assert.deepEqual(sources(f), before);
});

test('migração 0.6: seleção antiga da skill e MCPs de .pi/mcp.json pertencentes ao cadastro; desligar/ligar não reescreve os originais', async t => {
  const f = fixture(t), b = { ...f, folder: f.other }, skillDir = path.join(f.tmp, 'Biblioteca', 'antiga');
  const skillFile = skill(skillDir, 'real-no-pi');
  const id = '1111111111111111', active = '2222222222222222', inactive = '3333333333333333';
  const onServer = 'estudio_minha_ponte_' + active, offServer = 'estudio_segunda_' + inactive;
  const old = put(path.join(f.storeDir, 'addons.json'), { items: {
    [id]: { kind: 'skill', name: 'Nome escolhido', source: skillDir },
    [active]: { kind: 'stdio', name: 'Minha ponte', source: 'fixture', args: ['um argumento'] },
    [inactive]: { kind: 'http', name: 'Segunda', source: 'https://example.invalid/mcp' },
  }, skills: { [oldKey(f.folder)]: [id] } });
  const local = mcp(path.join(f.folder, '.pi/mcp.json'), {
    [onServer]: { command: 'fixture', args: ['um argumento'], exposure: 'direct', 'x-estudio-addon-id': active },
    [offServer]: { url: 'https://example.invalid/mcp', enabled: false, exposure: 'direct', 'x-estudio-addon-id': inactive },
    terceiro: { command: 'fixture' },
  });
  const before = sources(f), legacyBefore = [old, skillFile].map(snapshot);
  const c = ok(await cli(f, 'catalog')), s = item(c, 'Nome escolhido'), on = item(c, 'Minha ponte'), off = item(c, 'Segunda'), third = item(c, 'terceiro');
  assert.deepEqual([s.enabled, on.enabled, off.enabled], [true, true, false]); assert.equal(c.revision, 0);
  assert.deepEqual([on.source, off.source], [local, local]); assert.deepEqual([on.server, off.server], [onServer, offServer]);
  assert.deepEqual(activeIds(checkRuntime(f, c)), ids([s, on, third])); assert.deepEqual(checkRuntime(f).skills[0], { id: s.id, name: 'real-no-pi', file: skillFile, projectLocal: false });
  assert.deepEqual(activeIds(checkRuntime(b)), []);
  assert.equal(choose(f, s.id, false).revision, 1); assert.equal(choose(f, on.id, false).revision, 2);
  assert.equal(choose(f, off.id, true).revision, 3); assert.deepEqual(activeIds(checkRuntime(f)), ids([off, third]));
  assert.equal(choose(f, s.id, true).revision, 4); assert.deepEqual(activeIds(checkRuntime(f)), ids([s, off, third]));
  assert.equal(choose(b, on.id, true).revision, 1); const imported = checkRuntime(b).servers;
  assert.deepEqual(imported.map(e => [e.id, e.name, e.config.args]), [[on.id, onServer, ['um argumento']]]);
  assert.deepEqual(sources(f), before); assert.deepEqual([old, skillFile].map(snapshot), legacyBefore);
});

test('um ajuste nativo aplicado à mesma definição não pode religar o opt-out da pasta', t => {
  const f = fixture(t), server = 'nativo';
  mcp(path.join(f.home, '.pi-estudio/agent/mcp.json'), { [server]: { command: 'fixture' } });
  const e = item(policy.catalog(f), server); choose(f, e.id, false);
  mcp(path.join(f.folder, '.pi/mcp.json'), { [server]: { enabled: true, exposure: 'direct' } });
  const c = policy.catalog(f), changed = item(c, server);
  assert.equal(changed.id, e.id); assert.equal(changed.enabled, false); assert.deepEqual(activeIds(checkRuntime(f, c)), []);
  assert.equal(item(policy.catalog({ ...f, folder: f.other }), server).enabled, true);
});

test('reinstalar um import apagado não reativa uma permissão órfã de outro projeto', async t => {
  const f = fixture(t), id = 'gh-' + 'a'.repeat(32), b = { ...f, folder: f.other };
  const store = require(path.join(components, 'store.cjs'));
  store.withStore(f.storeDir, true, db => store.setChoice(db, f.other, { id, name: 'pacote', kind: 'skill', origin: 'GitHub' }, true));
  await assert.rejects(policy.githubInstall({ ...f, ids: [id], url: '', revision: '' }), /desligue/);
  assert.equal(policy.projectChoices(b)[id], true); assert.equal(policy.catalog(f).revision, 0);
});

test('MCP nativo de mesmo nome, sem marca de propriedade, não passa a pertencer ao cadastro 0.6', t => {
  const f = fixture(t), id = '1234567890abcdef', server = 'estudio_leitura_' + id;
  put(path.join(f.storeDir, 'addons.json'), { items: { [id]: { kind: 'stdio', name: 'Leitura', source: 'fixture-antiga' } }, skills: {} });
  const file = mcp(path.join(f.folder, '.pi/mcp.json'), { [server]: { command: 'fixture-de-terceiro' } }), before = snapshot(file);
  const c = policy.catalog(f), manual = item(c, 'Leitura'), native = item(c, server);
  assert.notEqual(manual.id, native.id); assert.equal(manual.problem, true); assert.equal(manual.enabled, false);
  assert.deepEqual(activeIds(checkRuntime(f, c)), [native.id]);
  choose(f, native.id, false); assert.throws(() => choose(f, manual.id, true), /origem/iu);
  assert.deepEqual(activeIds(checkRuntime(f)), []); assert.deepEqual(snapshot(file), before);
});

test('pasta cadastrada não ativa nada; conflito entre duas skills usa o nome do Pi, não o caminho ou a origem', async t => {
  const f = fixture(t), extra = path.join(f.tmp, 'Outras skills');
  skill(path.join(f.home, '.pi-estudio/skills/a'), 'revisao'); skill(path.join(extra, 'b'), 'revisao');
  const before = [...sources(f), snapshot(extra)];
  const c = ok(await cli(f, 'root', { path: extra })), base = item(c, 'revisao', 'Estúdio'), other = item(c, 'revisao', 'Pasta escolhida');
  assert.equal(c.revision, 0); assert.notEqual(base.id, other.id); assert.deepEqual(policy.root({ ...f, path: extra }), c);
  assert.throws(() => choose(f, other.id, true), /nome/iu); assert.equal(policy.catalog(f).revision, 0);
  assert.deepEqual(activeIds(checkRuntime(f)), [base.id]);
  choose(f, base.id, false); choose(f, other.id, true); assert.deepEqual(activeIds(checkRuntime(f)), [other.id]);
  assert.throws(() => choose(f, base.id, true), /nome/iu); assert.equal(policy.catalog(f).revision, 2);
  assert.deepEqual(activeIds(checkRuntime({ ...f, folder: f.other })), [base.id]); assert.deepEqual([...sources(f), snapshot(extra)], before);
});

test('fonte removida não inicia um substituto de mesmo nome: seleção pendente, revogação e restauração', t => {
  const f = fixture(t), file = path.join(f.home, '.claude.json'), definition = { sumiu: { command: 'fixture' } };
  mcp(file, definition); const wanted = item(policy.catalog(f), 'sumiu'); choose(f, wanted.id, true);
  fs.unlinkSync(file); mcp(path.join(f.home, '.cursor/mcp.json'), definition);
  const c = policy.catalog(f), lost = c.items.find(e => e.id === wanted.id), healthy = item(c, 'sumiu', 'Cursor');
  assert.equal(lost.enabled, true); assert.equal(lost.problem, true); assert.equal(healthy.enabled, false);
  assert.deepEqual(activeIds(checkRuntime(f, c)), []); assert.equal(policy.loadProject(f).complete, false);
  const changed = choose(f, wanted.id, false); assert.equal(changed.revision, 2); assert.equal(policy.projectChoices(f)[wanted.id], false);
  assert.ok(!policy.catalog(f).items.some(e => e.id === wanted.id)); assert.equal(checkRuntime(f).complete, true);
  mcp(file, definition); assert.equal(item(policy.catalog(f), 'sumiu', 'Claude Code').enabled, false);
  choose(f, wanted.id, true); assert.deepEqual(activeIds(checkRuntime(f)), [wanted.id]);
});

test('carga rápida e catálogo completo escolhem a mesma origem se duas skills ativas da versão 0.6 passam a ter o mesmo nome', t => {
  const f = fixture(t), first = path.join(f.tmp, 'Skill avulsa'), second = path.join(f.home, '.claude/skills/outra');
  skill(first, 'revisao'); skill(second, 'outro-nome'); skill(path.join(f.home, '.cursor/skills/extra'), 'extra');
  const i = '1111111111111111', j = '2222222222222222';
  put(path.join(f.storeDir, 'addons.json'), { items: {
    [i]: { kind: 'skill', name: 'Avulsa', source: first }, [j]: { kind: 'skill', name: 'Do perfil', source: second },
  }, skills: { [oldKey(f.folder)]: [i, j] } });
  assert.equal(checkRuntime(f).skills.length, 2);
  skill(second, 'revisao'); // uma atualização normal da skill depois da seleção 0.6
  const fast = policy.loadProject(f), c = policy.catalog(f); assert.ok(c.items.some(e => e.enabled && e.problem));
  const extra = item(c, 'extra'); choose(f, extra.id, true); // exige ler perfis, sem interferir na colisão
  const full = checkRuntime(f);
  const files = r => r.skills.filter(s => s.id !== extra.id).map(s => path.relative(f.tmp, s.file)).sort();
  assert.deepEqual(files(fast), files(full), 'a origem vencedora não pode depender do modo de descoberta');
});

test('uma primeira escolha rejeitada não deve inutilizar a biblioteca para a leitura seguinte', async t => {
  const f = fixture(t); skill(path.join(f.home, '.pi-estudio/skills/base'), 'base');
  const moved = skill(path.join(f.home, '.agents/skills/movida'), 'movida');
  const stale = item(ok(await cli(f, 'catalog')), 'movida'); fs.unlinkSync(moved);
  const before = ok(await cli(f, 'catalog'));
  refused(await cli(f, 'choose', { id: stale.id, enabled: true }), /catálogo/iu);
  assert.deepEqual(ok(await cli(f, 'catalog')), before, 'mesmos dados, sem exigir uma gravação válida para recuperar');
  checkRuntime(f, before);
});

test('catálogo SQLite inválido: a CLI recusa ler/gravar, o runtime não assume seleção vazia e os bytes são preservados', async t => {
  const f = fixture(t), canary = 'PROVA_ARQUIVO_PRIVADO', db = put(path.join(f.storeDir, 'catalogo.sqlite3'), 'arquivo que não é SQLite: ' + canary);
  const before = snapshot(db);
  for (const op of ['catalog', 'choose']) {
    const msg = refused(await cli(f, op, { id: 'qualquer', enabled: true }), /preferências/iu); assert.ok(!msg.includes(canary));
  }
  assert.throws(() => policy.loadProject(f)); assert.throws(() => policy.projectChoices(f)); assert.deepEqual(snapshot(db), before);
});

test('JSON inválido na origem é diagnosticado sem eco; addons.json inválido não substitui escolhas e se recupera corrigindo o arquivo', async t => {
  const f = fixture(t), mark = 'PROVA_JSON_PRIVADO', s = 'base'; skill(path.join(f.home, '.pi-estudio/skills', s), s);
  const c = policy.catalog(f), base = item(c, s); choose(f, base.id, false);
  const invalid = put(path.join(f.home, '.cursor/mcp.json'), '{"mcpServers":' + mark), before = snapshot(invalid);
  const warning = ok(await cli(f, 'catalog')); assert.ok(warning.warnings.length); checkPublic(warning, [mark]);
  assert.equal(item(warning, s).enabled, false); assert.deepEqual(snapshot(invalid), before);
  const old = put(path.join(f.storeDir, 'addons.json'), { items: [], skills: { invalido: mark } }), broken = snapshot(old);
  for (const op of ['catalog', 'choose']) {
    const error = refused(await cli(f, op, { id: base.id, enabled: true }), /addons\.json/iu); assert.ok(!error.includes(mark));
  }
  assert.deepEqual(snapshot(old), broken); assert.throws(() => policy.loadProject(f));
  put(old, { items: {}, skills: {} }); assert.deepEqual(policy.catalog(f), warning); checkRuntime(f, warning);
  for (const bad of ['{ ' + mark, '[]']) assert.ok(!refused(await cli(f, 'catalog', bad), /válid/iu).includes(mark));
});

test('processos CLI concorrentes não perdem escolhas: revisões contam mudanças únicas da pasta, não pedidos', async t => {
  const f = fixture(t), b = { ...f, folder: f.other };
  for (const name of ['um', 'dois', 'tres']) skill(path.join(f.home, '.agents/skills', name), name);
  const c = policy.catalog(f), [a, d, e] = ['um', 'dois', 'tres'].map(n => item(c, n));
  const requests = [[f, a], [b, a], [f, d], [f, a], [b, e], [f, e]];
  const wave = async enabled => (await Promise.all(requests.map(([ctx, entry]) => cli(ctx, 'choose', { id: entry.id, enabled })))).map(ok);
  await wave(true); assert.deepEqual(activeIds(checkRuntime(f)), ids([a, d, e])); assert.deepEqual(activeIds(checkRuntime(b)), ids([a, e]));
  assert.deepEqual([policy.catalog(f).revision, policy.catalog(b).revision], [3, 2]);
  assert.deepEqual((await wave(true)).map(c => c.revision), [3, 2, 3, 3, 2, 3]);
  await wave(false); assert.deepEqual(activeIds(checkRuntime(f)), []); assert.deepEqual(activeIds(checkRuntime(b)), []);
  assert.deepEqual([policy.catalog(f).revision, policy.catalog(b).revision], [6, 4]);
});

// Copia exatamente os recursos de complementos declarados ao Tauri para fora do repositório (sem NODE_PATH).
function packaged(f) {
  const tauri = path.join(repo, 'src-tauri'), root = path.join(f.tmp, 'Recursos Estúdio & 100%');
  const { resources } = JSON.parse(fs.readFileSync(path.join(tauri, 'tauri.conf.json'), 'utf8')).bundle;
  for (const [src, dest] of Object.entries(resources)) if (dest.startsWith('complementos/')) {
    fs.cpSync(path.resolve(tauri, src), path.join(root, dest), { recursive: true });
  }
  return path.join(root, 'complementos');
}
function installedPi() {
  const pkg = '@earendil-works/pi-coding-agent';
  // ESTUDIO_TEST_PI_MODULES: o node_modules de um Pi novo, para provar a troca antes de instalar.
  for (const dir of [...(process.env.ESTUDIO_TEST_PI_MODULES ? [path.join(process.env.ESTUDIO_TEST_PI_MODULES, pkg)] : []),
    path.join(os.homedir(), '.pi-estudio/runtime/node_modules', pkg),
    path.join(process.env.APPDATA || os.homedir(), 'npm/node_modules', pkg), path.resolve(path.dirname(process.execPath), '../lib/node_modules', pkg)]) try {
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (p.name === pkg && p.version === PI_VERSION && fs.existsSync(path.join(dir, p.bin.pi))) return path.join(dir, p.bin.pi);
  } catch { /* Não instalar nada para a prova. */ }
}
async function piCommands(f, bin, files) {
  const args = [bin, '--offline', '--mode', 'rpc', '--no-session', '--approve', '--agent-dir', path.join(f.home, '.pi-estudio/agent'),
    '--skill', path.join(f.home, '.pi-estudio/skills'), '--no-extensions', '-e', 'builtin:mcp'];
  const env = { ...f.env, ESTUDIO_ADDON_STORE: f.storeDir, ESTUDIO_ADDON_PROJECT: f.folder,
    NODE_OPTIONS: `--require="${path.join(files, 'preload.cjs').replaceAll('\\', '/')}"` };
  const child = spawn(process.execPath, args, { env, cwd: f.folder, stdio: 'pipe', windowsHide: true });
  const closed = once(child, 'close'), timer = setTimeout(() => child.kill(), 25000);
  let commands, checked;
  const notices = [], lines = readline.createInterface({ input: child.stdout });
  const send = data => child.stdin.write(JSON.stringify(data) + '\n');
  lines.on('line', line => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.type === 'extension_ui_request' && m.method === 'notify') notices.push(m.message);
    if (m.type !== 'response') return;
    if (m.id === 'comandos') {
      commands = m.data?.commands;
      // get_commands antecede a conexão assíncrona. /mcp em RPC aguarda a descoberta, sem turno de agente.
      if (Array.isArray(commands) && commands.some(c => c.name === 'mcp' && c.sourceInfo?.path === path.join(files, 'bridge.js'))) send({ type: 'prompt', id: 'status', message: '/mcp' });
      else child.stdin.end();
    } else if (m.id === 'status') { checked = m.success; child.stdin.end(); }
  });
  child.stderr.resume(); // Não passar ao relatório stdout/stderr livre de servidores e extensões.
  try {
    send({ type: 'get_commands', id: 'comandos' });
    const [code] = await closed; assert.equal(code, 0); assert.ok(checked, 'o /mcp da ponte empacotada não respondeu');
    assert.ok(notices.some(s => s.includes(': connected, 1 tools')), 'Pi não confirmou a ferramenta do servidor'); return commands;
  } finally { clearTimeout(timer); lines.close(); }
}

test(`Pi ${PI_VERSION} + recursos empacotados + SQLite real: só os stdio escolhidos recebem initialize e tools/list, sem chamar modelo`,
  { skip: process.env.ESTUDIO_TEST_REAL_POLICY_PI !== '1' && `opt-in: ESTUDIO_TEST_REAL_POLICY_PI=1 (Pi ${PI_VERSION} já instalado)` }, async t => {
    const bin = installedPi(); assert.ok(bin, `Instale o Pi ${PI_VERSION} separadamente para rodar esta prova opcional.`);
    const f = fixture(t), files = packaged(f); f.cli = path.join(files, 'cli.cjs');
    const b = { ...f, folder: f.other }, trace = path.join(f.tmp, 'visitas.jsonl');
    const server = put(path.join(f.tmp, 'server.cjs'), `const fs = require('node:fs');
      require('node:readline').createInterface({input:process.stdin}).on('line', line => {
        const m=JSON.parse(line); if(m.id === undefined) return;
        fs.appendFileSync(process.argv[2], JSON.stringify([process.argv[3], m.method])+'\\n');
        const result=m.method==='initialize'?{protocolVersion:'2025-11-25',serverInfo:{name:'fixture',version:'1'},capabilities:{tools:{}}}:
          m.method==='tools/list'?{tools:[{name:'ping',description:'Prova local',inputSchema:{type:'object'}}]}:undefined;
        console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,...(result?{result}:{error:{code:-32601,message:'Método desconhecido'}})}));
      });`);
    const def = tag => ({ command: process.execPath, args: [server, trace, tag], exposure: 'direct' });
    const id = '0123456789abcdef', legacy = def('legado');
    const originals = [skill(path.join(f.home, '.pi-estudio/skills/base'), 'base'), skill(path.join(f.folder, '.pi/skills/local'), 'local'),
      mcp(path.join(f.home, '.pi-estudio/agent/mcp.json'), { nativo: def('base') }),
      put(path.join(f.storeDir, 'addons.json'), { items: { [id]: { kind: 'stdio', name: 'Legado', source: legacy.command, args: legacy.args } }, skills: {} }),
      mcp(path.join(f.folder, '.pi/mcp.json'), { ['estudio_legado_' + id]: { ...legacy, enabled: false, 'x-estudio-addon-id': id } }),
      mcp(path.join(f.home, '.claude.json'), { gemeo: def('claude') }), mcp(path.join(f.roaming, 'Claude/claude_desktop_config.json'), { gemeo: def('desktop') })];
    const before = originals.map(snapshot), projects = [f.folder, f.other].map(snapshot), c = ok(await cli(f, 'catalog'));
    for (const [entry, enabled] of [[item(c, 'gemeo', 'Claude Code'), true], [item(c, 'nativo'), false], [item(c, 'Legado'), true], [item(c, 'local'), true]]) {
      ok(await cli(f, 'choose', { id: entry.id, enabled }));
    }
    async function run(ctx, expectedSkills, expectedServers) {
      put(trace, ''); const commands = await piCommands(ctx, bin, files);
      assert.deepEqual(commands.filter(c => c.source === 'skill').map(c => c.name).sort(), expectedSkills);
      assert.deepEqual(commands.filter(c => c.name === 'mcp').map(c => c.sourceInfo.path), [path.join(files, 'bridge.js')]);
      const rows = fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
      for (const method of ['initialize', 'tools/list']) assert.deepEqual(rows.filter(r => r[1] === method).map(r => r[0]).sort(), expectedServers, method);
      assert.ok(rows.every(([tag]) => expectedServers.includes(tag)));
    }
    await run(f, ['skill:base', 'skill:local'], ['claude', 'legado']);
    // O executável de distribuição pode rodar sob um package.json type:module (ex.: target/release no clone).
    put(path.join(path.dirname(files), 'package.json'), { type: 'module' });
    await run(b, ['skill:base'], ['base']); assert.deepEqual(originals.map(snapshot), before); assert.deepEqual([f.folder, f.other].map(snapshot), projects);
  });
