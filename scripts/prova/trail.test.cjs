'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { bindPlan, planReporter } = require('../../components/complementos/trail.cjs');
const a = crypto.randomUUID(), b = crypto.randomUUID();
const steps = name => [{ step: 'Abrir', status: 'completed' }, { step: name, status: 'in_progress' }, { step: 'Conferir', status: 'pending' }];
function fixture() {
  const token = crypto.randomBytes(32).toString('hex'), frames = [], hooks = new Map(), entries = new Map();
  let leaf;
  const store = e => { const id = crypto.randomUUID(); entries.set(id, { id, parentId: leaf, ...e }); return leaf = id; };
  const api = { on(name, fn) { hooks.set(name, fn); return () => hooks.delete(name); } };
  const ctx = { mode: 'tui', cwd: 'projeto', id: a,
    sessionManager: { getSessionId: () => ctx.id, getLeafEntry: () => entries.get(leaf), getEntry: id => entries.get(id) } };
  const open = planReporter(token, wire => {
    const [version, pid, seq, sessionId, branch, kind, data, mac] = wire.slice(2, -1).split(';');
    assert.equal(version, '7582'); assert.equal(+pid, process.pid); assert.ok(wire.endsWith('\x07'));
    assert.equal(mac, crypto.createHash('sha256').update(wire.slice(2, -66) + ':' + token).digest('hex'));
    frames.push({ seq: +seq, sessionId, branch: +branch, kind, steps: JSON.parse(Buffer.from(data, 'base64')) });
  });
  const bind = () => bindPlan(api, open, ctx => ctx.cwd === 'projeto'); bind();
  const fire = (name, event = {}) => hooks.get(name)(event, ctx);
  const start = id => fire('tool_execution_start', { toolName: 'update_plan', toolCallId: id });
  const end = (id, value, extra) => fire('tool_execution_end', { toolCallId: id, toolName: 'update_plan', isError: false,
    result: { details: { plan: { steps: value }, arbitrary: 'secreto' }, content: [{ text: 'não transmitir' }] }, ...extra });
  return { bind, ctx, frames, fire, start, end, store, tree(id) { leaf = id; fire('session_tree'); } };
}

test('a projeção usa só o resultado aceito do ramo ativo, nunca a entrada, uma captura ou um irmão', () => {
  const f = fixture(), root = f.store({ type: 'message', message: { role: 'user' } });
  const planEntry = f.store({ type: 'message', message: { role: 'toolResult', toolName: 'update_plan', isError: false, details: { plan: { steps: steps('Do ramo A') } } } });
  f.store({ type: 'message', message: { role: 'toolResult', toolName: 'update_plan', isError: true, details: { plan: { steps: steps('Falhou') } } } });
  f.fire('session_start'); assert.deepEqual(f.frames[0].steps, steps('Do ramo A')); assert.equal(f.frames[0].kind, 'restore');
  f.start('antiga'); f.tree(root); assert.deepEqual(f.frames.at(-1).steps, []); f.end('antiga', steps('Atrasado')); assert.equal(f.frames.length, 2);
  f.start('lenta'); f.start('rapida'); f.end('rapida', steps('Do ramo B')); f.end('lenta', steps('Chegou depois'));
  assert.deepEqual(f.frames.at(-1).steps, steps('Do ramo B')); assert.equal(f.frames.at(-1).branch, 2); assert.equal(f.frames.length, 3);
  f.start('erro'); f.end('erro', steps('Não passou'), { isError: true });
  f.start('ambigua'); f.end('ambigua', [...steps('1'), ...steps('2')]);
  f.start('excessiva'); f.end('excessiva', steps('x'.repeat(501))); f.end('sem-inicio', steps('x')); assert.equal(f.frames.length, 3);
  f.tree(planEntry); assert.deepEqual(f.frames.at(-1).steps, steps('Do ramo A'));
  f.start('sub'); f.end('sub', steps('Aninhada'), { parentToolCallId: 'pai' });
  f.store({ type: 'message', message: { role: 'toolResult', toolName: 'update_plan', details: { plan: { steps: steps('Irmã direta, emitida antes') } } } });
  f.fire('turn_end', { entries: [] }).entries.forEach(f.store);
  f.fire('session_shutdown', { reason: 'reload' }); assert.equal(f.frames.at(-1).kind, 'leave');
  f.bind(); f.fire('session_start'); assert.deepEqual(f.frames.at(-1).steps, steps('Aninhada')); assert.equal(f.frames.at(-1).kind, 'restore');
  assert.deepEqual(f.frames.map(x => x.seq), f.frames.map((_, i) => i + 1));
});

