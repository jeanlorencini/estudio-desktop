// Servidor MCP stdio sob demanda: o processo só sobe na primeira chamada que precisa dele.
// O handshake (initialize e tools/list) vem do cache gravado na última conexão real com a mesma
// definição, pasta e pedido de initialize. Sem cache válido, a conexão é a de sempre e grava o cache.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PREFIX = 'estudio-sob-demanda:';
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function readCache(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    return c && typeof c.request === 'string' && c.initialize && c.tools && Array.isArray(c.tools.tools) ? c : undefined;
  } catch { return undefined; }
}
function writeCache(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  } catch { /* Sem cache, a próxima sessão só conecta como antes. */ }
}

/**
 * `create` devolve o transporte real (o do Pi). `guard` roda antes de subir o processo e pode lançar.
 * A chave leva a definição inteira, que pode ter segredos no env, mas só o hash vai para o disco.
 */
export function sobDemanda({ dir, entry, cwd, create, guard = () => {} }) {
  const file = path.join(dir, `${sha(JSON.stringify([entry.name, entry.config, path.resolve(cwd)]))}.json`);
  const listeners = { message: new Set(), error: new Set(), close: new Set() };
  const emit = (kind, value) => { for (const l of [...listeners[kind]]) l(value); };
  const on = kind => l => { listeners[kind].add(l); return () => listeners[kind].delete(l); };
  let real, waking, closed = false, closeEmitted = false, protocolVersion, initParams, cached, seq = 0;
  const internal = new Map();
  // Sem cache válido: espelha o tráfego e grava as respostas do handshake.
  let record;

  const finish = () => { if (!closeEmitted) { closeEmitted = true; emit('close'); } };
  const reply = (id, payload) => setImmediate(() => { if (!closed) emit('message', { jsonrpc: '2.0', id, ...payload }); });
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = `${PREFIX}${++seq}`;
    internal.set(id, { resolve, reject });
    real.send({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) }).catch(err => { internal.delete(id); reject(err); });
  });

  async function connect() {
    guard();
    real = create();
    real.onMessage(m => {
      const own = typeof m.id === 'string' && internal.get(m.id);
      if (own && m.method === undefined) {
        internal.delete(m.id);
        return m.error ? own.reject(new Error(m.error.message)) : own.resolve(m.result);
      }
      if (record && m.method === undefined && record.ids.has(m.id) && m.result) {
        record[record.ids.get(m.id)] = m.result;
        if (record.initialize && record.tools) {
          // Lista paginada não entra no cache: a sessão seguinte só conecta como antes.
          if (!record.tools.nextCursor) writeCache(file, { request: record.request, initialize: record.initialize, tools: record.tools });
          record = undefined;
        }
      }
      emit('message', m);
    });
    real.onError(err => emit('error', err));
    real.onClose(() => {
      for (const p of internal.values()) p.reject(new Error('MCP server closed'));
      internal.clear();
      closed = true;
      finish();
    });
    if (protocolVersion) real.setProtocolVersion?.(protocolVersion);
    await real.start();
  }

  // Primeira chamada de verdade: sobe o processo e refaz o handshake, que o cliente já fez com o cache.
  function wake() {
    waking ??= (async () => {
      await connect();
      const result = await request('initialize', initParams);
      await real.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      if (!same(result, cached.initialize)) cached = { ...cached, initialize: result, stale: true };
      // A lista confere depois da chamada pendente, para não atrasá-la.
      setImmediate(() => request('tools/list').then(tools => {
        if (!same(tools, cached.tools)) {
          cached = { ...cached, tools, stale: true };
          if (!closed) emit('message', { jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
        }
        if (cached.stale && !tools.nextCursor) writeCache(file, { request: cached.request, initialize: cached.initialize, tools: cached.tools });
      }, () => undefined));
    })();
    return waking;
  }

  return {
    async start() { /* O processo sobe no initialize sem cache ou na primeira chamada. */ },
    setProtocolVersion(version) { protocolVersion = version; real?.setProtocolVersion?.(version); },
    onMessage: on('message'), onError: on('error'), onClose: on('close'),
    async send(message, options) {
      if (closed) throw new Error('MCP transport closed');
      if (record && message.method === 'tools/list' && message.id !== undefined) record.ids.set(message.id, 'tools');
      if (real && !waking) return real.send(message, options);
      if (!waking && message.method === 'initialize' && message.id !== undefined) {
        initParams = message.params;
        const requestKey = JSON.stringify(message.params ?? null);
        const hit = readCache(file);
        if (hit && hit.request === requestKey) {
          cached = hit;
          return reply(message.id, { result: hit.initialize });
        }
        record = { request: requestKey, ids: new Map([[message.id, 'initialize']]) };
        await connect();
        return real.send(message, options);
      }
      if (!waking && cached) {
        if (message.method === 'notifications/initialized') return;
        if (message.method === 'tools/list' && message.id !== undefined && !message.params?.cursor) return reply(message.id, { result: cached.tools });
        if (message.method === 'ping' && message.id !== undefined) return reply(message.id, { result: {} });
      }
      if (!cached) return real ? real.send(message, options) : undefined;
      try {
        await wake();
      } catch (err) {
        const tail = typeof real?.stderr === 'string' ? real.stderr.trim().slice(-1000) : '';
        if (message.id !== undefined && message.method !== undefined) {
          reply(message.id, { error: { code: -32603, message: `MCP server "${entry.name}" failed to start: ${err?.message ?? err}${tail ? `\n${tail}` : ''}` } });
        }
        // O Pi marca o servidor como desconectado e tenta de novo na próxima chamada, com outro transporte.
        setImmediate(() => { closed = true; real?.close().catch(() => undefined); finish(); });
        return;
      }
      return real.send(message, options);
    },
    async close() {
      closed = true;
      await real?.close().catch(() => undefined);
      finish();
    },
  };
}
