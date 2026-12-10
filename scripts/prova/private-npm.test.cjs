'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { install, prepare } = require('../../components/complementos/private-npm.cjs');

const REG = 'https://registry.npmjs.org/';
const nodeDir = path.dirname(fs.realpathSync.native(process.execPath));
const npm = process.platform === 'win32' ? path.join(nodeDir, 'node_modules/npm') : path.resolve(nodeDir, '../lib/node_modules/npm');
const supported = { skip: !fs.existsSync(path.join(npm, 'node_modules/tar')) && 'requer npm distribuído junto ao Node' };
const identity = name => ({ name, version: '1.0.0' });
const src = name => `${REG}${name}/-/${path.posix.basename(name)}-1.0.0.tgz`;
const sri = data => 'sha512-' + createHash('sha512').update(data).digest('base64');
const write = (file, doc) => fs.writeFileSync(file, JSON.stringify(doc));
function stage(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'npm-offline-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const item = path.join(dir, 'item'), work = path.join(dir, 'work');
  fs.mkdirSync(work); fs.mkdirSync(item); write(path.join(item, 'package.json'), { private: true, dependencies: { '@prova/cli': '1.0.0' } });
  return { dir, item, work };
}
function registry(t) {
  const docs = new Map(), urls = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error'); assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(Object.keys(options.headers), ['Accept']); urls.push(input);
    const body = docs.get(input); if (!body) assert.fail('origem ou pacote não autorizado');
    return new Response(body);
  });
  return { urls, docs, meta(name, extra = {}, bytes = Buffer.alloc(0)) {
    const m = { ...identity(name), dist: { tarball: src(name), integrity: sri(bytes) }, ...extra };
    docs.set(REG + name.replace('/', '%2f'), JSON.stringify({ name, 'dist-tags': { latest: m.version }, versions: { [m.version]: m } }));
    docs.set(src(name), bytes);
  } };
}

test('pré-resolve a árvore real do npm sem rede: uma aresta transitiva não-registro nunca chega ao npm, nem como opcional/peer', supported, async t => {
  const { item, work } = stage(t), reg = registry(t);
  reg.meta('@prova/cli', { dependencies: { dep: '^1.0.0' } });
  const bad = [
    [{ dependencies: { sub: 'git+https://github.com/example/fixture.git' } }, 23],
    [{ optionalDependencies: { sub: 'file:../outra-pasta' } }, 23],
    [{ peerDependencies: { sub: 'https://user:PRIVATE@invalid.example/archive.tgz' } }, 23],
    [{ dist: { tarball: 'https://user:PRIVATE@invalid.example/dep.tgz', integrity: sri('x') } }, 23],
    [{ dist: { tarball: src('dep'), integrity: 'sha1-inadequado' } }, 25],
    [{ bundleDependencies: ['sub'] }, 23], [{ _hasShrinkwrap: true }, 23], [{ hasInstallScript: true }, 24],
  ];
  for (const [declaration, status] of bad) {
    reg.urls.length = 0; reg.meta('dep', declaration);
    await assert.rejects(prepare(item, work), e => e.status === status && !e.message.includes('PRIVATE'));
    assert.deepEqual(reg.urls, [`${REG}@prova%2fcli`, `${REG}dep`]);
    assert.deepEqual(fs.readdirSync(item), ['package.json']);
  }
});

test('resposta npm grande, redirecionada ou interrompida falha sem ecoar dados nem publicar o lock', supported, async t => {
  const { item, work } = stage(t), get = t.mock.method(globalThis, 'fetch', async () => {});
  for (const [response, status] of [
    [() => new Response('x', { headers: { 'content-length': '99999999' } }), 22],
    [() => new Response(null, { status: 302, headers: { Location: 'https://user:PRIVATE@example.invalid/' } }), 21],
    [() => { throw Error('PRIVATE-TLS-FAILURE'); }, 21],
  ]) {
    get.mock.mockImplementation(response);
    await assert.rejects(prepare(item, work), e => e.status === status && !e.message.includes('PRIVATE'));
    assert.deepEqual(fs.readdirSync(item), ['package.json']);
  }
});

test('confere o tarball real antes do npm ci: SRI, scripts não anunciados, identidade, dependências e shrinkwrap', supported, async t => {
  const { item, work, dir } = stage(t), reg = registry(t);
  const tar = require(path.join(npm, 'node_modules/tar')), folder = path.join(dir, 'package'), archive = path.join(dir, 'test.tgz');
  fs.mkdirSync(folder);
  for (const [fields, file, status] of [
    [{}, '', 0], [{}, '', 25], [{ scripts: { postinstall: 'test-hook-not-to-be-run' } }, '', 24],
    [{ version: '1.1.0' }, '', 25], [{ engines: { node: '>=9000' } }, '', 25], [{ dependencies: { forgotten: '^1' } }, '', 25],
    [{ optionalDependencies: { sub: 'file:../forgotten' } }, '', 23], [{}, 'npm-shrinkwrap.json', 23], [{}, 'binding.gyp', 24],
  ]) {
    const name = '@prova/cli';
    write(path.join(folder, 'package.json'), { ...identity(name), ...fields });
    if (file) write(path.join(folder, file), {});
    await tar.c({ file: archive, cwd: dir, gzip: true }, ['package']);
    const bytes = fs.readFileSync(archive);
    reg.meta(name, {}, bytes);
    if (status === 25 && !Object.keys(fields).length) reg.docs.set(src(name), Buffer.from('conteúdo divergente'));
    if (!status) {
      const url = `${REG}@prova%2fcli`, doc = JSON.parse(reg.docs.get(url));
      doc.versions['0.0.1'] = { name, version: '0.0.1', dependencies: { sub: 'file:skip-me' } };
      reg.docs.set(url, JSON.stringify(doc)); // uma versão antiga incompatível não impede a boa
      await prepare(item, work);
      const lock = path.join(item, 'package-lock.json');
      assert.deepEqual(JSON.parse(fs.readFileSync(lock)).packages[`node_modules/${name}`].integrity, sri(bytes));
      fs.unlinkSync(lock);
    } else await assert.rejects(prepare(item, work), e => e.status === status);
    if (file) fs.unlinkSync(path.join(folder, file));
    assert.deepEqual(fs.readdirSync(item), ['package.json']);
  }
});

test('cancelamento termina o subprocesso real e recolhe cache/config temporários sem vazar o motivo', supported, async t => {
  const { item } = stage(t), controller = new AbortController();
  const job = install(item, controller.signal);
  assert.ok(fs.readdirSync(item).some(f => f.startsWith('.npm-work-')));
  controller.abort('PRIVATE-ABORT-REASON');
  await assert.rejects(job, e => /cancelada/.test(e.message) && !e.message.includes('PRIVATE'));
  assert.deepEqual(fs.readdirSync(item), ['package.json']);
});