test('sem ponte na pasta de outra conversa ou nas execuções não interativas', () => {
  for (const [mode, cwd] of [['json', 'projeto'], ['rpc', 'projeto'], ['print', 'projeto'], ['tui', 'outro']]) {
    const f = fixture(); Object.assign(f.ctx, { mode, cwd }); f.fire('session_start'); f.start('1'); f.end('1', steps('A')); assert.deepEqual(f.frames, []);
  }
});

test('o chat (RPC) aberto pelo Desktop publica o plano; nele, uma TUI não publica', () => {
  const token = crypto.randomBytes(32).toString('hex'), frames = [], hooks = new Map();
  const api = { on(name, fn) { hooks.set(name, fn); return () => hooks.delete(name); } };
  const sm = { getSessionId: () => a, getLeafEntry: () => undefined, getEntry: () => undefined };
  bindPlan(api, planReporter(token, w => frames.push(w)), () => true, 'rpc');
  hooks.get('session_start')({}, { mode: 'tui', cwd: 'projeto', sessionManager: sm }); assert.equal(frames.length, 0);
  hooks.get('session_start')({}, { mode: 'rpc', cwd: 'projeto', sessionManager: sm }); assert.equal(frames.length, 1);
  assert.match(frames[0], /^\x1b\]7582;\d+;1;[\da-f-]{36};1;restore;/);
});

test('duas PTYs na mesma pasta, /new, visita a outro ramo, release e geração: nenhum evento troca a ferramenta', async () => {
  const { acceptPlan, trailRows } = await import('../../src/trail.js');
  const project = { tool: 'bgdesk' }, tab = (id, sessionId) => ({ id, sessionId, project, gen: 1, piState: 'working' });
  const first = tab('t1', a), second = tab('t2', b);
  const frame = (tab, seq, branch, kind, value = [], sid = tab.sessionId) => ({ tab: tab.id, generation: tab.gen, plan: { seq, branch, kind, steps: value, sessionId: sid } });
  for (const t of [first, second]) assert.equal(acceptPlan(t, frame(t, 1, 1, 'restore')), true);
  const old = frame(first, 2, 1, 'update', steps('Primeira'));
  assert.equal(acceptPlan(second, old), false); assert.ok(acceptPlan(first, old));
  assert.ok(acceptPlan(second, frame(second, 2, 1, 'update', steps('Segunda'))));
  assert.equal(first.trail.steps[1].step, 'Primeira'); assert.equal(second.trail.steps[1].step, 'Segunda');
  assert.ok(acceptPlan(first, frame(first, 3, 3, 'restore', steps('Do histórico')))); assert.equal(first.trail.live, false);
  assert.equal(acceptPlan(first, old), false); assert.equal(acceptPlan(first, frame(first, 4, 1, 'update', steps('Ramo antigo'))), false);
  assert.ok(acceptPlan(first, frame(first, 5, 3, 'leave'))); assert.ok(acceptPlan(first, frame(first, 6, 6, 'restore', [], b)));
  assert.deepEqual(first.trail.steps, []); assert.equal(acceptPlan(first, frame(first, 7, 6, 'update', steps('Sessão errada'), a)), false);
  const late = frame(second, 3, 1, 'update', steps('Ignorar')); second.released = true; assert.equal(acceptPlan(second, late), false);
  second.released = false; second.gen++; assert.equal(acceptPlan(second, late), false);
  assert.equal(project.tool, 'bgdesk');
  assert.deepEqual(trailRows(steps('Retomar'), false).visible.map(s => s.label), ['Concluída', 'Última etapa conhecida', 'Próxima no plano']);
  assert.deepEqual(trailRows([{ status: 'pending', step: 'Depois' }], true).visible.map(s => s.label), ['Próxima no plano']);
  assert.equal(trailRows(steps('Incompleto'), false).done, false);
  assert.equal(trailRows([{ step: 'Fim', status: 'completed' }], false).done, true);
});
