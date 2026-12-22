'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../../components/complementos');
const { PI_VERSION } = require(path.join(root, 'preload.cjs'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('conta só PTYs vivas do projeto; desfazer restaura a base de cada chat, inclusive com ACK atrasado', async () => {
  const { recordAddonCatalog, recordAddonAck, addonFeedback } = await import('../../src/addons.js');
  const project = {}, other = {};
  const tab = p => ({ project: p, running: true, addonAck: null, addonChanges: [] });
  const a = tab(project), b = tab(project), c = tab(other), gone = { ...tab(project), exited: true }, tabs = [a, b, c, gone];
  const choose = (revision, skill, mcp) => recordAddonCatalog(project, tabs, { revision, items: [
    { id: 'skill', enabled: skill, projectLocal: true }, { id: 'mcp', enabled: mcp, projectLocal: false }] });
  const ack = (t, revision, trusted = true) => recordAddonAck(t, { revision, trusted });
  const info = () => addonFeedback(project, tabs, a), counts = () => ({ ...info().counts });
  choose(0, false, false); assert.equal(info().state, 'unknown'); assert.equal(info().pendingCount, 2);
  ack(a, 0); ack(b, 0); choose(1, true, false); assert.deepEqual(counts(), { skill: 2 });
  choose(2, false, true); assert.deepEqual(counts(), { mcp: 2 });
  ack(b, 1); assert.deepEqual(counts(), { skill: 1, mcp: 2 });
  ack(a, null, false); assert.equal(info().state, 'unknown'); assert.equal(info().pendingCount, 2);
  ack(a, -1); ack(a, 2 ** 53); assert.equal(info().state, 'unknown'); assert.equal(counts().mcp, 2);
  ack(a, 2); assert.equal(info().state, 'confirmed'); assert.equal(info().pendingCount, 1);
  assert.deepEqual(counts(), { skill: 1, mcp: 1 });
  ack(a, 3); choose(3, true, true); // o OSC pode chegar antes do retorno de addons_choose
  assert.deepEqual(counts(), { mcp: 1 }); assert.equal(info().state, 'confirmed');
  ack(b, 3, false); assert.deepEqual(counts(), { skill: 1 }); assert.equal(addonFeedback(project, tabs, b).state, 'untrusted');
  assert.deepEqual(c.addonChanges, []); assert.deepEqual(gone.addonChanges, []);
  b.running = false; assert.deepEqual(counts(), {}); assert.equal(info().pendingCount, 0);
  assert.throws(() => choose(2, false, true), /revisão anterior/); assert.equal(info().state, 'confirmed');
  choose(4, false, true); choose(5, true, true); assert.deepEqual(counts(), {}); assert.equal(info().state, 'restored');
});

test('a PTY nova não é um ACK; trabalho, confirmação e histórico recuperado não autorizam reiniciar', async () => {
  const { recordAddonCatalog, recordAddonAck, addonFeedback } = await import('../../src/addons.js');
  const project = {}, t = { project, running: true, ready: true, piState: 'idle', sessionId: 'id', addonChanges: [] };
  const info = opts => addonFeedback(project, [t], t, opts);
  recordAddonCatalog(project, [t], { revision: 2, items: [{ id: 'one', enabled: true }] });
  assert.equal(info().state, 'unknown'); assert.equal(info().manualReload, true); assert.equal(info().counts.one, 1);
  recordAddonAck(t, { revision: 1, trusted: true }); assert.equal(info().canReload, true); assert.equal(info().manualReload, false);
  t.terminalUsed = true; assert.equal(info().manualReload, true); t.terminalUsed = false;
  t.sessionId = null; assert.equal(info().manualReload, true); t.sessionId = 'id';
  for (const overrides of [{ piState: 'working' }, { piState: 'blocked' }, { draft: true }, { pending: 'x' }, { sending: true }]) {
    const previous = { ...t }; Object.assign(t, overrides);
    assert.equal(info().canReload, false); assert.equal(info().pending, true, 'abrir outra continua disponível');
    for (const k of Object.keys(overrides)) t[k] = previous[k];
  }
  assert.equal(info({ busy: true }).canReload, true); assert.equal(info({ busy: true }).manualReload, true, 'processo de fundo permite só copiar, não reiniciar');
  assert.equal(info({ available: false }).canReload, false);
});

test('o preload retira o segredo inclusive dos processos auxiliares e seus filhos', () => {
  const key = randomBytes(32).toString('hex');
  const script = `if(process.env.ESTUDIO_ADDON_ACK_TOKEN)process.exit(3);
    process.exit(require('node:child_process').spawnSync(process.execPath,['-e','process.exit(process.env.ESTUDIO_ADDON_ACK_TOKEN ? 4 : 0)']).status);`;
  const result = spawnSync(process.execPath, ['--require', path.join(root, 'preload.cjs'), '-e', script], {
    env: { ...process.env, ESTUDIO_ADDON_ACK_TOKEN: key }, encoding: 'utf8' });
  assert.equal(result.status, 0); assert.equal(result.stdout, '');
});

test('a ponte não emite confirmação nem invalidação em JSON, RPC ou print, mesmo com reportador', async () => {
  const { bindBridge } = await import(pathToFileURL(path.join(root, 'bridge.js')));
  const dir = fs.realpathSync.native(os.tmpdir()), reports = [], handlers = new Map();
  const env = process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED;
  try {
    const api = { on: (name, fn) => handlers.set(name, fn), getCommands: () => [] };
    bindBridge(api, { folder: dir, storeDir: dir, mcp: false, reportAddons: (...args) => reports.push(args) },
      { projectChoices: () => ({}), loadProject: () => ({ revision: 0, skills: [], servers: [], native: [] }) }, {});
    for (const mode of ['json', 'rpc', 'print']) {
      const ctx = { mode, cwd: dir, isProjectTrusted: () => true, ui: { notify() {}, addAutocompleteProvider() { assert.fail('UI exclusiva da TUI'); } } };
      handlers.get('session_start')({}, ctx); handlers.get('resources_discover')({ cwd: dir }, ctx); handlers.get('session_shutdown')({}, ctx);
    }
    assert.deepEqual(reports, []);
  } finally { if (env === undefined) delete process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED; else process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED = env; }
});

test('no chat (RPC) aberto pelo Desktop, a confirmação sai só no modo rpc', async () => {
  const { bindBridge } = await import(pathToFileURL(path.join(root, 'bridge.js')));
  const dir = fs.realpathSync.native(os.tmpdir()), reports = [], handlers = new Map();
  const env = process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED;
  try {
    const api = { on: (name, fn) => handlers.set(name, fn), getCommands: () => [], registerTool() {}, registerCommand() {} };
    bindBridge(api, { folder: dir, storeDir: dir, mcp: false, mode: 'rpc', reportAddons: (...args) => reports.push(args) },
      { projectChoices: () => ({}), loadProject: () => ({ revision: 0, skills: [], servers: [], native: [] }) }, {});
    for (const mode of ['tui', 'json', 'print']) {
      const ctx = { mode, cwd: dir, isProjectTrusted: () => true, ui: { notify() {}, addAutocompleteProvider() {} } };
      handlers.get('session_shutdown')({}, ctx);
    }
    assert.deepEqual(reports, []);
    handlers.get('session_shutdown')({}, { mode: 'rpc', cwd: dir, isProjectTrusted: () => true, ui: { notify() {} } });
    assert.deepEqual(reports, [[null, false]]);
  } finally { if (env === undefined) delete process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED; else process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED = env; }
});

function installedPi() {
  // ESTUDIO_TEST_PI_MODULES: o node_modules de um Pi novo, para provar a troca antes de instalar.
  const name = '@earendil-works/pi-coding-agent', dirs = [...(process.env.ESTUDIO_TEST_PI_MODULES ? [process.env.ESTUDIO_TEST_PI_MODULES] : []),
    path.join(os.homedir(), '.pi-estudio', 'runtime', 'node_modules'),
    path.join(process.env.APPDATA || os.homedir(), 'npm', 'node_modules')];
  for (const modules of dirs) try {
    const dir = path.join(modules, name), p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (p.version === PI_VERSION) return path.join(dir, p.bin.pi);
  } catch { /* somente o Pi já instalado */ }
}
function installedPty() {
  for (const name of [process.env.ESTUDIO_TEST_NODE_PTY, 'node-pty', '@lydell/node-pty'].filter(Boolean)) try { return require(name); } catch {}
}
const cli = installedPi(), pty = installedPty();
// ESTUDIO_TEST_NODE_PTY pode apontar para uma instalação existente. Sem Desktop, rede, servidores ou mensagens ao modelo.
for (const trusted of [true, false]) test(`Pi ${PI_VERSION} em PTY ${trusted ? 'com' : 'sem'} confiança: carga, /reload nativo, falha sem ACK e recuperação`,
  { skip: (!cli || !pty) && `requer Pi ${PI_VERSION} e node-pty local` }, async t => {
    const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-ack-')));
    const dir = name => { const p = path.join(home, name); fs.mkdirSync(p, { recursive: true }); return p; };
    const files = dir('ponte'), folder = dir('projeto'), store = dir('privado'), agent = dir('agent');
    const put = (p, body) => fs.writeFileSync(p, body), file = path.join(files, 'SKILL.md');
    put(file, '---\nname: prova\ndescription: prova local\n---\nProva.\n');
    for (const f of ['bridge.js', 'preload.cjs', 'trail.cjs', 'sob-demanda.js']) fs.copyFileSync(path.join(root, f), path.join(files, f));
    put(path.join(files, 'policy.cjs'), `const p=require('node:path'), f=require('node:fs');
      exports.projectChoices=()=>({}); exports.loadProject=({storeDir})=>{if(process.env.ESTUDIO_ADDON_ACK_TOKEN)throw Error('herdado');
        const revision=Number(f.readFileSync(p.join(storeDir,'revision')));return {revision,servers:[],native:[],skills:[{id:'one',name:'prova',projectLocal:false,
          file:p.join(__dirname,revision===2?'arquivo-ausente':'SKILL.md')}]}};`);
    const proof = path.join(files, 'delay.js');
    put(proof, `import fs from 'node:fs'; import path from 'node:path'; export default pi=>{
      pi.on('resources_discover',async()=>{await new Promise(r=>setTimeout(r,80)); fs.appendFileSync(path.join(process.env.ESTUDIO_ADDON_STORE,'descobertas'),'x')});
    };`);
    const key = randomBytes(32).toString('hex'), env = { HOME: home, USERPROFILE: home, APPDATA: dir('roaming'), LOCALAPPDATA: dir('local'),
      TEMP: dir('tmp'), TMP: dir('tmp'), XDG_CONFIG_HOME: dir('xdg'), PI_OFFLINE: '1', PI_SKIP_VERSION_CHECK: '1', PI_TELEMETRY: '0', JITI_FS_CACHE: 'false',
      ESTUDIO_ADDON_PROJECT: folder, ESTUDIO_ADDON_STORE: store, ESTUDIO_ADDON_ACK_TOKEN: key, PI_PROGRAM_STATUS: '1',
      NODE_OPTIONS: `--require="${path.join(files, 'preload.cjs').replaceAll('\\', '/')}"` };
    for (const k of ['PATH', 'SystemRoot', 'windir', 'COMSPEC', 'PATHEXT', 'SystemDrive', 'LANG']) if (process.env[k]) env[k] = process.env[k];
    const revision = n => put(path.join(store, 'revision'), String(n)); revision(0);
    const proc = pty.spawn(process.execPath, [cli, '--agent-dir', agent, '--offline', '--no-session', '--no-extensions', '-e', 'builtin:mcp', trusted ? '--approve' : '--no-approve', '-e', proof],
      { env, cwd: folder, cols: 100, rows: 24, name: 'xterm-256color' });
    let exited = false, carry = '', invalid = false, leaked = false;
    const frames = [], discoveries = () => { try { return fs.statSync(path.join(store, 'descobertas')).size; } catch { return 0; } };
    proc.onExit(() => { exited = true; });
    proc.onData(data => {
      const text = carry + data; leaked ||= text.includes(key);
      for (const m of text.matchAll(/\x1b\]7581;(\d+;\d+;(-|\d+);([01]));([0-9a-f]{64})(?:\x07|\x1b\\)/g)) {
        invalid ||= createHash('sha256').update(`${m[1]}:${key}`).digest('hex') !== m[4];
        frames.push({ pid: +m[1].split(';')[0], seq: +m[1].split(';')[1], revision: m[2] === '-' ? null : +m[2], trusted: m[3] === '1', discovered: discoveries() });
      }
      const prefix = text.lastIndexOf('\x1b');
      carry = prefix < 0 ? '' : text.slice(prefix, prefix + 140); if (carry.includes('\x07') || carry === '\x1b\\') carry = '';
    });
    async function until(check) {
      const deadline = Date.now() + 18000;
      while (!check() && !exited && Date.now() < deadline) await wait(40);
      assert.ok(check(), `condição não confirmada pelo Pi: ${frames.length} relatórios, ${discoveries()} descobertas, saiu=${exited}`);
    }
    t.after(async () => { if (!exited) proc.kill(); for (let n = 0; !exited && n < 80; n++) await wait(50);
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 }); });
    const reload = async n => { revision(n); proc.write('/reload'); await wait(80); proc.write('\r'); };
    await until(() => frames.some(f => f.revision === 0)); await wait(200);
    await reload(1); await until(() => frames.some(f => f.revision === 1));
    await reload(2); await until(() => discoveries() === 3); await wait(180);
    assert.equal(frames.at(-1).revision, null, 'falha no recurso não herda o ACK anterior');
    await reload(3); await until(() => frames.some(f => f.revision === 3));
    assert.deepEqual(frames.map(f => f.revision), [0, null, 1, null, null, 3]);
    assert.deepEqual(frames.filter(f => f.revision !== null).map(f => f.discovered), [1, 2, 4]);
    assert.ok(frames.every((f, i) => f.seq === i + 1 && f.pid === frames[0].pid && f.trusted === (trusted && f.revision !== null)));
    assert.equal(invalid, false); assert.equal(leaked, false);
  });
