'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { once } = require('node:events');
const root = path.resolve(__dirname, '../../components/complementos');
const preload = path.join(root, 'preload.cjs'), bridge = path.join(root, 'bridge.js');
const { invocation, piPackage, PI_VERSION } = require(preload);

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio ponte-'));
  const cleanup = [];
  t.after(async () => { try { for (const fn of cleanup.reverse()) await fn(); }
    finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 80 }); } });
  const dir = (...parts) => { const p = path.join(tmp, ...parts); fs.mkdirSync(p, { recursive: true }); return fs.realpathSync.native(p); };
  const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content)); return file; };
  const home = dir('Casa'), folder = dir('Projeto A'), child = dir('Projeto A', 'filho'), storeDir = dir('Painel');
  const agent = dir('Casa', '.pi-estudio', 'agent');
  const env = { HOME: home, USERPROFILE: home, APPDATA: dir('roaming'), LOCALAPPDATA: dir('local'),
    TMP: dir('tmp'), TEMP: dir('tmp'), TMPDIR: dir('tmp'), XDG_CONFIG_HOME: dir('xdg'),
    PI_OFFLINE: '1', PI_SKIP_VERSION_CHECK: '1', PI_TELEMETRY: '0', JITI_FS_CACHE: 'false',
    ESTUDIO_ADDON_PROJECT: folder, ESTUDIO_ADDON_STORE: storeDir };
  for (const k of ['PATH', 'SystemRoot', 'windir', 'COMSPEC', 'PATHEXT', 'SystemDrive', 'LANG']) if (process.env[k]) env[k] = process.env[k];
  return { tmp, home, folder, child, agent, storeDir, dir, put, env, after: fn => cleanup.push(fn) };
}

