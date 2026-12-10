'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const privateNpm = require('../../components/complementos/private-npm.cjs');
const { previewGithub, installGithub, installedEntries } = require('../../components/complementos/github.cjs');

const A = 'fc8cf8b2331e83072a0562f3a4854ba57a027170', B = 'b'.repeat(40);
const sha = b => createHash('sha1').update(b).digest('hex');
const repo = 'upstash/context7', url = `https://github.com/${repo}`;
const md = (name = 'sample', detail = 'Uma skill de teste.') => `---\nname: ${name}\ndescription: ${detail}\n---\n# Skill de teste\n`;
const cfg = servers => JSON.stringify({ mcpServers: servers });
const http = { type: 'http', url: 'https://docs.example.org/mcp' };
// Campos operacionais reais de https://github.com/upstash/context7/blob/fc8cf8b2331e83072a0562f3a4854ba57a027170/server.json ; sem rede nos testes.
const context7 = { $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
  name: 'io.github.upstash/context7', title: 'Context7', description: 'Up-to-date docs for AI agents', version: '4.0.3',
  packages: [{ registryType: 'npm', identifier: '@upstash/context7-mcp', version: '4.0.3', transport: { type: 'stdio' },
    environmentVariables: [{ name: 'CONTEXT7_API_KEY', description: 'API key for authentication', isRequired: false, isSecret: true }] }],
  remotes: [{ type: 'streamable-http', url: 'https://mcp.context7.com/mcp', headers: [{ name: 'Authorization', isRequired: false, isSecret: true }] }] };

function filesToTree(files) {
  const nodes = new Map(), payload = new Map();
  for (const [file, val] of Object.entries(files)) {
    for (let p = path.posix.dirname(file); p !== '.' && !nodes.has(p); p = path.posix.dirname(p))
      nodes.set(p, { path: p, sha: sha('dir:' + p), type: 'tree', mode: '040000' });
    const bytes = Buffer.from(val);
    payload.set(file, bytes);
    nodes.set(file, { path: file, sha: sha(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes])), size: bytes.length, type: 'blob', mode: '100644' });
  }
  return { nodes, payload };
}
function fixture(t, files, options = {}) {
  const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'github-prova-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const storeDir = path.join(home, 'biblioteca privada');
  const state = { head: A, versions: { [A]: filesToTree(files) }, calls: [], bodies: [], ...options };
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const u = new URL(input);
    assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit'); assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(Object.keys(init.headers), ['Accept']);
    state.calls.push(u);
    if (state.intercept) { const res = await state.intercept(u, init); if (res) return res; }
    const result = data => new Response(data, { status: 200 });
    if (u.hostname === 'api.github.com') {
      const prefix = `/repos/${repo}/`;
      assert.ok(u.pathname.startsWith(prefix));
      const cmd = decodeURIComponent(u.pathname.slice(prefix.length));
      if (cmd.startsWith('commits/')) {
        const ref = cmd.slice('commits/'.length), revision = state.versions[ref] ? ref : ['HEAD', 'main', 'feature/test'].includes(ref) ? state.head : '';
        return revision ? result(state.overrideSha ?? revision) : new Response(null, { status: 404 });
      }
      assert.ok(cmd.startsWith('git/trees/'));
      const key = cmd.slice('git/trees/'.length);
      for (const [rev, { nodes }] of Object.entries(state.versions)) {
        const prefix = key === rev ? '' : [...nodes.values()].find(n => n.type === 'tree' && n.sha === key)?.path;
        if (prefix === undefined) continue;
        const stem = prefix ? prefix + '/' : '';
        const recursive = u.searchParams.get('recursive') === '1';
        const tree = [...nodes.values()].filter(n => n.path.startsWith(stem) && n.path !== prefix).map(n => ({ ...n, path: n.path.slice(stem.length) }))
          .filter(n => recursive || !n.path.includes('/'));
        return result(JSON.stringify(state.treeDoc?.({ tree, truncated: false }) ?? { tree, truncated: false }));
      }
    } else if (u.hostname === 'raw.githubusercontent.com') {
      const prefix = `/${repo}/`; assert.ok(u.pathname.startsWith(prefix));
      const [rev, ...parts] = u.pathname.slice(prefix.length).split('/').map(decodeURIComponent);
      const file = parts.join('/'), bytes = state.versions[rev]?.payload.get(file);
      state.bodies.push([rev, file]);
      if (bytes) return await state.raw?.(file, bytes) ?? result(bytes);
    } else assert.fail('O teste não autoriza rede, nem mesmo para o endpoint ou registro npm declarado.');
    return new Response(null, { status: 404 });
  });
  const active = () => installedEntries(storeDir);
  const preview = (args = {}) => previewGithub({ url, ...args });
  const install = (revision, ids, args = {}) => installGithub({ url, revision, ids, storeDir, ...args });
  return { home, storeDir, state, preview, install, active };
}

