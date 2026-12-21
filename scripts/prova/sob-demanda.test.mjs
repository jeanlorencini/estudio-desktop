// node --test scripts/prova/sob-demanda.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sobDemanda } from '../../components/complementos/sob-demanda.js';

const INIT = { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'falso', version: '1' } };
const tick = () => new Promise(r => setImmediate(r));

// Servidor falso: conta os processos e responde initialize, tools/list e tools/call.
function servidor(opts = {}) {
  const s = { spawns: 0, received: [], tools: opts.tools ?? [{ name: 'a' }] };
  s.create = () => {
    s.spawns++;
    const ls = { message: [], close: [] };
    const out = m => setImmediate(() => ls.message.forEach(l => l(m)));
    return {
      stderr: 'detalhe do stderr',
      async start() { if (opts.fail) throw new Error('spawn falhou'); },
      async send(m) {
        s.received.push(m.method ?? 'resposta');
        if (m.method === 'initialize') out({ jsonrpc: '2.0', id: m.id, result: INIT });
        else if (m.method === 'tools/list') out({ jsonrpc: '2.0', id: m.id, result: { tools: s.tools, ...(opts.paged ? { nextCursor: 'p2' } : {}) } });
        else if (m.method === 'tools/call') out({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'ok' }] } });
      },
      async close() { ls.close.forEach(l => l()); },
      onMessage(l) { ls.message.push(l); }, onError() {}, onClose(l) { ls.close.push(l); },
    };
  };
  return s;
}

// Cliente mínimo: o handshake do McpClient do Pi 1.8.0 (initialize, initialized, tools/list).
async function cliente(t, params = { protocolVersion: '2025-11-25', clientInfo: { name: 'pi', version: '1.8.0' } }) {
  const got = new Map(), notes = [];
  let closed = false;
  t.onMessage(m => (m.id !== undefined ? got.set(m.id, m) : notes.push(m.method)));
  t.onClose(() => { closed = true; });
  const call = async (id, method, p) => {
    await t.send({ jsonrpc: '2.0', id, method, ...(p ? { params: p } : {}) });
    for (let i = 0; i < 50 && !got.has(id); i++) await tick();
    return got.get(id);
  };
  await t.start();
  const init = await call(1, 'initialize', params);
  await t.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const list = await call(2, 'tools/list');
  return { init, list, call, notes, closed: () => closed };
}

function pasta(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sob-demanda-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const entrada = { name: 'falso', config: { command: 'falso', env: { TOKEN: 'segredo' } } };

test('sem cache conecta como antes e grava o cache; com cache só sobe na chamada', async t => {
  const dir = pasta(t), s = servidor();
  const a = await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }));
  assert.equal(s.spawns, 1);
  assert.deepEqual(a.list.result.tools, [{ name: 'a' }]);
  const files = fs.readdirSync(dir);
  assert.equal(files.length, 1);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, files[0]), 'utf8'), /segredo/, 'o env não vai para o disco');

  const b = await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }));
  assert.equal(s.spawns, 1, 'o handshake veio do cache');
  assert.deepEqual(b.init.result, INIT);
  assert.deepEqual(b.list.result.tools, [{ name: 'a' }]);
  const before = s.received.length;
  const r = await b.call(3, 'tools/call', { name: 'a', arguments: {} });
  assert.equal(s.spawns, 2);
  assert.equal(r.result.content[0].text, 'ok');
  for (let i = 0; i < 20; i++) await tick();
  assert.deepEqual(s.received.slice(before), ['initialize', 'notifications/initialized', 'tools/call', 'tools/list'],
    'o handshake é refeito antes da chamada, e a lista é conferida depois');
  assert.deepEqual(b.notes, [], 'lista igual: sem aviso ao cliente');
});

test('lista nova depois de subir: avisa o cliente e atualiza o cache', async t => {
  const dir = pasta(t), s = servidor();
  await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }));
  s.tools = [{ name: 'a' }, { name: 'b' }];
  const b = await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }));
  await b.call(3, 'tools/call', { name: 'a' });
  for (let i = 0; i < 20; i++) await tick();
  assert.deepEqual(b.notes, ['notifications/tools/list_changed']);
  const c = await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }));
  assert.deepEqual(c.list.result.tools.map(x => x.name), ['a', 'b']);
});

test('outra pasta, outra definição ou outro initialize não reaproveitam o cache', async t => {
  const dir = pasta(t), s = servidor();
  await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }));
  await cliente(sobDemanda({ dir, entry: entrada, cwd: path.join(dir, 'outra'), create: s.create }));
  await cliente(sobDemanda({ dir, entry: { ...entrada, config: { command: 'outro' } }, cwd: dir, create: s.create }));
  await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }), { protocolVersion: '2026-07-28' });
  assert.equal(s.spawns, 4);
});

test('lista paginada não entra no cache', async t => {
  const dir = pasta(t), s = servidor({ paged: true });
  await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }));
  await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: s.create }));
  assert.equal(s.spawns, 2);
});

test('falha ao subir responde com erro e fecha; a seleção revogada impede o processo', async t => {
  const dir = pasta(t), ok = servidor();
  await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: ok.create }));
  const falha = servidor({ fail: true });
  const b = await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: falha.create }));
  const r = await b.call(3, 'tools/call', { name: 'a' });
  assert.match(r.error.message, /failed to start: spawn falhou\ndetalhe do stderr/);
  await tick();
  assert.equal(b.closed(), true);

  const revogado = servidor();
  const c = await cliente(sobDemanda({ dir, entry: entrada, cwd: dir, create: revogado.create, guard: () => { throw new Error('indisponível'); } }));
  const r2 = await c.call(3, 'tools/call', { name: 'a' });
  assert.match(r2.error.message, /indisponível/);
  assert.equal(revogado.spawns, 0);
});

test('o perfil (terminal) e a ponte (Desktop) usam o mesmo módulo', () => {
  const app = new URL('../../components/complementos/sob-demanda.js', import.meta.url);
  const perfil = new URL('../../perfil/extensions/mcp-sob-demanda/sob-demanda.js', import.meta.url);
  assert.equal(fs.readFileSync(perfil, 'utf8'), fs.readFileSync(app, 'utf8'), 'copie components/complementos/sob-demanda.js para o perfil');
});