const subcommands = ['install', 'remove', 'uninstall', 'update', 'list', 'config', 'auth', 'mcp'];
test('o preload só reconhece o bin declarado do pacote real, inclusive por junction; um node alheio não recebe argumentos', t => {
  const f = fixture(t), pkg = f.dir('node_modules', '@earendil-works', 'pi-coding-agent');
  const entry = f.put(path.join(pkg, 'dist', 'bundle', 'cli.js'), 'console.log(JSON.stringify(process.argv.slice(2)))');
  const sibling = f.put(path.join(pkg, 'dist', 'cli.js'), 'console.log(JSON.stringify(process.argv.slice(2)))');
  const manifest = { name: '@earendil-works/pi-coding-agent', version: PI_VERSION, bin: { pi: 'dist/bundle/cli.js' } };
  f.put(path.join(pkg, 'package.json'), manifest);
  const alias = path.join(f.tmp, 'apelido'); fs.symlinkSync(pkg, alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(piPackage(path.join(alias, 'dist', 'bundle', 'cli.js')).dir, pkg);
  assert.equal(piPackage(sibling), undefined);
  function run(script, args, cwd = f.folder, extraNodeArgs = []) {
    return spawnSync(process.execPath, [...extraNodeArgs, script, ...args], { cwd, env: { ...f.env, NODE_OPTIONS: `--require "${preload.replaceAll('\\', '/')}"` }, encoding: 'utf8' });
  }
  assert.deepEqual(JSON.parse(run(sibling, ['--skill', 'intacta']).stdout), ['--skill', 'intacta']);
  const inside = run(entry, ['--mode', 'json', '-p', 'Task: literal'], f.child);
  assert.equal(inside.status, 0); assert.ok(JSON.parse(inside.stdout).includes(bridge));
  const outside = f.dir('Projeto A vizinho');
  const escape = path.join(f.folder, 'fora'); fs.symlinkSync(outside, escape, process.platform === 'win32' ? 'junction' : 'dir');
  for (const cwd of [outside, escape]) { const r = run(entry, [], cwd); assert.equal(r.status, 2); assert.equal(r.stdout, ''); }
  for (const cmd of subcommands) assert.equal(invocation(['--agent-dir', f.agent, cmd, '--help'], f.tmp), undefined);
  const admin = ['--agent-dir', f.agent, 'auth', 'check'];
  assert.deepEqual(JSON.parse(run(entry, admin, outside).stdout), admin);
  // Em node -e o script não é argv[1]; um *argumento* que por acaso aponte ao Pi não ativa a ponte.
  assert.deepEqual(JSON.parse(run(entry, ['literal'], outside, ['-e', 'console.log(JSON.stringify(process.argv.slice(2)))']).stdout), ['literal']);
  // Se alguém reaproveitar -e fora do bootstrap, a extensão não pode ligar uma segunda cópia do MCP.
  f.put(entry, `import(${JSON.stringify(pathToFileURL(bridge).href)}).then(async m=>{await m.default({on(){},registerCommand(){}});console.log(JSON.stringify(process.argv.slice(2)))})`);
  const manual = spawnSync(process.execPath, [entry, 'literal'], { cwd: f.folder, env: f.env, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(manual.stdout), ['literal']);
  f.put(path.join(pkg, 'package.json'), { ...manifest, name: 'outro-pacote' });
  assert.deepEqual(JSON.parse(run(entry, ['authored'], outside).stdout), ['authored']);
});

test('reescreve somente os recursos geridos e preserva opções, seus valores, prompts e tudo após --', t => {
  const f = fixture(t), base = path.join(f.home, '.pi-estudio', 'skills');
  const originals = ['--agent-dir', f.agent, '--append-system-prompt', '--no-mcp', '--skill', 'explicita', '-e', 'existente.ts', '--no-approve'];
  const literal = ['--', '-e', 'builtin:mcp', '--skill', base];
  const args = ['-ne', '--skill', base, '-e', 'builtin:mcp', '--extension', 'builtin:codemode', ...originals, ...literal];
  const r = invocation(args, base);
  assert.equal(r.mcp, true); assert.ok(r.args.includes('--no-skills')); assert.deepEqual(r.args.slice(-literal.length), literal);
  assert.equal(r.args.filter(a => a === bridge).length, 1); assert.equal(r.args.filter(a => a === 'builtin:codemode').length, 1);
  assert.equal(r.args.filter(a => a === 'builtin:tool-search').length, 1);
  assert.equal(r.args.filter(a => a === 'builtin:mcp').length, 1); assert.equal(r.args.filter(a => a === base).length, 1);
  assert.deepEqual(r.args.slice(-literal.length - originals.length, -literal.length), originals);
  assert.equal(invocation(['--no-mcp', '-ne', '-e', 'builtin:mcp'], base).mcp, false);
  // A extensão MCP do terminal conta como builtin:mcp: a ponte entra no lugar dela.
  const terminal = invocation(['-ne', '-e', path.join(f.home, '.pi-estudio', 'extensions', 'mcp-sob-demanda', 'index.ts')], base);
  assert.equal(terminal.mcp, true); assert.ok(!terminal.args.some(a => a.endsWith('index.ts'))); assert.equal(terminal.args.filter(a => a === bridge).length, 1);
  assert.equal(invocation(['-ne'], base).mcp, false);
  const deniedChild = invocation(['--append-system-prompt', '--no-mcp', '--', '--no-mcp'], base, true);
  assert.equal(deniedChild.mcp, false);
  assert.equal(deniedChild.args.filter(a => a === '--no-mcp').length, 3, 'dois literais não são a opção nativa de segurança');
  assert.equal(invocation(['--export', 'sessao.jsonl'], base), undefined);
  for (const args of [['--export'], ['--export', ''], ['--append-system-prompt', '--agent-dir', f.agent, '--version']]) {
    assert.ok(invocation(args, base)?.args.includes(bridge), 'argumento não administrativo do Pi');
  }
  assert.deepEqual(invocation(['--skill', '--agent-dir', f.agent, base, 'texto'], base).args.slice(-3), ['--agent-dir', f.agent, 'texto']);
  fs.mkdirSync(base, { recursive: true });
  const alias = path.join(f.folder, 'atalho'); fs.symlinkSync(base, alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.ok(!invocation(['--skill', alias, '--skill', pathToFileURL(base).href], base).args.includes('--skill'));
});

async function hooks(t, trusted = true, outside, workdir) {
  const f = fixture(t), handlers = new Map(), notices = [], registrations = [];
  const s = (id, file, projectLocal) => ({ id, name: id, file: f.put(file, 'fixture'), projectLocal });
  const one = s('one', path.join(f.home, 'skill', 'SKILL.md'), false), local = s('local', path.join(f.folder, 'skill', 'SKILL.md'), true);
  const source = f.put(path.join(f.agent, 'mcp.json'), '{}'), override = f.put(path.join(f.folder, '.pi', 'mcp.json'), '{}');
  const n = (name, enabled, projectLocal = false) => ({ name, id: name, source: projectLocal ? override : source, enabled, projectLocal });
  const ext = (name, projectLocal, config) => ({ name, id: name, projectLocal, config });
  const long = 'demo__' + 'ab'.repeat(36);
  const selected = { skills: [one, local], native: [n('inherited', true, true), n('off', false), n('base', true)],
    servers: [ext(long, false, { command: 'demo' }), ext('local-ext', true, { command: 'demo' }),
      ext('no-provider', true, { url: 'https://example.invalid', auth: { provider: 'never' } })], warnings: [] };
  let overrides = { one: true, [long]: true, inherited: true }, scans = 0, choiceReads = 0, nativeApi, mcp, managerUses = 0;
  const ctx = { cwd: f.folder, ui: { notify: msg => notices.push(msg) }, isProjectTrusted: () => trusted };
  const pi = { on: (event, fn) => handlers.set(event, [...(handlers.get(event) || []), fn]),
    registerMcpServer: (name, config) => registrations.push({ name, config, extensionPath: bridge }), getMcpServers: () => registrations,
    getCommands: () => [{ name: 'skill:nome-no-pi', source: 'skill', sourceInfo: { path: one.file } }],
    tools: new Map(), registerTool(def) { pi.tools.set(def.name, def); }, registerCommand(name, def) { pi.command = def; } };
  const policy = { loadProject({ folder, storeDir }) { scans++; assert.equal(folder, f.folder); assert.equal(storeDir, f.storeDir); return selected; },
    projectChoices() { choiceReads++; if (!overrides) throw new Error('SENSITIVE-FIXTURE'); return { ...overrides }; } };
  const secret = { provider: 'SENSITIVE-FIXTURE' };
  const entry = (name, config, extra) => ({ name, source, scope: 'global', config, ...extra });
  const host = { getAgentDir: () => f.agent,
    loadMcpConfig(opts) {
      assert.equal(opts.agentDir, f.agent); assert.equal(opts.cwd, f.folder); assert.equal(opts.projectTrusted, trusted && !extra);
      const native = [entry('inherited', { enabled: false, url: 'https://example.invalid', auth: secret }, trusted ? { override } : {}),
        entry('base', { command: 'ok' }), entry('not-selected', { command: 'never' }), entry('off', { command: 'never' })];
      return { servers: native, errors: ['SENSITIVE-FIXTURE'], autoEnableCodemode: false };
    },
    createMcpExtension: opts => api => { nativeApi = api; mcp = opts; api.registerCommand('mcp', { handler() { managerUses++; } }); },
    createDefaultTransport: (...a) => a, resolveReadPath: (file, cwd) => path.resolve(cwd, file.replace(/^@/, '')) };
  const { bindBridge } = await import(pathToFileURL(bridge));
  const before = process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED;
  t.after(() => { if (before === undefined) delete process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED; else process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED = before; });
  const extra = outside && f.dir(outside);
  bindBridge(pi, { storeDir: f.storeDir, folder: f.folder, outside: extra, workdir: workdir && f.dir(...workdir), mcp: true }, policy, host);
  if (extra) ctx.cwd = extra;
  async function fire(type, event = {}, c = ctx) {
    for (const fn of handlers.get(type) || []) { const r = await fn({ type, ...event }, c); if (r != null) return r; }
  }
  await fire('session_start');
  const loaded = mcp.loadConfig(ctx);
  for (const name of ['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']) nativeApi.registerTool({ name });
  nativeApi.registerTool({ name: 'mcp__base__one', namespace: { name: 'mcp__base', aliases: ['base'] } });
  const tool = (toolName, input = {}, parentToolCallId) => fire('tool_call', { toolName, input, parentToolCallId });
  return { ...f, extra, one, local, long, ctx, notices, pi, nativeApi, mcp, secret, fire, tool, loaded, set: v => { overrides = v; },
    counts: () => ({ scans, choiceReads, managerUses }) };
}

test('filtra a configuração já validada do Pi pela origem efetiva; não escreve na origem nem concede auth a um import', async t => {
  const h = await hooks(t);
  assert.deepEqual(h.loaded.servers.map(e => e.name), ['inherited', 'base']); assert.equal(h.loaded.autoEnableCodemode, false);
  assert.deepEqual(h.loaded.servers[0].config, { enabled: true, url: 'https://example.invalid', auth: h.secret });
  assert.deepEqual(h.nativeApi.getMcpServers().map(e => e.name), [h.long, 'local-ext']);
  assert.ok(!JSON.stringify([h.loaded.errors, h.notices]).includes('SENSITIVE-FIXTURE'));
  assert.throws(() => h.mcp.updateConfig(h.loaded.servers[0], { enabled: true }), /painel/i);
  assert.deepEqual(await h.fire('resources_discover', { cwd: h.child }), { skillPaths: [h.one.file, h.local.file] });
  fs.unlinkSync(h.one.file); fs.mkdirSync(h.one.file); // O recurso selecionado nunca vira uma nova raiz de descoberta.
  assert.deepEqual(await h.fire('resources_discover', { cwd: h.child }), { skillPaths: [h.local.file] });
});

test('conversa numa cópia usa o cache MCP da pasta equivalente do projeto original, sem subir o servidor', async t => {
  const h = await hooks(t, true, undefined, ['Projeto A', '.estudio', 'copias', 'x']);
  const copia = path.join(h.folder, '.estudio', 'copias', 'x'), entry = { name: 'base', config: { command: 'ok' } };
  const init = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pi' } };
  const cache = dir => path.join(h.storeDir, 'mcp-sob-demanda', require('node:crypto').createHash('sha256')
    .update(JSON.stringify([entry.name, entry.config, path.resolve(dir)])).digest('hex') + '.json');
  const answer = async cwd => {
    const tr = h.mcp.createTransport(entry, cwd, undefined), got = [];
    tr.onMessage(m => got.push(m));
    try { await tr.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: init }); } catch { return 'subiu'; }
    await new Promise(r => setImmediate(r));
    return got[0]?.result?.serverInfo?.name;
  };
  for (const d of [path.dirname(cache(h.child)), path.join(copia, 'filho'), path.join(h.folder, 'outra')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(cache(h.child), JSON.stringify({ request: JSON.stringify(init), initialize: { serverInfo: { name: 'original' } }, tools: { tools: [] } }));
  assert.equal(await answer(path.join(copia, 'filho')), 'original');
  assert.equal(await answer(h.child), 'original');
  assert.equal(await answer(path.join(h.folder, 'outra')), 'subiu'); // Fora da cópia, a chave continua a própria pasta.
});

test('revogação verifica o mapa pequeno, não o inventário: namespace real (até truncado), chamada aninhada, recursos, read e /skill', async t => {
  const h = await hooks(t), tool = 'mcp__demo__ab_truncado_9413c0de';
  h.nativeApi.registerTool({ name: tool, namespace: { name: 'mcp__' + h.long, aliases: [h.long] }, execute: async () => 'OK' });
  const execute = () => h.pi.tools.get(tool).execute('id', {}, undefined, undefined, h.ctx);
  assert.equal(await h.tool(tool), undefined); assert.equal(await execute(), 'OK');
  h.set({ [h.long]: false, inherited: true }); // Revogado enquanto outro hook aguardava aprovação.
  await assert.rejects(async () => execute(), /indisponível/);
  assert.equal((await h.tool(tool, {}, 'codemode-1')).block, true);
  assert.equal((await h.tool('list_mcp_resources', { server: ' ' + h.long + ' ' }, 'parent')).block, true);
  for (const name of ['list_mcp_resources', 'list_mcp_resource_templates']) assert.equal((await h.tool(name, {})).block, true);
  assert.equal(await h.tool('read_mcp_resource', { server: 'base', uri: 'fixture:one' }), undefined);
  assert.equal(await h.tool('mcp__base__one'), undefined);
  assert.equal((await h.tool('read', { path: '@' + h.one.file }, 'nested')).block, true);
  for (const name of ['one', 'nome-no-pi']) assert.deepEqual(await h.fire('input', { text: `/skill:${name} args` }), { action: 'handled' });
  const other = path.join(h.folder, 'README.md'), options = { skills: [h.one.file, h.local.file, other].map(filePath => ({ filePath })), sections: { other: 'intacta' } };
  await h.fire('before_agent_start', { systemPromptOptions: options });
  assert.deepEqual(options, { skills: [h.local.file, other].map(filePath => ({ filePath })), sections: { other: 'intacta' } });
  assert.throws(() => h.mcp.createTransport({ name: h.long }, h.folder, {}), /indisponível/);
  assert.equal(h.mcp.createTransport({ name: 'base' }, h.folder, 'original')[2], 'original');
  await h.pi.command.handler('reconnect ' + h.long, h.ctx); assert.equal(h.counts().managerUses, 0);
  await h.pi.command.handler('reconnect base', h.ctx); assert.equal(h.counts().managerUses, 1);
  const before = h.counts();
  for (const name of ['codemode', 'tool_search', 'bash', 'write', 'custom', 'mcp__other_extension__x', 'mcp__' + h.long + '__tool_de_outra_extensao']) assert.equal(await h.tool(name), undefined);
  assert.equal(await h.tool('read', { path: other }), undefined); assert.deepEqual(h.counts(), before);
  h.set(null); // A falha de leitura também não pode ser impressa nem bloquear outras ferramentas.
  assert.equal((await h.tool('mcp__base__one')).block, true); assert.equal(await h.tool('read', { path: other }), undefined);
  assert.equal((await h.tool('read', { path: h.local.file })).block, true); assert.equal(h.counts().scans, 1);
  const reads = h.counts().choiceReads;
  assert.equal(await h.fire('input', { text: 'olá' }), undefined); assert.equal(h.counts().choiceReads, reads);
  assert.ok(!h.notices.join('').includes('SENSITIVE-FIXTURE'));
});

test('não carregado sem confiança e em cwd alheio; uma substituição de sessão fora da pasta não lê sequer a política', async t => {
  const h = await hooks(t, false);
  assert.deepEqual(h.loaded.servers.map(e => e.name), ['base']); assert.deepEqual(h.nativeApi.getMcpServers().map(e => e.name), [h.long]);
  assert.deepEqual(await h.fire('resources_discover', { cwd: h.folder }), { skillPaths: [h.one.file] });
  assert.deepEqual(await h.fire('input', { text: '/skill:local' }), { action: 'handled' });
  const before = h.counts(); h.ctx.cwd = h.dir('Vizinho');
  assert.deepEqual(await h.fire('resources_discover', { cwd: h.ctx.cwd }), { skillPaths: [] });
  assert.equal((await h.tool('mcp__base__one')).block, true); await h.fire('session_start');
  assert.deepEqual(h.mcp.loadConfig(h.ctx).servers, []); assert.deepEqual(h.nativeApi.getMcpServers(), []); assert.deepEqual(h.counts(), before);
});

test('pastas do projeto: o preload libera uma pasta extra ou o computador todo e, fora delas, explica o que fazer', t => {
  const f = fixture(t), pkg = f.dir('node_modules', '@earendil-works', 'pi-coding-agent');
  const entry = f.put(path.join(pkg, 'dist', 'cli.js'), 'console.log(JSON.stringify(process.argv.slice(2)))');
  f.put(path.join(pkg, 'package.json'), { name: '@earendil-works/pi-coding-agent', version: PI_VERSION, bin: { pi: 'dist/cli.js' } });
  const run = cwd => spawnSync(process.execPath, [entry, '--mode', 'json', '-p', 'x'], { cwd, env: { ...f.env, NODE_OPTIONS: `--require "${preload.replaceAll('\\', '/')}"` }, encoding: 'utf8' });
  const policy = require(path.join(root, 'policy.cjs'));
  const extra = f.dir('Projeto A-missao'), deep = f.dir('Projeto A-missao', 'sub'), other = f.dir('Outro');
  const refused = run(extra);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /fora das pastas deste projeto/); assert.match(refused.stderr, /add_project_folder/);
  assert.ok(refused.stderr.includes(extra));
  const after = policy.setFolders({ storeDir: f.storeDir, folder: f.folder, op: 'add', path: extra });
  assert.deepEqual(after.extra, [extra]); assert.equal(after.everywhere, false);
  for (const cwd of [extra, deep]) { const r = run(cwd); assert.equal(r.status, 0, r.stderr); assert.ok(JSON.parse(r.stdout).includes(bridge)); }
  assert.equal(run(other).status, 2);
  // Os erros que o painel mostra: pasta do próprio projeto, raiz de disco e pasta inexistente.
  assert.throws(() => policy.setFolders({ storeDir: f.storeDir, folder: f.folder, op: 'add', path: f.child }), /já faz parte/);
  assert.throws(() => policy.setFolders({ storeDir: f.storeDir, folder: f.folder, op: 'add', path: path.parse(f.tmp).root }), /Computador todo/);
  assert.throws(() => policy.setFolders({ storeDir: f.storeDir, folder: f.folder, op: 'add', path: path.join(f.tmp, 'nada') }), /não existe/);
  policy.setFolders({ storeDir: f.storeDir, folder: f.folder, op: 'everywhere', everywhere: true });
  assert.equal(run(other).status, 0);
  policy.setFolders({ storeDir: f.storeDir, folder: f.folder, op: 'everywhere', everywhere: false });
  const removed = policy.setFolders({ storeDir: f.storeDir, folder: f.folder, op: 'remove', path: extra });
  assert.deepEqual(removed, { folder: f.folder, extra: [], everywhere: false });
  assert.equal(run(extra).status, 2);
  // A lista é de um projeto só.
  const b = f.dir('Projeto B');
  policy.setFolders({ storeDir: f.storeDir, folder: b, op: 'everywhere', everywhere: true });
  assert.equal(run(other).status, 2);
});

test('subagente numa pasta extra usa a seleção do projeto da aba, mas não os complementos locais, que dependem da confiança na pasta', async t => {
  const h = await hooks(t, true, 'Projeto A-missao');
  assert.deepEqual(await h.fire('resources_discover', { cwd: h.extra }), { skillPaths: [h.one.file] });
  assert.deepEqual(h.loaded.servers.map(e => e.name), ['base']);
  assert.equal(await h.tool('mcp__base__one'), undefined);
  h.ctx.cwd = h.dir('Vizinho');
  assert.equal((await h.tool('mcp__base__one')).block, true);
});

test('pastas do projeto: a linha oculta só aparece quando a lista não é o padrão ou muda, e a ferramenta pergunta antes de incluir', async t => {
  const f = fixture(t), handlers = new Map(), tools = new Map(), asked = [];
  const pi = { on: (e, fn) => handlers.set(e, [...(handlers.get(e) || []), fn]), registerTool: d => tools.set(d.name, d) };
  const policy = require(path.join(root, 'policy.cjs'));
  const { bindFolders } = await import(pathToFileURL(bridge));
  bindFolders(pi, { storeDir: f.storeDir, folder: f.folder }, policy);
  const fire = async (type, event = {}) => { for (const fn of handlers.get(type) || []) { const r = await fn({ type, ...event }, {}); if (r != null) return r; } };
  const turn = () => fire('before_agent_start', { messageType: 'user' });
  let answer = false;
  const ctx = { cwd: f.folder, hasUI: true, ui: { confirm: async (title, body) => { asked.push(body); return answer; } } };
  const call = p => tools.get('add_project_folder').execute('id', { path: p }, undefined, undefined, ctx).then(r => r.content[0].text);
  await fire('session_start');
  assert.equal(await turn(), undefined); assert.equal(await turn(), undefined);
  const extra = f.dir('Projeto A-missao');
  assert.match(await call(f.child), /already in this project/); assert.equal(asked.length, 0);
  assert.match(await call(extra), /declined/); assert.equal(asked.length, 1); assert.ok(asked[0].includes(extra));
  assert.match(await call(extra), /already declined/); assert.equal(asked.length, 1);
  await fire('session_start'); answer = true;
  assert.match(await call(extra), /Included/);
  assert.deepEqual(policy.folders({ storeDir: f.storeDir, folder: f.folder }).extra, [extra]);
  assert.equal(await turn(), undefined, 'o resultado da ferramenta já contou ao agente');
  await fire('session_compact');
  const told = await turn();
  assert.equal(told.message.display, false); assert.ok(told.message.content.includes(extra)); assert.match(told.message.content, /add_project_folder/);
  assert.equal(await turn(), undefined);
  policy.setFolders({ storeDir: f.storeDir, folder: f.folder, op: 'everywhere', everywhere: true });
  assert.match((await turn()).message.content, /whole computer/);
  assert.match(await call(f.dir('Outro')), /already in this project/);
  assert.match(await tools.get('add_project_folder').execute('id', { path: extra }, undefined, undefined, { ...ctx, hasUI: false }).then(r => r.content[0].text), /No screen/);
});

function installedPi() {
  const pkg = '@earendil-works/pi-coding-agent';
  // ESTUDIO_TEST_PI_MODULES: o node_modules de um Pi novo, para provar a troca antes de instalar.
  const dirs = [...(process.env.ESTUDIO_TEST_PI_MODULES ? [path.join(process.env.ESTUDIO_TEST_PI_MODULES, pkg)] : []),
    path.join(os.homedir(), '.pi-estudio', 'runtime', 'node_modules', pkg),
    path.join(process.env.APPDATA || os.homedir(), 'npm', 'node_modules', pkg),
    path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules', pkg)];
  for (const dir of dirs) try {
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const file = path.join(dir, p.bin.pi); if (piPackage(file)?.version === PI_VERSION) return file;
  } catch { /* Não instalar para a prova. */ }
}

// Comandos RPC locais. Os turnos com ferramentas usam respostas SSE fixas no loopback, sem inferência.
async function rpc(t, cli, env, cwd, args) {
  const child = spawn(process.execPath, [cli, '--offline', '--mode', 'rpc', '--no-session', ...args], { env, cwd, windowsHide: true, stdio: 'pipe' });
  const close = once(child, 'close');
  const waiting = new Map(), notices = [];
  let seq = 0;
  readline.createInterface({ input: child.stdout }).on('line', line => {
    let v; try { v = JSON.parse(line); } catch { return; }
    if (v.type === 'response') waiting.get(v.id)?.(v);
    if (v.type === 'agent_settled') child.emit('proof:settled');
    if (v.type === 'extension_ui_request' && v.method === 'notify') notices.push(v.message);
  });
  child.stderr.resume(); // não copiar logs do host ou do servidor no relatório.
  let ending;
  const stop = () => ending ??= (async () => { child.stdin.end(); const timer = setTimeout(() => child.kill(), 4000); try { await close; } finally { clearTimeout(timer); } })();
  t.after(stop);
  return { pid: child.pid, notices, stop, async play(message = 'Prova local.') {
    await Promise.all([once(child, 'proof:settled', { signal: AbortSignal.timeout(18000) }), this.ask('prompt', { message })]);
  }, async ask(type, fields = {}) {
    const id = String(++seq); let timer;
    try {
      const reply = new Promise((resolve, reject) => {
        waiting.set(id, resolve); timer = setTimeout(() => reject(new Error('Tempo esgotado no RPC de prova: ' + type)), 25000);
        child.stdin.write(JSON.stringify({ type, id, ...fields }) + '\n');
      });
      const response = await Promise.race([reply, close.then(() => { throw new Error('Pi terminou antes de responder a ' + type); })]);
      assert.equal(response.success, true, type); return response.data;
    } finally { clearTimeout(timer); waiting.delete(id); }
  } };
}

const cli = installedPi();
test(`Pi ${PI_VERSION} real: recursos empacotados, trust e revogação SQLite no pai aberto e no boot do subagent (sem modelo)`, { skip: !cli && `Pi ${PI_VERSION} não instalado` }, async t => {
  const f = fixture(t), files = f.dir('Recursos Estúdio & 100%', 'complementos');
  const tauri = path.resolve(__dirname, '../../src-tauri');
  for (const [src, dest] of Object.entries(require(path.join(tauri, 'tauri.conf.json')).bundle.resources)) {
    if (dest.startsWith('complementos/')) fs.cpSync(path.resolve(tauri, src), path.join(path.dirname(files), dest), { recursive: true });
  }
  const policy = require(path.join(files, 'policy.cjs')), project = { folder: f.folder, storeDir: f.storeDir, home: f.home, roaming: f.env.APPDATA };
  let sentFixtureToken = false, replies = 0, wireId = 0, blockedAndHealthy = false, keptPrompt = false, childProof;
  function sse(res, name, args) {
    const call = name && { index: 0, type: 'function', id: 'call_' + ++wireId, function: { name, arguments: JSON.stringify(args) } };
    const delta = call ? { role: 'assistant', tool_calls: [call] } : { role: 'assistant', content: 'FIM.' };
    const chunk = { id: 'fixed', object: 'chat.completion.chunk', model: 'script', created: 1, choices: [{ index: 0, delta, finish_reason: call ? 'tool_calls' : 'stop' }] };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
  }
  const auth = http.createServer(async (req, res) => {
    if (req.url === '/v1/chat/completions') {
      let body = ''; for await (const chunk of req) body += chunk;
      const { messages } = JSON.parse(body), turn = messages.slice(messages.findLastIndex(m => m.role === 'user'));
      const user = JSON.stringify(turn[0]?.content) ?? '', tools = turn.filter(m => m.role === 'tool');
      const prompts = messages.filter(m => ['system', 'developer'].includes(m.role)).map(m => JSON.stringify(m.content)).join('\n');
      const probeTools = user.includes('CHECK_TOOLS');
      if (user.includes('TAKE_CHILD_FIXTURE')) {
        if (!probeTools) return sse(res);
        if (!tools.length) childProof = { prompt: prompts };
        const code = [scripts[0], 'return await tools.mcp__native__ok({})'][tools.length];
        if (code) return sse(res, 'codemode', { code }); // Tenta os dois, mesmo se o primeiro não foi anunciado.
        childProof.results = tools.map(m => JSON.stringify(m.content));
        return sse(res);
      }
      if (user.includes('DISPATCH_FIXTURE')) return messages.at(-1)?.role === 'tool' ? sse(res) :
        sse(res, 'subagent', { agent: 'worker', task: 'TAKE_CHILD_FIXTURE' + (probeTools ? ' CHECK_TOOLS' : ''), cwd: probeTools ? f.folder : f.child });
      if (!replies) keptPrompt = prompts.includes('REGRA_BASE_DE_PROVA') && prompts.indexOf('REGRA_PESSOAL_DE_PROVA') > prompts.indexOf('REGRA_BASE_DE_PROVA');
      const code = scripts[replies++];
      if (replies === 2) choose('external', false);
      if (!code) {
        const [before, after] = tools.map(m => JSON.stringify(m.content));
        blockedAndHealthy = before?.includes('OK external') && [0, 2, 4].every(i => after?.includes(i + ':Error: Complemento indisponível')) && after.includes('OK native') && after.includes('fixture:native');
      }
      return sse(res, code && 'codemode', { code });
    }
    sentFixtureToken ||= req.headers.authorization === 'Bearer local-fixture-only';
    res.writeHead(401, { 'WWW-Authenticate': 'Bearer realm="fixture"' }); res.end();
  });
  await new Promise(resolve => auth.listen(0, '127.0.0.1', resolve));
  f.after(() => new Promise(resolve => { auth.close(resolve); auth.closeAllConnections(); }));
  const ext = path.join(files, 'bridge.js');
  const base = path.join(f.home, '.pi-estudio', 'skills');
  const skill = (dir, name) => f.put(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Prova ${name}.\n---\nFixture.\n`);
  skill(base, 'base'); skill(base, 'omitida'); skill(path.join(f.folder, '.agents', 'skills'), 'local');
  const script = f.put(path.join(f.storeDir, 'server.cjs'), `const fs = require('node:fs');
    require('node:readline').createInterface({input:process.stdin}).on('line', l=>{const m=JSON.parse(l);if(m.id===undefined)return;
      fs.appendFileSync(require('node:path').join(__dirname,'visitas'), JSON.stringify([process.ppid,process.argv[2]+':'+m.method])+'\\n');
      const result=m.method==='initialize'?{protocolVersion:'2025-11-25',serverInfo:{name:'fixture',version:'1'},capabilities:{tools:{},resources:{}}}:
        m.method==='tools/list'?{tools:[{name:'ok',description:'fixture',inputSchema:{type:'object'}}]}:
        m.method==='tools/call'?{content:[{type:'text',text:'OK '+process.argv[2]}]}:
        m.method==='resources/list'?{resources:[{uri:'fixture:'+process.argv[2],name:'Fixture'}]}:{};
      console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));});`);
  const server = (tag, extra) => ({ command: process.execPath, args: [script, tag], ...extra });
  const globalFile = f.put(path.join(f.agent, 'mcp.json'), { mcpServers: { native: server('native', { enabled: false }), notAllowed: server('never'),
    needsAuth: { url: `http://127.0.0.1:${auth.address().port}/mcp`, auth: { provider: 'openai' } } } });
  const projectFile = f.put(path.join(f.folder, '.pi', 'mcp.json'), { mcpServers: { native: { exposure: 'deferred' }, needsAuth: { exposure: 'direct' },
    forbidden: { url: `http://127.0.0.1:${auth.address().port}/forbidden`, auth: { provider: 'fixture' } } } });
  const importedFile = f.put(path.join(f.folder, '.mcp.json'), { mcpServers: { external: server('external', { exposure: 'codemode' }), invalid: { command: 42 } } });
  f.put(path.join(f.agent, 'settings.json'), { defaultProjectTrust: 'always' });
  // O mesmo worker tem codemode antes e depois: a falta da ferramenta externa não pode ser falta de codemode.
  f.put(path.join(f.agent, 'agents', 'worker.md'), '---\nname: worker\ndescription: Prova isolada\nmodel: fixture/script\ntools: read,codemode\n---\nLeia a tarefa de prova.');
  const origin = name => `import fs from 'node:fs'; import path from 'node:path'; export default pi=>{
    pi.registerCommand('${name}',{description:'Origem do perfil',handler(){}});
    pi.on('before_agent_start',(_,ctx)=>{fs.appendFileSync(path.join(process.env.ESTUDIO_ADDON_STORE,'filhos'),JSON.stringify({pid:process.pid,cwd:ctx.cwd,commands:pi.getCommands().map(c=>c.name)})+'\\n')});
  }`;
  f.put(path.join(f.agent, 'extensions', 'origin.js'), origin('perfil-isolado'));
  f.put(path.join(f.home, '.pi', 'agent', 'extensions', 'origin.js'), origin('perfil-errado'));
  const sourceFiles = [globalFile, projectFile, importedFile], originals = sourceFiles.map(file => fs.readFileSync(file, 'utf8'));
  f.put(path.join(f.agent, 'models.json'), { providers: { fixture: { api: 'openai-completions', apiKey: 'dummy', baseUrl: `http://127.0.0.1:${auth.address().port}/v1`, models: [{ id: 'script' }] } } });
  const items = new Map(policy.catalog(project).items.map(e => [e.name, e]));
  const choose = (name, enabled) => policy.choose({ ...project, id: items.get(name).id, enabled });
  // A base vem ligada por padrão; desligar e religar grava uma seleção explícita antes do primeiro filho.
  for (const name of ['base', 'omitida', 'notAllowed']) choose(name, false);
  for (const name of ['base', 'local', 'native', 'external']) choose(name, true);
  const external = items.get('external').server, extTool = `mcp__${external}__ok`;
  const scripts = [`return await tools.${extTool}({})`, `
    const rows = await Promise.allSettled([tools.${extTool}({}), tools.mcp__native__ok({}),
      tools.read_mcp_resource({server:'${external}',uri:'fixture:external'}), tools.list_mcp_resources({server:'native'}),
      tools.list_mcp_resources({})]);
    return rows.map((r,i)=>i+':'+(r.status==='rejected'?String(r.reason):JSON.stringify(r.value)));`];
  const subagent = path.resolve(__dirname, '../../perfil/extensions/subagent/index.ts');
  const probe = f.put(path.join(files, 'proof.js'), `export default pi=>{
    pi.registerCommand('loadout',{description:'Prova local',handler:(_,ctx)=>ctx.ui.notify('ACTIVE:'+pi.getActiveTools().sort().join(','),'info')});
    pi.registerCommand('reload-proof',{description:'Recarga local',handler:(_,ctx)=>ctx.reload()});
  };`);
  const env = { ...f.env, NODE_OPTIONS: `--require="${path.join(files, 'preload.cjs').replaceAll('\\', '/')}"`,
    OPENAI_API_KEY: 'local-fixture-only' }; // Nunca herdar login/segredo real; o único HTTP é o loopback acima.
  const promptFile = f.put(path.join(f.home, 'prompt.md'), 'REGRA_BASE_DE_PROVA');
  const launch = ['--agent-dir', f.agent, '--skill', base, '-ne', '-e', 'builtin:mcp', '-e', probe, '-e', subagent, '--model', 'fixture/script',
    '--append-system-prompt', promptFile, '--append-system-prompt', 'REGRA_PESSOAL_DE_PROVA'];
  const parent = await rpc(f, cli, env, f.folder, [...launch, '--approve']);
  const { commands } = await parent.ask('get_commands');
  assert.deepEqual(commands.filter(c => c.name.startsWith('mcp')).map(c => c.name), ['mcp']);
  assert.deepEqual(commands.filter(c => c.source === 'skill').map(c => c.name).sort(), ['skill:base', 'skill:local']);
  assert.equal(commands.find(c => c.name === 'mcp').sourceInfo.path, ext);
  const skillInfo = commands.find(c => c.name === 'skill:base').sourceInfo;
  assert.equal(skillInfo.path, path.join(base, 'base', 'SKILL.md')); assert.equal(skillInfo.source, 'extension:bridge');
  assert.equal(skillInfo.scope, 'temporary'); assert.equal(skillInfo.baseDir, files);
  await parent.ask('prompt', { message: '/mcp' });
  assert.ok(parent.notices.some(s => /native: connected, 1 tools \(deferred\)/.test(s) && s.includes(external + ': connected, 1 tools') && !/notAllowed|invalid:|forbidden:/.test(s)));
  assert.equal(sentFixtureToken, true, 'o override válido conserva a autenticação do perfil');
  assert.ok(parent.notices.some(s => s.includes('needsAuth: needs sign-in')), '401 mantém o estado de autenticação nativo');
  await parent.ask('prompt', { message: '/loadout' });
  const active = parent.notices.find(s => s.startsWith('ACTIVE:')).slice(7).split(',');
  for (const name of ['codemode', 'tool_search']) assert.ok(active.includes(name));
  const state = await parent.ask('get_state'); assert.equal(state.model.provider, 'fixture');
  assert.equal(state.model.baseUrl, `http://127.0.0.1:${auth.address().port}/v1`);
  const trace = () => fs.readFileSync(path.join(f.storeDir, 'visitas'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  async function dispatch(p, count, probeTools = false) {
    const start = trace().length;
    childProof = undefined;
    await p.play('DISPATCH_FIXTURE' + (probeTools ? ' CHECK_TOOLS' : '')); // O subagent do perfil inicia o Pi em --mode json -p.
    const lines = fs.readFileSync(path.join(f.storeDir, 'filhos'), 'utf8').trim().split('\n'); assert.equal(lines.length, count);
    const child = JSON.parse(lines.at(-1)); assert.equal(child.cwd, probeTools ? f.folder : f.child); assert.notEqual(child.pid, p.pid);
    const visits = trace().slice(start);
    const calls = visits.filter(([, event]) => event.endsWith(':tools/call'));
    assert.ok(calls.every(([owner]) => owner === child.pid), 'nenhuma chamada do filho pode chegar a um transporte de outro Pi');
    return { commands: child.commands, proof: childProof, calls: calls.map(([, event]) => event), events: visits.map(([, event]) => event) };
  }
  const beforeOff = await dispatch(parent, 1, true);
  assert.ok(beforeOff.commands.includes('skill:base')); assert.match(beforeOff.proof.prompt, /<name>base<\/name>/);
  assert.match(beforeOff.proof.results[0], /OK external/); assert.match(beforeOff.proof.results[1], /OK native/);
  assert.deepEqual(beforeOff.calls, ['external:tools/call', 'native:tools/call']);
  await parent.play(); assert.equal(replies, 3); assert.equal(keptPrompt, true); assert.equal(blockedAndHealthy, true, 'mesmo script: servidor revogado bloqueado e irmão atende');
  choose('base', false);
  assert.equal((await parent.ask('prompt', { message: '/skill:base should-not-expand' })).disposition, 'handled');
  const visits = trace().filter(([owner]) => owner === parent.pid).map(([, event]) => event);
  assert.equal(visits.filter(s => s === 'external:initialize').length, 1); assert.equal(visits.filter(s => s === 'native:initialize').length, 1);
  assert.ok(visits.includes('native:tools/list')); assert.ok(!visits.some(s => s.startsWith('never:')));
  for (const name of ['native', 'external']) assert.equal(visits.filter(s => s === name + ':tools/call').length, 1);
  assert.deepEqual(visits.filter(s => s.includes(':resources/')), ['native:resources/list']);
  const afterOff = await dispatch(parent, 2, true); // Mesmo pai e pasta, sem /reload entre a escolha e este novo filho.
  assert.ok(afterOff.proof.results[0].includes(`tools.${extTool} does not exist`), 'o codemode do novo filho tentou exatamente a ferramenta revogada');
  assert.match(afterOff.proof.results[1], /OK native/);
  assert.deepEqual(afterOff.calls, ['native:tools/call']);
  assert.ok(!afterOff.events.some(s => s.startsWith('external:')), 'o servidor revogado nem recebe initialize do novo filho');
  const normal = afterOff.commands;
  assert.ok(normal.includes('mcp')); assert.ok(normal.includes('skill:local')); assert.ok(!normal.includes('skill:base') && !normal.includes('skill:omitida'));
  assert.match(afterOff.proof.prompt, /<name>local<\/name>/); assert.doesNotMatch(afterOff.proof.prompt, /<name>base<\/name>|Prova base\./);
  assert.ok(normal.includes('perfil-isolado')); assert.ok(!normal.includes('perfil-errado'));
  choose('native', false);
  await parent.ask('prompt', { message: '/reload-proof' });
  const afterReload = (await parent.ask('get_commands')).commands.map(c => c.name);
  assert.ok(afterReload.includes('skill:local')); assert.ok(!afterReload.includes('skill:base'));
  assert.deepEqual(afterReload.filter(n => n.startsWith('mcp')), ['mcp']); await parent.stop();
  choose('base', true);
  choose('notAllowed', true); // MCP global utilizável mesmo sem confiança; --no-mcp precisa impedi-lo de iniciar.
  const before = fs.readFileSync(path.join(f.storeDir, 'visitas'), 'utf8');
  const restricted = await rpc(f, cli, env, f.folder, [...launch, '--no-approve', '--no-mcp']);
  const cmd = (await restricted.ask('get_commands')).commands;
  assert.ok(cmd.every(c => !['mcp', 'skill:local', 'skill:omitida'].includes(c.name)));
  const { commands: inherited } = await dispatch(restricted, 3); assert.ok(inherited.includes('skill:base'));
  assert.ok(inherited.every(n => !['mcp', 'skill:local', 'skill:omitida'].includes(n)));
  await restricted.stop(); assert.equal(fs.readFileSync(path.join(f.storeDir, 'visitas'), 'utf8'), before);
  assert.deepEqual(sourceFiles.map(file => fs.readFileSync(file, 'utf8')), originals);
});

test('o preload aceita exatamente o Pi fixado em perfil/runtime', () => {
  const runtime = JSON.parse(fs.readFileSync(path.join(__dirname, '../../perfil/runtime/package.json'), 'utf8'));
  assert.equal(runtime.dependencies['@earendil-works/pi-coding-agent'], PI_VERSION);
});
