// O plano pertence à PTY da conversa, não à pasta nem à ferramenta que está à vista.
export function acceptPlan(tab, { tab: id, generation, plan }) {
  if (!tab || tab.id !== id || tab.gen !== generation || tab.closing || tab.exited || tab.released || !plan) return false;
  const { seq, branch, kind, sessionId, steps } = plan, old = tab.trail;
  if (!Number.isSafeInteger(seq) || seq <= (old?.seq ?? 0)) return false;
  if (kind === 'restore' ? branch !== seq : !old?.branch || old.branch !== branch || old.sessionId !== sessionId) return false;
  if (kind === 'leave') tab.trail = { seq, branch: 0, steps: [], live: false };
  else tab.trail = { seq, branch, sessionId, steps, live: kind === 'update' && ['working', 'blocked'].includes(tab.piState) };
  return true;
}

export function trailRows(steps, live, waiting = false) {
  const current = steps.findIndex(s => s.status === 'in_progress');
  const next = steps.findIndex((s, i) => i > current && s.status === 'pending');
  const before = current >= 0 ? current : next >= 0 ? next : steps.length;
  const previous = steps.findLastIndex((s, i) => i < before && s.status === 'completed');
  const done = steps.every(s => s.status === 'completed');
  const label = (s, i) => i === current ? (!live ? 'Última etapa conhecida' : waiting ? 'Etapa em espera' : 'Etapa atual') :
    s.status === 'completed' ? 'Concluída' : i === next ? 'Próxima no plano' : 'Pendente';
  const all = steps.map((s, i) => ({ label: label(s, i), text: s.step, kind: i === current && !live ? 'record' : s.status }));
  return { all, visible: all.filter((_, i) => [previous, current, next].includes(i)),
    meta: !live ? 'Último registro' : current >= 0 ? `Etapa ${current + 1} de ${steps.length}` : 'Plano registrado', done };
}

function row({ label, text, kind }) {
  const li = document.createElement('li');
  li.dataset.step = kind;
  const mark = document.createElement('i');
  mark.setAttribute('aria-hidden', 'true');
  const group = document.createElement('div'), caption = document.createElement('small'), title = document.createElement('strong');
  caption.textContent = label; title.textContent = text;
  group.append(caption, title); li.append(mark, group);
  return li;
}

export function createTrailView($) {
  let scope, lastSteps, lastLive, lastWaiting, view, expanded = false;
  const toggle = $('trail-toggle'), list = $('trail-rows');
  function draw() {
    const hasMore = !!view && (view.visible.length < view.all.length || view.all.some(s => s.text.length > 72));
    if (!hasMore) expanded = false;
    toggle.hidden = !hasMore;
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.textContent = expanded ? 'Voltar ao resumo' : `Plano completo (${view?.all.length ?? 0})`;
    list.dataset.summary = String(hasMore && !expanded);
    list.replaceChildren(...(view ? (expanded ? view.all : view.visible).map(row) : []));
  }
  toggle.addEventListener('click', () => { expanded = !expanded; draw(); });
  return function render(tab, sources) {
    const plan = tab?.trail, steps = plan?.steps, hasPlan = !!steps?.length;
    const id = `${tab?.id}:${tab?.gen}:${plan?.branch}`;
    if (scope !== id) {
      expanded = false; $('tool-trail-pane').scrollTop = 0; scope = id; lastSteps = null;
    }
    const help = sources.find(s => s.help), waiting = !!help || tab?.piState === 'blocked';
    if (steps !== lastSteps || plan?.live !== lastLive || waiting !== lastWaiting) {
      lastSteps = steps; lastLive = plan?.live; lastWaiting = waiting;
      view = hasPlan ? trailRows(steps, plan.live, waiting) : null;
      $('trail-meta').textContent = view?.meta ?? '';
      draw();
      $('trail-complete').hidden = !view?.done;
    }
    $('trail-plan').hidden = !hasPlan;
    let heading = '', note = '';
    if (!tab) { heading = 'Nenhuma conversa aberta'; note = 'Abra um projeto para acompanhar as etapas.'; }
    else if (tab.missing || tab.error || tab.crashed) { heading = 'Execução interrompida'; note = tab.error || 'Confira as opções de recuperação no terminal.'; }
    else if (tab.exited || tab.released) heading = 'Sessão encerrada';
    else if (waiting) { heading = 'Aguardando você'; note = help?.help || tab.blockedMsg || 'O Pi abriu uma pergunta na conversa.'; }
    else if (tab.piState === 'error') heading = 'Turno com erro';
    else if (tab.piState === 'done') heading = 'Turno encerrado';
    else if (tab.piState === 'working' && (!hasPlan || !plan.live)) heading = 'Agente trabalhando';
    else if (!hasPlan) heading = tab.starting ? 'Abrindo a conversa…' : 'Etapas da tarefa';
    if (tab && !hasPlan && !tab.starting && !note) note = 'Nenhum plano disponível neste ponto da conversa.';
    $('trail-notice').hidden = !heading;
    $('trail-notice').dataset.waiting = String(waiting);
    $('trail-state').textContent = heading;
    $('trail-note').textContent = note;
    $('trail-note').hidden = !note;
    $('trail-question').hidden = !waiting || !!help;
    $('trail-screen').hidden = !sources.length;
    $('trail-screen').textContent = help ? 'Abrir pedido na área de trabalho' : sources.length === 1 && sources[0].kind === 'browser' ? 'Ver tela do navegador' : 'Ver tela da sessão';
  };
}
