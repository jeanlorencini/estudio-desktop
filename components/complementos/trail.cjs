'use strict';
// Projeção local de update_plan. Só a conversa principal do Desktop (TUI ou chat RPC) recebe o publicador.
const { createHash } = require('node:crypto');
const SESSION = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const NESTED = 'estudio:plan:nested';

function planSteps(value) {
  if (!Array.isArray(value) || !value.length || value.length > 12) return null;
  const out = [];
  for (const item of value) {
    if (!['pending', 'in_progress', 'completed'].includes(item?.status) || typeof item.step !== 'string' ||
        item.step.length > 1000 || [...item.step].length > 500) return null;
    const step = item.step.toWellFormed().replace(/[\s\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
    if (!step) return null;
    out.push({ step, status: item.status });
  }
  return out.filter(s => s.status === 'in_progress').length <= 1 ? out : null;
}

function lastPlan(sm) {
  // A partir da folha, só os ancestrais, sem ler arquivos nem copiar a conversa inteira.
  const seen = new Set();
  for (let e = sm.getLeafEntry(); e && !seen.has(e.id); e = e.parentId && sm.getEntry(e.parentId)) {
    seen.add(e.id);
    const m = e.type === 'message' && e.message;
    const steps = e.type === 'custom' && e.customType === NESTED ? planSteps(e.data) :
      m?.role === 'toolResult' && m.toolName === 'update_plan' && !m.isError && planSteps(m.details?.plan?.steps);
    if (steps) return steps;
  }
  return [];
}

// Sequência privada do preload: resiste a /reload e /new. A sequência da abertura identifica a
// visita ao ramo (inclusive duas visitas à mesma folha). Uma extensão antiga não pode republicar.
function planReporter(token, write = text => process.stdout.write(text)) {
  let seq = 0, current = 0;
  return (sessionId, restored) => {
    if (!SESSION.test(sessionId)) return;
    const branch = current = seq + 1;
    function send(kind, steps) {
      if (current !== branch) return;
      const data = Buffer.from(JSON.stringify(steps)).toString('base64');
      const body = `7582;${process.pid};${++seq};${sessionId};${branch};${kind};${data}`;
      const mac = createHash('sha256').update(`${body}:${token}`).digest('hex');
      write(`\x1b]${body};${mac}\x07`);
    }
    send('restore', restored);
    return { update: steps => send('update', steps), leave() { if (current === branch) { send('leave', []); current = 0; } } };
  };
}

function bindPlan(pi, open, inScope, mode = 'tui') {
  let publisher, sessionId, stopSave, issued = 0, accepted = 0;
  const calls = new Map();
  const cancelSave = () => { stopSave?.(); stopSave = undefined; };
  function restore(_, ctx) {
    calls.clear(); cancelSave(); publisher = undefined;
    if (ctx.mode !== mode || !inScope(ctx)) return;
    sessionId = ctx.sessionManager.getSessionId();
    publisher = open(sessionId, lastPlan(ctx.sessionManager));
  }
  pi.on('session_start', restore);
  pi.on('session_tree', restore);
  pi.on('session_shutdown', (event) => {
    if (event.reason !== 'quit') publisher?.leave(); // em /quit a UI conserva o último registro
    publisher = undefined; calls.clear(); cancelSave();
  });
  pi.on('tool_execution_start', (e) => {
    if (publisher && e.toolName === 'update_plan') calls.set(e.toolCallId, ++issued);
  });
  pi.on('tool_execution_end', (e, ctx) => {
    if (e.toolName !== 'update_plan') return;
    const order = calls.get(e.toolCallId);
    calls.delete(e.toolCallId);
    if (!publisher || !order || order <= accepted || e.isError || sessionId !== ctx.sessionManager.getSessionId()) return;
    const steps = planSteps(e.result?.details?.plan?.steps);
    if (!steps) return;
    accepted = order; cancelSave();
    // Só resultados aninhados faltam no histórico. Salvar no limite do turno, DEPOIS de
    // o Pi gravar os resultados diretos do mesmo lote, respeita a ordem também ao retomar.
    if (e.parentToolCallId) stopSave = pi.on('turn_end', event => {
      cancelSave();
      return { entries: [...event.entries, { type: 'custom', customType: NESTED, data: steps }] };
    });
    publisher.update(steps);
  });
}

module.exports = { planReporter, bindPlan };