// Único duplo da provisão: materializa o bin *no estágio*, nunca depois da publicação.
function stubNpm(t) {
  return t.mock.method(privateNpm, 'install', async item => {
    const [[name, version]] = Object.entries(JSON.parse(fs.readFileSync(path.join(item, 'package.json'))).dependencies);
    const pkg = path.join(item, 'node_modules', ...name.split('/'));
    fs.mkdirSync(path.join(pkg, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, version, bin: './dist/index.js' }));
    fs.writeFileSync(path.join(pkg, 'dist', 'index.js'), 'throw new Error("não executar na prova");');
  });
}

test('manifesto público Context7: prévia fiel, HTTP direto, npm privado fixo, nunca registra/ativa globalmente', async t => {
  const provision = stubNpm(t);
  const { storeDir, state, preview, install, active } = fixture(t, { 'server.json': JSON.stringify(context7), 'README.md': 'npm install --global something' });
  assert.deepEqual(active(), []); assert.ok(!fs.existsSync(storeDir));
  const p = await preview({ url: 'https://github.com/Upstash/Context7.git/' });
  assert.equal(p.repo, repo); assert.equal(p.revision, A); assert.equal(p.choices.length, 2);
  assert.deepEqual(p.choices.map(c => c.kind).sort(), ['http', 'stdio']);
  assert.ok(p.choices.every(c => c.name === 'Context7'));
  assert.match(p.choices.find(c => c.kind === 'http').requirements, /Authorization/);
  const disclosure = p.choices.find(c => c.kind === 'stdio').requirements;
  assert.match(disclosure, /baix.*@upstash\/context7-mcp@4\.0\.3.*privad/i);
  assert.match(disclosure, /sem executar o MCP/); assert.equal(provision.mock.callCount(), 0);
  assert.deepEqual(state.bodies, [[A, 'server.json']]); assert.ok(!fs.existsSync(storeDir));
  const ids = p.choices.map(c => c.id);
  assert.equal(await install(A, ids), undefined);
  const inventory = active(); assert.deepEqual(inventory.map(e => e.id), ids);
  for (const e of inventory) {
    assert.equal(e.origin, 'GitHub · upstash/context7'); assert.equal(e.defaultEnabled, false); assert.equal(e.projectLocal, false);
    assert.ok(path.isAbsolute(e.source) && e.source.startsWith(storeDir + path.sep) && fs.existsSync(e.source));
    assert.match(e.server, /^[a-z][a-z0-9_]+$/);
  }
  assert.notEqual(inventory[0].server, inventory[1].server);
  assert.deepEqual(inventory.find(e => e.kind === 'http').definition, { url: 'https://mcp.context7.com/mcp', exposure: 'direct' });
  const npm = inventory.find(e => e.kind === 'stdio'), dir = path.dirname(npm.source);
  assert.equal(npm.problem, undefined); assert.ok(npm.definition); assert.equal(provision.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(npm.source)), { private: true, dependencies: { '@upstash/context7-mcp': '4.0.3' } });
  assert.match(fs.readFileSync(path.join(dir, '.npmrc'), 'utf8'), /cache=\.npm-cache/);
  const pkg = path.join(dir, 'node_modules', '@upstash', 'context7-mcp'), bin = path.join(pkg, 'dist', 'index.js');
  assert.deepEqual(npm.definition, { command: fs.realpathSync.native(process.execPath), args: [bin], exposure: 'direct' });
  const setVersion = (version, binPath) => fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@upstash/context7-mcp', version, bin: { 'context7-mcp': binPath } }));
  setVersion('4.0.4', './dist/index.js'); assert.match(active().find(e => e.kind === 'stdio').problem, /versão exata/);
  setVersion('4.0.3', '../outside.js'); assert.ok(!active().find(e => e.kind === 'stdio').definition);
  setVersion('4.0.3', 'README.md'); fs.writeFileSync(path.join(pkg, 'README.md'), '#!/usr/bin/env node\n');
  assert.ok(!active().find(e => e.kind === 'stdio').definition);
  setVersion('4.0.3', './dist/index.js'); const ready = active().find(e => e.kind === 'stdio');
  assert.equal(ready.problem, undefined); assert.deepEqual(ready.definition, npm.definition);
  fs.appendFileSync(path.join(dir, '.npmrc'), 'bin-links=true\n'); assert.ok(active().find(e => e.kind === 'stdio').problem);
  await assert.rejects(install(A, ids), /cadastro npm incompleto/);
  assert.equal(provision.mock.callCount(), 1);
  assert.ok(!state.calls.some(u => u.href.includes('registry.npm') || u.href.includes('README')));
});

test('skill em /tree/ref/pasta: todos os recursos binários e aninhados vêm do SHA pré-visualizado', async t => {
  const base = 'skills/minha pasta', source = `${base}/SKILL.md`;
  const body = '\ufeff' + md('desenhar', '>\n  Cria ilustrações\n  em duas linhas.').replaceAll('\n', '\r\n');
  const files = { [source]: body, [`${base}/assets/figura 2.png`]: Buffer.from([0, 127, 128, 255]), [`${base}/scripts/tool.js`]: 'throw Error("não executar")',
    [`${base}/references/exemplo.md`]: '# Recurso', 'skills/fora/SKILL.md': md('fora'), 'README.md': 'not metadata' };
  const { state, storeDir, preview, install, active } = fixture(t, files);
  const treeUrl = `${url}/tree/feature%2Ftest/skills/minha%20pasta/`;
  state.versions[A].nodes.get(`${base}/scripts/tool.js`).mode = '100755';
  const p = await preview({ url: treeUrl }); assert.equal(p.choices.length, 1);
  assert.equal(p.choices[0].name, 'desenhar'); assert.equal(p.choices[0].detail, 'Cria ilustrações em duas linhas.');
  assert.deepEqual(state.bodies, [[A, source]]);
  state.versions[B] = filesToTree({ ...files, [source]: md('mudou') }); state.head = B;
  await install(p.revision, [p.choices[0].id], { url: treeUrl }); const [e] = active();
  assert.equal(e.id, p.choices[0].id); assert.equal(e.skillFile, path.join(e.source, 'SKILL.md'));
  assert.equal(fs.readFileSync(e.skillFile, 'utf8'), body);
  assert.deepEqual(fs.readFileSync(path.join(e.source, 'assets', 'figura 2.png')), Buffer.from([0, 127, 128, 255]));
  const script = path.join(e.source, 'scripts', 'tool.js'); assert.ok(fs.existsSync(script));
  if (process.platform !== 'win32') assert.ok(fs.statSync(script).mode & 0o100);
  assert.ok(state.bodies.every(([rev, f]) => rev === A && f.startsWith(base + '/')));
  assert.equal(fs.readdirSync(storeDir).length, 1);
  fs.unlinkSync(script); assert.match(active()[0].problem, /recursos da skill/);
  fs.writeFileSync(e.skillFile, md('mudou')); assert.ok(active()[0].problem && !active()[0].skillFile);
});

test('mcpServers explícito: HTTP e npx fixo sim; shell, opções e segredos não', async t => {
  stubNpm(t);
  const secret = 'my-credential-never-store';
  const { preview, install, active } = fixture(t, { '.mcp.json': cfg({ docs: http, cli: { command: 'npx', args: ['-y', 'demo@1.2.3-beta.1'] },
    shell: { command: 'powershell', args: ['-Command', 'do-not-run'] }, leak: { url: 'https://example.org/mcp', headers: { Authorization: secret } },
    args: { command: 'npx', args: ['-y', 'demo@1.2.3', '--token', secret] }, mutable: { command: 'npx', args: ['demo@latest'] } }) });
  const p = await preview(); assert.deepEqual(p.choices.map(c => c.name).sort(), ['cli', 'docs']);
  assert.ok(!JSON.stringify(p).includes(secret)); assert.match(p.choices[0].requirements, /Não importados/);
  await install(A, p.choices.map(c => c.id)); const docs = active().find(e => e.name === 'docs');
  assert.deepEqual(docs.definition, { url: http.url, exposure: 'direct' });
  assert.ok(!fs.readFileSync(docs.source, 'utf8').includes(secret));
});

test('lotes imutáveis: rejeita repetição, seleção mista/obsoleta e revisão mutável; permite outro item', async t => {
  const files = { 'one/SKILL.md': md('one'), 'two/SKILL.md': md('two') };
  const { storeDir, preview, install, active, state } = fixture(t, files);
  const p = await preview(), [one, two] = p.choices.map(c => c.id);
  await assert.rejects(install('main', [one]), /SHA/); await assert.rejects(install(A, [one, one]), /duplicada/);
  await assert.rejects(install(A, [one, 'gh-' + '0'.repeat(32)]), /seleção/); assert.ok(!fs.existsSync(storeDir));
  await install(A, [one]); await assert.rejects(install(A, [two, one]), /já instalado/); assert.deepEqual(active().map(e => e.id), [one]);
  state.versions[B] = filesToTree({ ...files, 'one/SKILL.md': md('one', 'Outra versão.') });
  const next = await preview({ revision: B }); assert.notEqual(next.choices[0].id, one);
  await assert.rejects(install(B, [two]), /seleção/); // ID de A não serve para B, mesmo em um arquivo idêntico.
  await assert.rejects(install(B, [next.choices[0].id]), /já instalado/);
  assert.equal(fs.readFileSync(active()[0].skillFile, 'utf8'), files['one/SKILL.md']);
  await install(A, [two]); assert.deepEqual(active().map(e => e.id), [one, two]);
});

test('o mesmo endpoint em dois formatos não cria dois MCPs, nem em transações separadas', async t => {
  const remote = context7.remotes[0].url;
  const { preview, install, active } = fixture(t, { 'server.json': JSON.stringify({ ...context7, packages: [] }), '.mcp.json': cfg({ alias: { url: remote } }) });
  const { choices } = await preview(), ids = choices.map(c => c.id);
  assert.equal(ids.length, 2); await assert.rejects(install(A, ids), /duplicadas/); assert.deepEqual(active(), []);
  await install(A, [ids[0]]); await assert.rejects(install(A, [ids[1]]), /já instalado/); assert.equal(active().length, 1);
});

test('falha no segundo recurso não publica nem deixa resíduos; SHA do blob é conferido', async t => {
  const { state, storeDir, preview, install, active } = fixture(t, { 'one/SKILL.md': md('one'), 'two/SKILL.md': md('two'), 'two/zzz.dat': 'abc' });
  const p = await preview(); state.raw = file => file.endsWith('.dat') ? new Response('def') : undefined;
  await assert.rejects(install(A, p.choices.map(c => c.id)), /Blob diferente/);
  assert.deepEqual(active(), []); assert.deepEqual(fs.readdirSync(storeDir), []);
});

test('duas instalações concorrentes sobrepostas nunca aparecem pela metade nem duplicam', async t => {
  const { preview, install, active, storeDir } = fixture(t, { 'one/SKILL.md': md('one'), 'two/SKILL.md': md('two') });
  const { choices } = await preview(); const ids = choices.map(c => c.id);
  const res = await Promise.allSettled([install(A, ids), install(A, ids)]);
  assert.equal(res.filter(r => r.status === 'fulfilled').length, 1); assert.equal(active().length, 2); assert.equal(fs.readdirSync(storeDir).length, 1);
});

test('URLs, revisão e origem estritas antes do fetch; SHA confirmado mesmo com resposta inesperada', async t => {
  const { preview, state } = fixture(t, { 'SKILL.md': md() });
  for (const bad of ['http://github.com/a/b', 'https://github.com.evil.org/a/b', 'https://token@github.com/a/b', 'https://github.com:444/a/b',
    url + '?token=x', url + '#x', `${url}/blob/main/SKILL.md`, `${url}/tree/main/a/../b`, `${url}/tree/main/%2E%2e/x`, `${url}/tree/main/%2Ffoo`,
    `${url}/tree/main/%5c%5cserver`, `${url}/tree/main/.GiT`, `${url}/tree/main/file:stream`, `${url}/tree/HEAD/COM1.txt`]) {
    await assert.rejects(preview({ url: bad }), /Use https/);
  }
  await assert.rejects(preview({ url: `${url}/tree/${A}`, revision: B }), /difere/);
  assert.equal(state.calls.length, 0);
  state.overrideSha = B; await assert.rejects(preview({ revision: A }), /SHA exato/);
});

// Formato real: https://github.com/rpvsilva/dotagents/tree/0d97d42edfb2452d7cd71c57329c6c8538bdc986/mcp
test('servers.json em subpasta; GitHub pode devolver JSON do commit mesmo com Accept: sha', async t => {
  const { preview, install, active, state } = fixture(t, { 'mcp/servers.json': cfg({ context7: { type: 'http', url: 'https://mcp.context7.com/mcp' },
    playwright: { type: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@0.0.83'] } }) });
  state.overrideSha = JSON.stringify({ sha: A, commit: { message: 'x'.repeat(8192) } });
  const sub = `${url}/tree/${A}/mcp`, { choices } = await preview({ url: sub });
  assert.deepEqual(choices.map(c => c.kind), ['http', 'stdio']);
  await install(A, [choices[0].id], { url: sub }); assert.ok(active()[0].definition.url);
  state.overrideSha = JSON.stringify({ sha: B }); await assert.rejects(preview({ url: sub }), /SHA exato/);
});

test('falha, bin ausente/incorreto ou cancelamento após npm não publicam nem o HTTP do mesmo lote', async t => {
  const { preview, install, active, storeDir } = fixture(t, { 'server.json': JSON.stringify(context7) });
  const ids = (await preview()).choices.map(c => c.id), controller = new AbortController();
  const provision = t.mock.method(privateNpm, 'install', async () => {});
  await assert.rejects(install(A, ids), /bin Node/);
  for (const [override, reason] of [[{ version: '9.9.9' }, /versão exata/], [{ bin: '../fora.js' }, /caminho relativo/],
    [{ bin: { a: 'index.js', b: 'index.js' } }, /único/], [{ bin: 'tool.cmd' }, /JavaScript/]]) {
    provision.mock.mockImplementation(async item => {
      const pkg = path.join(item, 'node_modules/@upstash/context7-mcp'); fs.mkdirSync(pkg, { recursive: true });
      fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@upstash/context7-mcp', version: '4.0.3', bin: 'index.js', ...override }));
      fs.writeFileSync(path.join(pkg, 'tool.cmd'), 'rem não executar');
    });
    await assert.rejects(install(A, ids), reason); assert.deepEqual(active(), []);
  }
  provision.mock.mockImplementation(async () => { throw Error('npm indisponível.'); });
  await assert.rejects(install(A, ids), /npm indisponível/);
  provision.mock.mockImplementation(async () => { controller.abort('SEGREDO'); });
  await assert.rejects(install(A, ids, { signal: controller.signal }), e => /cancelad/.test(e.message) && !e.message.includes('SEGREDO'));
  assert.deepEqual(active(), []); assert.deepEqual(fs.readdirSync(storeDir), []);
});

const live = { skip: process.env.ESTUDIO_PROVA_GITHUB_NPM !== '1' && 'rede pública: habilite ESTUDIO_PROVA_GITHUB_NPM=1' };
test('ao vivo: prévias em commits públicos imutáveis, inclusive servers.json em subpasta', live, async () => {
  const dot = '0d97d42edfb2452d7cd71c57329c6c8538bdc986';
  for (const [link, revision, name, spec] of [[`${url}/tree/${A}`, A, 'Context7', '@upstash/context7-mcp@4.0.3'],
    [`https://github.com/rpvsilva/dotagents/tree/${dot}/mcp`, dot, 'playwright', '@playwright/mcp@0.0.83']]) {
    const p = await previewGithub({ url: link }); assert.equal(p.revision, revision);
    assert.ok(p.choices.some(c => c.kind === 'stdio' && c.name === name && c.requirements.includes(spec)));
    assert.ok(p.choices.some(c => c.kind === 'http' && c.detail.includes('https://mcp.context7.com/mcp')));
  }
});

test('ao vivo: npm real prepara which@4.0.0 e dependência em store descartável, sem executar o bin', live, async t => {
  const { home, preview, install, active } = fixture(t, { 'servers.json': cfg({ example: { command: 'npx', args: ['which@4.0.0'] } }) });
  const marker = 'NPM-PROVA-PRIVADA', userconfig = path.join(home, 'ignorar.npmrc');
  fs.writeFileSync(userconfig, `//registry.npmjs.org/:_authToken=${marker}\n`);
  const polluted = { NPM_CONFIG_REGISTRY: 'https://registro.invalid/', NPM_CONFIG_USERCONFIG: userconfig, NPM_TOKEN: marker,
    NPM_CONFIG_GLOBAL: 'true', NPM_CONFIG_PREFIX: path.join(home, 'prefixo-global'), NPM_CONFIG_CACHE: path.join(home, 'cache-global'),
    PATH: home, NODE_OPTIONS: '--opcao-de-teste-inexistente' };
  for (const [key, value] of Object.entries(polluted)) {
    const old = process.env[key]; t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; }); process.env[key] = value;
  }
  const p = await preview(); await install(p.revision, [p.choices[0].id]);
  const [e] = active(), dir = path.dirname(e.source), lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json')));
  assert.equal(lock.packages['node_modules/which'].version, '4.0.0'); assert.ok(lock.packages['node_modules/isexe']);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['.npmrc', 'node_modules', 'package-lock.json', 'package.json']);
  assert.ok(!fs.existsSync(path.join(dir, 'node_modules/.bin'))); assert.equal(e.problem, undefined); assert.equal(e.defaultEnabled, false);
  assert.equal(e.definition.command, fs.realpathSync.native(process.execPath)); assert.ok(fs.existsSync(e.definition.args[0]));
  assert.ok(!JSON.stringify(lock).includes(marker));
  assert.ok(!fs.existsSync(polluted.NPM_CONFIG_PREFIX) && !fs.existsSync(polluted.NPM_CONFIG_CACHE));
});

test('metadados de árvore portáveis: travessia, ADS, nomes reservados, colisões de caixa/arquivo/pasta', async t => {
  const { state, preview } = fixture(t, { 'SKILL.md': md() });
  const extra = path => ({ path, type: 'blob', mode: '100644', size: 0, sha: '0'.repeat(40) });
  for (const paths of [['../x'], ['/abs'], ['C:/x'], ['docs\\x'], ['.GiT/config'], ['dir/file:zone'], ['NUL.md'], ['git~1/config'], ['end.'], ['name '],
    ['skill.md'], ['Icon', 'icon/a'], ['a', 'a/b'], ['dir/A', 'Dir/B']]) {
    state.treeDoc = d => ({ ...d, tree: [...d.tree, ...paths.map(extra)] });
    await assert.rejects(preview(), /[Cc]aminho|[Cc]olisão/);
  }
  state.treeDoc = d => ({ ...d, truncated: true }); await assert.rejects(preview(), /incompleta/);
});

test('nenhum symlink, submódulo ou ponteiro LFS vira recurso local', async t => {
  const { state, preview, install, active } = fixture(t, { 'skill/SKILL.md': md(), 'skill/res': 'version https://git-lfs.github.com/spec/v1\noid sha256:123\nsize 9\n' });
  for (const [type, mode] of [['blob', '120000'], ['commit', '160000']]) {
    state.treeDoc = d => ({ ...d, tree: d.tree.map(n => n.path.endsWith('/res') ? { ...n, type, mode } : n) });
    await assert.rejects(preview(), /link simbólico, submódulo/);
  }
  state.treeDoc = undefined;
  const p = await preview(); await assert.rejects(install(A, [p.choices[0].id]), /LFS/); assert.deepEqual(active(), []);
});

test('protege o store e o manifesto local contra junctions/links e caminhos de metadados alterados', async t => {
  const { home, storeDir, preview, install, active } = fixture(t, { 'SKILL.md': md() });
  const p = await preview(), ids = p.choices.map(c => c.id), victim = path.join(home, 'fora');
  fs.mkdirSync(victim); fs.symlinkSync(victim, storeDir, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(install(A, ids), /sem links/); assert.deepEqual(fs.readdirSync(victim), []);
  fs.unlinkSync(storeDir); await install(A, ids); const [e] = active();
  fs.rmSync(e.source, { recursive: true }); fs.symlinkSync(victim, e.source, process.platform === 'win32' ? 'junction' : 'dir');
  assert.ok(active()[0].problem && !active()[0].skillFile);
  const manifest = path.join(storeDir, fs.readdirSync(storeDir)[0], 'manifest.json'), data = JSON.parse(fs.readFileSync(manifest));
  data.items[0].file = '../SKILL.md'; fs.writeFileSync(manifest, JSON.stringify(data));
  assert.throws(active, /Metadados/); assert.deepEqual(fs.readdirSync(victim), []);
});

test('limites: não seleciona bundle enorme, não aceita tamanho mentiroso nem lista ilimitada', async t => {
  const { state, preview, install } = fixture(t, { 's/SKILL.md': md(), 's/item': 'a' });
  state.treeDoc = d => ({ ...d, tree: d.tree.map(n => n.path.endsWith('/item') ? { ...n, size: 80 * 1024 * 1024 } : n) });
  await assert.rejects(preview(), /limite/);
  state.treeDoc = undefined; const p = await preview();
  state.raw = file => file.endsWith('/item') ? new Response(new ReadableStream({ start(c) { c.enqueue(Buffer.from('a')); c.enqueue(Buffer.from('b')); c.close(); } })) : undefined;
  await assert.rejects(install(A, [p.choices[0].id]), /tamanho/);
  const blob = state.versions[A].nodes.get('s/SKILL.md');
  state.treeDoc = d => ({ ...d, tree: Array.from({ length: 80 }, (_, i) => ({ ...blob, path: `s${i}/SKILL.md` })) });
  await assert.rejects(preview(), /Manifestos demais/);
});

test('seleção inteira é limitada mesmo com o mesmo blob em muitas skills; até a publicação o inventário fica vazio', async t => {
  const originals = { 'a/SKILL.md': md('a'), 'b/SKILL.md': md('b') };
  for (const s of ['a', 'b']) for (let i = 0; i < 90; i++) originals[`${s}/${i}.dat`] = 'um só blob';
  const { state, preview, install, active, storeDir } = fixture(t, originals);
  const { choices } = await preview(); await assert.rejects(install(A, choices.map(c => c.id)), /seleção conjunta/);
  assert.ok(!fs.existsSync(storeDir));
  state.raw = file => { if (file.endsWith('.dat')) { assert.deepEqual(active(), []); assert.ok(fs.readdirSync(storeDir).some(f => f.startsWith('.github-stage-'))); } };
  await install(A, [choices[0].id]); assert.equal(active().length, 1);
});

test('falha de rede, redirecionamento, rate limit e comprimento declarado não tentam outra origem', async t => {
  const { preview, state } = fixture(t, {});
  const cases = [[() => { throw Error('PRIVATE-NETWORK-DATA'); }, /tempo esgotado/],
    [() => new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } }), /HTTP 302/],
    [() => new Response(null, { status: 429 }), /anônima/], [() => new Response('x', { headers: { 'content-length': '9000000' } }), /tamanho/]];
  for (const [hook, reason] of cases) { state.intercept = hook; await assert.rejects(preview(), err => reason.test(err.message) && !err.message.includes('PRIVATE-NETWORK-DATA')); }
  state.intercept = () => new Response(new ReadableStream({ start(c) { c.error(Error('PRIVATE-STREAM-DATA')); } }));
  await assert.rejects(preview(), err => /rede/.test(err.message) && !err.message.includes('PRIVATE-STREAM-DATA'));
  assert.equal(state.calls.length, cases.length + 1); assert.ok(state.calls.every(u => u.hostname === 'api.github.com'));
});

test('razões de incompatibilidade não repetem credenciais nem inventam instalação de binário/editor', async t => {
  const { state, preview } = fixture(t, {});
  const cases = [
    [{ 'README.md': 'Run a downloaded installer', 'Binaries/server.exe': 'MZ' }, /releases.*binários/],
    [{ 'server.json': JSON.stringify({ name: 'io/acme', packages: [{ registryType: 'oci', transport: { type: 'stdio' } }] }) }, /binário externo/],
    [{ 'mcp.json': cfg({ editor: { command: 'UnrealEditor.exe', args: [] } }) }, /plugin compatível/],
    [{ '.mcp.json': cfg({ cli: { command: 'npx', args: ['example@^1'] } }) }, /versão exata/],
    [{ '.mcp.json': cfg({ cli: { url: 'https://user:secret@example.com/mcp' } }) }, /sem tokens/],
    [{ '.mcp.json': cfg({ cli: { url: 'https://example.com/mcp?token=secret' } }) }, /sem tokens/],
    [{ 'server.json': JSON.stringify({ ...context7, packages: [], remotes: [{ type: 'streamable-http', url: http.url, headers: [{ name: 'Authorization', value: 'VERY-PRIVATE', isRequired: true }] }] }) }, /nenhuma credencial é copiada/],
    [{ 'server.json': JSON.stringify({ ...context7, remotes: [], packages: [{ ...context7.packages[0], registryBaseUrl: 'https://user:pw@private.example' }] }) }, /Registro/],
    [{ '.mcp.json': cfg({ Docs: http, docs: http }) }, /colisão/],
    [{ 'SKILL.md': md('bad/name') }, /frontmatter/],
    [{ 'SKILL.md': md('con') }, /frontmatter/],
    [{ 'skill.md': md() }, /grafia/],
    [{ 'SKILL.md': '---\nname: &anchor demo\ndescription: *anchor\n---\n' }, /frontmatter/],
    [{ 'SKILL.md': md(), '.mcp.json': cfg({ no: { url: http.url, headers: { Authorization: 'VERY-PRIVATE' } } }) }, /credenciais/],
    [{ '.mcp.json': '{"mcpServers":{"docs":{"url":"https://example.com", "\\u0075rl":"https://example.net"}}}' }, /duplicada/],
    [{ 'SKILL.md': '---\nname: a\nname: b\ndescription: test\n---\n' }, /frontmatter/],
    [{ 'SKILL.md': md(), '.npmrc': '//registry.npmjs.org/:_authToken=VERY-PRIVATE' }, /configuração privada/],
  ];
  for (const [files, reason] of cases) {
    state.versions[A] = filesToTree(files);
    await assert.rejects(preview(), err => reason.test(err.message) && !err.message.includes('VERY-PRIVATE'));
  }
});
