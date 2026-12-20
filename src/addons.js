import { invoke } from "@tauri-apps/api/core";

const $ = (id) => document.getElementById(`addons-${id}`);
const leaf = (path) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
const problem = (err) => err?.message || String(err || "Não foi possível concluir a operação.");
const fold = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
const quantity = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const kinds = {
  skill: { title: "Skill", label: "Pasta da skill", example: "C:\\Skills\\revisao", hint: "Escolha a pasta que contém o SKILL.md ou informe o caminho completo.", trust: "As instruções da skill podem orientar o agente. Confira a origem antes de ativá-la." },
  http: { title: "MCP · HTTP", label: "URL do servidor MCP", example: "https://servidor.exemplo/mcp", hint: "Use um endereço HTTP ou HTTPS sem credenciais, consulta (?) ou fragmento (#).", trust: "O servidor pode receber dados do projeto." },
  stdio: { title: "MCP · executável", label: "Executável", example: "node", hint: "Informe só o programa ou seu caminho completo. Coloque os argumentos separados abaixo.", trust: "O Pi inicia esse programa com as permissões da sua conta. Confira o executável e seus argumentos." },
};

// Marcação fixa. Nem mesmo nomes, instruções ou requisitos vindos do GitHub viram HTML ou links.
const content = `
  <header class="addons-head">
    <div><p class="addons-eyebrow">Configurações do projeto</p><h2 id="addons-title">Complementos</h2></div>
    <div class="addons-actions"><button id="addons-new" class="primary" type="button"><span aria-hidden="true">+</span> Adicionar</button>
      <button id="addons-close" class="addons-icon-btn" type="button" aria-label="Fechar complementos" title="Fechar (Esc)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8"/></svg></button></div>
  </header>
  <div id="addons-target" class="addons-project"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5h5l2 2h8v8.75h-15z"/></svg>
    <span>Projeto:</span> <strong id="addons-project"></strong><span id="addons-path"></span></div>
  <details id="addons-scope"><summary><span>Pastas deste projeto</span><span id="addons-scope-summary"></span></summary>
    <div class="addons-scope-body">
      <p class="addons-note" id="addons-scope-hint">Onde o agente pode abrir subagentes, com os complementos deste projeto. Não é uma trava: pelo terminal o agente ainda alcança outras pastas.</p>
      <ul id="addons-scope-list" aria-label="Pastas deste projeto"></ul>
      <div class="addons-actions"><button id="addons-scope-add" class="secondary" type="button">Incluir pasta…</button>
        <label class="addons-scope-all"><input id="addons-scope-all" type="checkbox" aria-describedby="addons-scope-all-hint"> Computador todo</label>
        <span id="addons-scope-all-hint" class="addons-note">subagentes em qualquer pasta</span></div>
    </div></details>
  <section id="addons-library" aria-label="Catálogo de complementos">
    <div class="addons-tools">
      <div class="addons-search-box"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4.2 4.2"/></svg>
        <input id="addons-search" type="search" aria-label="Buscar no catálogo" placeholder="Buscar por nome, tipo ou origem" autocomplete="off" spellcheck="false" autofocus></div>
      <div class="addons-toolbar">
        <div class="addons-filters" role="group" aria-label="Tipo de complemento">
          <button type="button" data-kind="all" aria-pressed="true">Todos</button><button type="button" data-kind="skill" aria-pressed="false">Skills</button><button type="button" data-kind="mcp" aria-pressed="false">MCPs</button>
        </div>
        <button id="addons-active-only" type="button" aria-pressed="false">Só ligados</button>
        <span id="addons-count" role="status" aria-atomic="true"></span>
      </div>
    </div>
    <div id="addons-scroll">
      <ul id="addons-list" aria-label="Complementos disponíveis"></ul>
      <div id="addons-empty" hidden><strong id="addons-empty-title"></strong><p id="addons-empty-hint"></p>
        <button id="addons-clear" class="secondary" type="button" hidden>Limpar busca e filtros</button>
        <button id="addons-retry" class="secondary" type="button" hidden>Tentar de novo</button></div>
    </div>
    <footer class="addons-foot">
      <details id="addons-provenance" hidden><summary><span>Fontes do catálogo</span><span id="addons-warning-count"></span></summary>
        <div class="addons-provenance-body"><ul id="addons-warnings" aria-label="Avisos do catálogo"></ul><ul id="addons-sources" aria-label="Fontes consultadas"></ul></div></details>
      <p id="addons-session-state">Verificando a seleção e as conversas…</p>
      <section id="addons-session" aria-label="Conversas do projeto" hidden>
        <p id="addons-reason"></p><div class="addons-actions">
          <button id="addons-reload" type="button" class="secondary" aria-describedby="addons-reason" hidden>Recarregar esta conversa</button>
          <button id="addons-fresh" type="button" class="secondary" hidden>Abrir nova conversa</button>
          <button id="addons-inspect" type="button" class="secondary" aria-describedby="addons-inspect-hint addons-reason" hidden>Copiar /mcp e voltar ao Pi</button></div>
        <p id="addons-inspect-hint" hidden></p></section>
    </footer>
  </section>
  <section id="addons-add" aria-label="Adicionar complementos" hidden>
    <fieldset id="addons-add-fields"><legend class="addons-sr">Adicionar ao catálogo</legend>
      <button id="addons-back" class="addons-back" type="button"><span aria-hidden="true">←</span> Voltar ao catálogo</button>
      <form id="addons-github" autocomplete="off">
        <h3><label for="addons-url">Repositório do GitHub</label></h3><p class="addons-note" id="addons-url-hint">Veja o conteúdo de um repositório público antes de instalar.</p>
        <div class="addons-field-row"><input id="addons-url" type="url" required spellcheck="false" placeholder="https://github.com/autor/repositorio" aria-describedby="addons-url-hint"><button id="addons-preview" class="primary" type="submit">Ver prévia</button></div>
      </form>
      <section id="addons-preview-result" aria-labelledby="addons-repo" hidden>
        <h3 id="addons-repo"></h3><p class="addons-note">Revisão: <code id="addons-revision"></code></p>
        <fieldset id="addons-choice-fields"><legend>Escolha o que instalar</legend><ul id="addons-choices"></ul></fieldset>
        <p id="addons-no-choices" hidden>Nenhum complemento disponível para instalar nesta revisão.</p>
        <div id="addons-install-bar"><p class="addons-note">Os itens entram desligados na biblioteca privada do Estúdio. Não são instalados plugins no editor nem dependências no projeto. Confira a origem e os requisitos.</p>
          <div class="addons-actions"><button id="addons-install" class="primary" type="button" disabled>Instalar seleção</button><span id="addons-chosen" role="status"></span></div></div>
      </section>
      <div class="addons-local"><div><h3>Pasta local</h3><p class="addons-note">Inclua no catálogo os complementos de uma pasta deste computador.</p></div><button id="addons-root" class="secondary" type="button">Incluir pasta…</button></div>
      <details id="addons-manual"><summary>Cadastrar skill ou MCP manualmente</summary>
        <form id="addons-form" autocomplete="off"><p class="addons-note">O cadastro guarda o item na biblioteca, sem ativá-lo.</p>
          <div class="addons-pair"><div><label for="addons-kind">Tipo</label><select id="addons-kind"><option value="skill">Skill (pasta)</option><option value="http">MCP por HTTP</option><option value="stdio">MCP por executável</option></select></div>
            <div><label for="addons-name" id="addons-name-label">Nome (opcional)</label><input id="addons-name" type="text"></div></div>
          <div><label id="addons-source-label" for="addons-source"></label><div class="addons-field-row"><input id="addons-source" type="text" required spellcheck="false" aria-describedby="addons-hint"><button id="addons-pick" class="secondary" type="button">Escolher pasta…</button></div><p id="addons-hint" class="addons-note"></p></div>
          <div id="addons-args-wrap" hidden><label for="addons-args">Argumentos (um por linha)</label><textarea id="addons-args" rows="3" spellcheck="false" placeholder="Uma linha por argumento, mesmo com espaços."></textarea></div>
          <div class="addons-trust" id="addons-disclosure"><p id="addons-trust"></p><p id="addons-secrets" hidden>Cadastro e seleção ficam no Estúdio, não nos arquivos do projeto. Não inclua senhas, chaves ou tokens.</p></div>
          <button class="secondary" type="submit" aria-describedby="addons-disclosure">Cadastrar na biblioteca</button>
        </form></details>
    </fieldset>
  </section>
  <p id="addons-status" class="addons-feedback" role="status"></p><p id="addons-error" class="addons-feedback" role="alert"></p>
  <template id="addons-item-template"><li class="addons-item"><details class="addons-details"><summary>
    <span class="addons-ident"><span class="addons-title-line"><strong></strong><span class="addons-kind"></span></span>
    <span class="addons-meta"><span class="addons-origin"></span><span class="addons-issue" hidden>Revisar</span><span class="addons-pending"></span></span></span>
    </summary><dl></dl></details><button type="button" class="addons-switch" role="switch" aria-checked="false"><span class="addons-switch-label" aria-hidden="true"></span><span class="addons-track" aria-hidden="true"></span></button></li></template>`;

function text(el, value) { if (el.textContent !== value) el.textContent = value; }
function attr(el, name, value) { if (el.getAttribute(name) !== String(value)) el.setAttribute(name, String(value)); }
function hide(el, value) { if (el.hidden !== value) el.hidden = value; }
function disable(el, value) { if (el.disabled !== value) el.disabled = value; }
function node(tag, value) { const el = document.createElement(tag); el.textContent = value; return el; }
const strings = (xs) => Array.isArray(xs) && xs.every((x) => typeof x === "string");
function validEntries(xs) {
  return Array.isArray(xs) && xs.every((x) => x && typeof x.id === "string" && x.id && typeof x.name === "string" && Object.hasOwn(kinds, x.kind) && typeof x.detail === "string") && new Set(xs.map((x) => x.id)).size === xs.length;
}
function catalog(data) {
  if (!validEntries(data?.items) || !Number.isSafeInteger(data.revision) || data.revision < 0 || !strings(data.sources) || !strings(data.warnings) || !data.items.every((i) => typeof i.origin === "string" && typeof i.source === "string" && typeof i.enabled === "boolean" && typeof i.problem === "boolean")) {
    throw new Error("Resposta inesperada do catálogo. Feche e reabra Complementos para conferir.");
  }
  return data;
}
function sourceError(kind, value) {
  if (kind === "skill") return /^[a-z]:[\\/]/i.test(value) ? "" : "Informe o caminho absoluto da pasta local da skill.";
  if (kind === "http") {
    try {
      const url = new URL(value);
      if (url.username || url.password || /[?#]/.test(value)) return "Use a URL sem credenciais, consulta (?) ou fragmento (#).";
      if (/^https?:\/\/[^/\s\\]/i.test(value) && !/[\s\\]/.test(value)) return "";
    } catch { /* mesma orientação para uma URL incompleta */ }
    return "Informe uma URL completa que comece com http:// ou https://.";
  }
  const absolute = /^(?:[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+|\/)/i.test(value);
  const file = absolute && !/[:\x00-\x1f"<>|;&`^%!]/.test(value.replace(/^[a-z]:/i, "")) && !/\.(?:exe|com|cmd|bat)\s/i.test(value);
  if (/^[\p{L}\p{N}_][\p{L}\p{N}_.+-]*$/u.test(value) || (file && (!/\s/.test(value) || /\.(?:exe|com|cmd|bat)$/i.test(value)))) return "";
  return "Informe apenas o executável. Coloque os argumentos no campo abaixo, um por linha.";
}

const liveChats = (project, tabs) => tabs.filter(t => t.project === project && (t.running || t.starting || t.ready) && !t.closing && !t.exited && !t.released);
export function recordAddonCatalog(project, tabs, { revision, items }) {
  const last = project.addonCatalog;
  if (last && revision < last.revision) throw new Error("O catálogo retornou uma revisão anterior. Confira novamente a seleção.");
  const selected = new Map(items.map(i => [i.id, i.enabled]));
  // Sem a classificação da origem, um load sem confiança também não confirma este item ligado.
  project.addonCatalog = { revision, selected, needsTrust: items.filter(i => i.projectLocal !== false && i.enabled).map(i => i.id) };
  if (!last || last.revision === revision) return;
  const changes = items.filter(i => last.selected.has(i.id) && last.selected.get(i.id) !== i.enabled)
    .map(i => ({ revision, id: i.id, before: last.selected.get(i.id) }));
  for (const t of liveChats(project, tabs)) {
    if ((t.addonAck?.revision ?? -1) < revision) t.addonChanges.push(...changes);
  }
}
export function recordAddonAck(tab, { revision, trusted }) {
  if (typeof trusted !== "boolean" || !(revision === null ? !trusted : Number.isSafeInteger(revision) && revision >= 0)) return;
  tab.addonAck = revision === null ? null : { revision, trusted };
  if (revision !== null) tab.addonChanges = tab.addonChanges.filter(c => c.revision > revision);
}
export function addonFeedback(project, tabs, active, { available = true, busy = false } = {}) {
  const catalog = project.addonCatalog, counts = Object.create(null);
  let state = "closed", pendingCount = 0;
  for (const tab of liveChats(project, tabs)) {
    const ack = tab.addonAck;
    const status = !ack || !catalog ? "unknown" : !ack.trusted ? "untrusted" : ack.revision !== catalog.revision ? "different" : "confirmed";
    if (tab === active) state = status;
    if (status !== "confirmed") pendingCount++;
    // Um ACK intermediário descarta só as mudanças até ele; ligar e desfazer volta à base original.
    const baseline = new Map(), affected = new Set(ack && !ack.trusted ? catalog?.needsTrust : []);
    if (!ack && catalog) for (const [id, enabled] of catalog.selected) if (enabled) affected.add(id);
    for (const { id, before } of tab.addonChanges) if (!baseline.has(id)) baseline.set(id, before);
    for (const [id, before] of baseline) if (catalog?.selected.has(id) && catalog.selected.get(id) !== before) affected.add(id);
    for (const id of affected) counts[id] = (counts[id] ?? 0) + 1;
    if (tab === active && status === "different" && baseline.size && !affected.size && [...baseline.keys()].every(id => catalog.selected.has(id))) state = "restored";
  }
  const pending = state !== "closed" && state !== "confirmed";
  let inputReason = "";
  if (!available || state === "closed" || !active.running || !active.ready) inputReason = "Aguarde o Pi abrir a conversa.";
  else if (!["idle", "done", "error"].includes(active.piState)) inputReason = "O Pi está ocupado ou aguarda uma resposta. Esta conversa não será interrompida.";
  else if (active.draft || active.pending || active.sending) inputReason = "Há entrada no terminal; seu texto será preservado.";
  // Um MCP stdio vivo também aparece na árvore de processos. Não o interrompa: copiar é seguro e não digita nem envia.
  const manualReload = !inputReason && pending && (busy || active.terminalUsed || !active.sessionId || !active.addonAck);
  const reason = inputReason || (manualReload ? "O Estúdio não vai reiniciar o terminal. Cole /reload no Pi só quando o prompt estiver vazio ou abra outra conversa." : "");
  return { state, pending, pendingCount, counts, manualReload, canReload: pending && !inputReason, canInspect: !inputReason, reason };
}

export function createAddons({ getProject, onCatalog, sessionInfo, reload, fresh, inspectMcp }) {
  const opener = $("btn"), dialog = $("dialog");
  dialog.innerHTML = content;
  const library = $("library"), add = $("add"), search = $("search"), list = $("list"), scroll = $("scroll");
  const filters = [...library.querySelectorAll("[data-kind]")], activeOnly = $("active-only");
  const form = $("form"), kind = $("kind"), name = $("name"), source = $("source"), args = $("args"), url = $("url");
  const writes = new Map();
  let view = null, generation = 0;

  function notice(message = "", error = false) {
    text($("status"), error ? "" : message); text($("error"), error ? message : "");
  }
  function dismiss() { view = null; if (dialog.open) dialog.close(); }
  function sameProject(s) { const p = getProject(); return p?.id === s.id && p?.folder === s.folder; }
  function current(s) {
    if (!s || s !== view || !dialog.open) return false;
    if (sameProject(s)) return true;
    dismiss(); return false;
  }
  // Os comandos devolvem catálogos inteiros. Ordená-los impede que um resultado antigo desfaça outro na tela.
  function inOrder(s, action) {
    const result = (writes.get(s.folder) || Promise.resolve()).then(() => current(s) ? action() : undefined);
    const finished = result.catch(() => {});
    writes.set(s.folder, finished);
    finished.then(() => { if (writes.get(s.folder) === finished) writes.delete(s.folder); });
    return result;
  }
  function remember(s, reply) {
    const data = catalog(reply);
    onCatalog(s.project, data); // a gravação continua pertencendo à pasta original se o diálogo fechar durante o IPC
    return data;
  }
  const anyPending = (info) => !!(info?.pending || info?.pendingCount);
  function controls(s) {
    const info = s.info, pending = anyPending(info), inspect = !s.failed && !s.loading && s.hasMcp;
    const locked = s.saving.size > 0 || s.terminal;
    disable($("new"), s.loading || locked);
    hide($("session"), !pending && !inspect && !info?.note);
    hide($("reload"), !info?.pending); disable($("reload"), locked || s.loading || s.failed || !info?.canReload);
    text($("reload"), info?.manualReload ? "Copiar /reload e voltar ao Pi" : "Recarregar esta conversa");
    hide($("fresh"), !pending); disable($("fresh"), locked);
    hide($("inspect"), !inspect); hide($("inspect-hint"), !inspect);
    disable($("inspect"), locked || !info?.canInspect);
    text($("inspect-hint"), "Conexão MCP não verificada. Cole /mcp no prompt vazio para conferir o servidor; isso não testa o plugin do editor.");
    const message = { closed: "Não há Pi em execução nesta conversa.", unknown: "O Pi ainda não confirmou a seleção nesta conversa.",
      untrusted: "O Pi não confia nesta pasta: os complementos locais ficam bloqueados.", different: "A confirmação do Pi é de outra revisão da seleção.",
      restored: "As escolhas alteradas voltaram ao estado anterior. O Pi ainda não confirmou a revisão atual.",
      confirmed: "O Pi confirmou a leitura da seleção nesta conversa." }[info?.state];
    const others = (info?.pendingCount ?? 0) - (info?.pending ? 1 : 0);
    text($("session-state"), s.failed ? "Não foi possível conferir a seleção atual." : s.loading || !message ? "Verificando a seleção e as conversas…" :
      message + (others > 0 ? ` Sem confirmação completa em ${quantity(others, "outra conversa", "outras conversas")}.` : ""));
    text($("reason"), info ? info.reason || info.note || "" : "Verificando a conversa…");
  }
  function pendingLabel(s, row) {
    const n = s.info?.counts?.[row.item.id];
    text(row.pending, n > 0 ? `Pendente em ${quantity(n, "conversa", "conversas")}` : "");
  }
  function readInfo(s) {
    try { return sessionInfo(s.project); }
    catch {
      const reason = "Não foi possível verificar as conversas.";
      return { state: "unknown", pending: true, canReload: false, canInspect: false, note: reason, reason };
    }
  }
  function applyInfo(s, info) {
    const key = JSON.stringify([info?.state, info?.pending, info?.pendingCount, info?.counts, info?.canReload, info?.manualReload, info?.canInspect, info?.note, info?.reason]);
    if (key === s.infoKey) return;
    s.info = info; s.infoKey = key;
    for (const row of s.rows.values()) pendingLabel(s, row);
    controls(s);
  }
  function refresh() {
    const s = view;
    if (current(s) && add.hidden) applyInfo(s, readInfo(s));
  }

  function filterRows(s) {
    const terms = fold(search.value.trim()).split(/\s+/).filter(Boolean);
    let count = 0;
    for (const row of s.rows.values()) {
      const item = row.item;
      const match = (s.kind === "all" || s.kind === (item.kind === "skill" ? "skill" : "mcp")) && (!s.activeOnly || item.enabled) && terms.every((word) => row.key.includes(word));
      hide(row.el, !match); if (match) count++;
    }
    const total = s.rows.size, noResults = !s.loading && !s.failed && !count && !!total;
    text($("count"), s.loading || s.failed ? "" : count === total ? quantity(count, "resultado", "resultados") : `${count} de ${quantity(total, "resultado", "resultados")}`);
    attr(list, "aria-busy", s.loading); hide(list, s.loading || s.failed);
    hide($("empty"), !!count && !s.loading && !s.failed);
    text($("empty-title"), s.loading ? "Lendo o catálogo…" : s.failed ? "Catálogo indisponível" : noResults ? "Nenhum resultado" : "Nenhum complemento no catálogo");
    text($("empty-hint"), s.loading ? "" : s.failed ? "Tente carregar as fontes novamente." : noResults ? "Experimente outro termo ou remova os filtros." : "Use Adicionar para incluir um repositório, uma pasta ou um cadastro manual.");
    hide($("clear"), !noResults); hide($("retry"), !s.failed);
  }
  function filtersChanged(s) {
    for (const button of filters) attr(button, "aria-pressed", s.kind === button.dataset.kind);
    attr(activeOnly, "aria-pressed", s.activeOnly); scroll.scrollTop = 0; filterRows(s);
  }
  function switchState(s, row) {
    const { item, toggle } = row, saving = s.saving.has(item.id);
    attr(toggle, "aria-checked", item.enabled); attr(toggle, "aria-busy", saving);
    attr(toggle, "aria-disabled", saving || (item.problem && !item.enabled) || s.terminal);
    text(row.label, saving ? "Salvando…" : item.enabled ? "Ligado" : "Desligado");
  }
  function makeRow(s, id) {
    const el = $("item-template").content.firstElementChild.cloneNode(true);
    const row = { el, toggle: el.querySelector("button"), label: el.querySelector(".addons-switch-label"), pending: el.querySelector(".addons-pending") };
    const meta = el.querySelector(".addons-meta"); meta.id = `addons-meta-${++s.serial}`;
    row.toggle.dataset.id = id; attr(row.toggle, "aria-describedby", meta.id);
    row.toggle.addEventListener("click", () => choose(s, row));
    return row;
  }
  function updateRow(s, row, item) {
    const prev = row.item, el = row.el;
    row.item = item;
    if (!prev || ["name", "kind", "origin", "source", "detail", "problem", "server", "impact"].some((key) => prev[key] !== item[key])) {
      const title = kinds[item.kind].title, origin = item.origin || "Origem não informada";
      // Se a pasta se chama Jogo Unreal, isso não torna todos os itens locais resultados para “Unreal”.
      const prefix = s.folder.replace(/[\\/]+$/, "").replaceAll("\\", "/") + "/", source = item.source.replaceAll("\\", "/");
      const where = source.toLowerCase().startsWith(prefix.toLowerCase()) ? source.slice(prefix.length) : source;
      row.key = fold([item.name, title, item.kind, origin, where, item.detail, item.server].join(" "));
      text(el.querySelector("strong"), item.name); text(el.querySelector(".addons-kind"), title);
      const from = el.querySelector(".addons-origin"); text(from, origin); from.title = origin;
      hide(el.querySelector(".addons-issue"), !item.problem);
      attr(el.querySelector("summary"), "aria-label", `Detalhes de ${item.name}, ${title}, ${origin}`);
      attr(row.toggle, "aria-label", `Usar ${item.name} neste projeto`);
      const impact = item.impact || (item.kind === "skill" ? "Quando ativa, a skill pode orientar o agente nas conversas novas ou recarregadas." : "Ligar ou desligar só muda a seleção privada desta pasta. A conexão do servidor é verificada no Pi.");
      const pairs = [[item.problem ? "Revisar" : "Descrição", item.detail], ["Fonte", item.source], ["Servidor no Pi", item.server], ["Confiança", item.projectLocal ? "O Pi precisa confiar nesta pasta para usar este complemento." : ""], ["Efeito da seleção", impact]];
      el.querySelector("dl").replaceChildren(...pairs.filter(([, value]) => value).flatMap(([key, value]) => [node("dt", key), node("dd", value)]));
    }
    switchState(s, row); pendingLabel(s, row);
  }
  function applyCatalog(s, data) {
    applyInfo(s, readInfo(s)); // rótulos e confirmações pertencem à mesma revisão do catálogo
    const top = scroll.scrollTop, outerTop = library.scrollTop, focus = document.activeElement;
    const focusRow = focus?.closest(".addons-item"), index = focusRow ? [...list.children].indexOf(focusRow) : -1;
    const ids = new Set(data.items.map((i) => i.id));
    for (const [id, row] of s.rows) if (!ids.has(id)) { row.el.remove(); s.rows.delete(id); }
    let next = list.firstElementChild;
    for (const item of data.items) {
      let row = s.rows.get(item.id);
      if (!row) { row = makeRow(s, item.id); s.rows.set(item.id, row); }
      updateRow(s, row, item);
      if (next !== row.el) list.insertBefore(row.el, next);
      next = row.el.nextElementSibling;
    }
    const key = JSON.stringify([data.sources, data.warnings]);
    if (s.sourcesKey !== key) {
      s.sourcesKey = key;
      $("sources").replaceChildren(...data.sources.map((v) => node("li", v)));
      $("warnings").replaceChildren(...data.warnings.map((v) => node("li", v)));
      text($("warning-count"), data.warnings.length ? quantity(data.warnings.length, "aviso", "avisos") : "");
      hide($("provenance"), !data.sources.length && !data.warnings.length);
    }
    s.hasMcp = data.items.some((i) => i.kind !== "skill" && i.enabled && !i.problem);
    s.failed = false; filterRows(s); controls(s);
    if (index !== -1) {
      let target = focus;
      if (!focus.isConnected || focus.closest("[hidden]")) {
        const rows = [...list.children];
        const neighbor = rows.slice(index).find((r) => !r.hidden) || rows.slice(0, index).reverse().find((r) => !r.hidden);
        target = neighbor?.querySelector("[role=switch]") || search;
      }
      if (document.activeElement !== target) target.focus({ preventScroll: true });
    }
    scroll.scrollTop = top; library.scrollTop = outerTop;
  }
  async function load(s, saved = "") {
    if (!current(s) || s.loading) return;
    s.loading = true; s.failed = false; notice(saved); filterRows(s); controls(s);
    try {
      await writes.get(s.folder);
      if (!current(s)) return;
      const data = await invoke("addons_catalog", { folder: s.folder });
      if (current(s)) { s.loading = false; applyCatalog(s, remember(s, data)); }
    } catch (err) {
      if (!current(s)) return;
      s.loading = false; s.failed = true; filterRows(s); controls(s);
      notice(`${saved ? saved + " " : ""}Não foi possível ler o catálogo: ${problem(err)}`, true);
    }
  }
  async function choose(s, row) {
    if (!current(s) || !add.hidden || s.terminal || s.loading || s.failed || row.toggle.getAttribute("aria-disabled") === "true") return;
    const { id, name, enabled: before } = row.item, enabled = !before;
    s.saving.add(id); switchState(s, row); controls(s); notice();
    try {
      await inOrder(s, async () => {
        const data = remember(s, await invoke("addons_choose", { folder: s.folder, id, enabled }));
        const chosen = data.items.find((item) => item.id === id);
        if (chosen?.enabled !== enabled) {
          if (current(s)) applyCatalog(s, data);
          throw new Error("A escolha não foi confirmada. Confira o estado do item no catálogo.");
        }
        if (!current(s)) return;
        applyCatalog(s, data);
        notice(`“${name}”: ${enabled ? "ligado" : "desligado"} na seleção deste projeto.${!enabled && chosen.impact ? ` ${chosen.impact}` : ""}`);
      });
    } catch (err) { if (current(s)) notice(`Não foi possível alterar “${name}”: ${problem(err)}`, true); }
    finally {
      s.saving.delete(id);
      if (current(s)) { switchState(s, row); controls(s); refresh(); }
    }
  }

  function resetPreview(s) {
    s.preview = null; $("preview-result").hidden = true; $("choices").replaceChildren(); $("install").disabled = true;
    $("preview").className = "primary";
  }
  function formKind() {
    const value = kind.value, config = kinds[value];
    text($("source-label"), config.label); text($("hint"), config.hint); text($("trust"), config.trust);
    source.type = value === "http" ? "url" : "text"; source.placeholder = config.example;
    source.value = args.value = ""; source.setCustomValidity(""); name.setCustomValidity("");
    name.required = value !== "skill"; text($("name-label"), name.required ? "Nome na biblioteca" : "Nome (opcional)");
    name.placeholder = value === "skill" ? "Usar o nome do SKILL.md" : "Nome do servidor";
    hide($("pick"), value !== "skill"); hide($("secrets"), value === "skill"); hide($("args-wrap"), value !== "stdio");
  }
  // Pastas deste projeto: lidas e gravadas à parte do catálogo. Valem já para os próximos subagentes, sem recarregar.
  const scopeBox = $("scope"), scopeAll = $("scope-all"), scopeAdd = $("scope-add");
  function scopeControls(s) {
    const busy = !!s.scopeBusy || !s.scope;
    disable(scopeAdd, busy || !!s.scope?.everywhere); disable(scopeAll, busy);
    for (const b of $("scope-list").querySelectorAll("button")) disable(b, busy);
  }
  function applyScope(s, scope) {
    s.scope = scope;
    text($("scope-summary"), !scope ? "indisponível" : scope.everywhere ? "computador todo" : scope.extra.length ? `esta e mais ${quantity(scope.extra.length, "pasta", "pastas")}` : "só esta pasta");
    if (!scope) { $("scope-list").replaceChildren(); scopeControls(s); return; }
    const row = (dir, extra) => {
      const li = document.createElement("li"), name = node("span", dir); name.className = "addons-scope-path"; name.title = dir;
      li.append(name);
      if (!extra) { const tag = node("span", "projeto"); tag.className = "addons-kind"; li.append(tag); }
      else {
        const b = node("button", "Tirar"); b.type = "button"; b.className = "addons-scope-remove"; attr(b, "aria-label", `Tirar ${leaf(dir)} deste projeto`);
        b.addEventListener("click", () => changeScope(s, { op: "remove", path: dir }, () => `“${leaf(dir)}” saiu das pastas deste projeto.`));
        li.append(b);
      }
      return li;
    };
    $("scope-list").replaceChildren(row(s.folder, false), ...scope.extra.map((dir) => row(dir, true)));
    $("scope-list").classList.toggle("addons-scope-off", scope.everywhere);
    scopeAll.checked = scope.everywhere;
    scopeControls(s);
  }
  async function loadScope(s) {
    try { const scope = await invoke("addons_folders", { folder: s.folder }); if (current(s)) applyScope(s, scope); }
    catch { if (current(s)) applyScope(s, null); }
  }
  async function changeScope(s, args, message) {
    if (!current(s) || s.scopeBusy) return;
    s.scopeBusy = true; scopeControls(s); notice("Salvando as pastas…");
    try {
      const scope = await inOrder(s, () => invoke("addons_folders", { folder: s.folder, ...args }));
      if (current(s) && scope) { applyScope(s, scope); notice(message(scope)); }
    } catch (err) { if (current(s)) { notice(`Não foi possível mudar as pastas: ${problem(err)}`, true); scopeAll.checked = !!s.scope?.everywhere; } }
    finally { s.scopeBusy = false; if (current(s)) scopeControls(s); }
  }
  scopeBox.addEventListener("toggle", () => { if (scopeBox.open && current(view)) loadScope(view); });
  scopeAll.addEventListener("change", () => {
    const everywhere = scopeAll.checked;
    changeScope(view, { op: "everywhere", everywhere }, () => everywhere ? "Computador todo ligado: subagentes podem trabalhar em qualquer pasta." : "Computador todo desligado: subagentes só nas pastas da lista.");
  });
  scopeAdd.addEventListener("click", async () => {
    const s = view;
    if (!current(s) || s.scopeBusy) return;
    const path = await invoke("pick_folder", { purpose: "scope" }).catch((err) => { notice(problem(err), true); });
    if (!path || !current(s)) return;
    changeScope(s, { op: "add", path }, () => `“${leaf(path)}” incluída. Subagentes já podem trabalhar nela, e o agente fica sabendo na próxima mensagem.`);
  });

  function page(s, adding) {
    hide(library, adding); hide(add, !adding); hide($("new"), adding); hide(scopeBox, adding);
    text($("title"), adding ? "Adicionar complementos" : "Complementos");
    resetPreview(s); $("github").reset(); url.setCustomValidity(""); form.reset(); $("manual").open = false;
    if (adding) { formKind(); add.scrollTop = 0; url.focus(); }
  }
  function doneAdding(s, data, message, query = "") {
    page(s, false); search.value = query; s.kind = "all"; s.activeOnly = false; filtersChanged(s);
    if (data !== null) {
      try { applyCatalog(s, remember(s, data)); }
      catch (err) {
        s.failed = true; filterRows(s); controls(s);
        notice(`Não foi possível confirmar o catálogo atualizado: ${problem(err)}`, true); search.focus(); return;
      }
    }
    notice(message); search.focus(); refresh();
  }
  async function addAction(message, action) {
    const s = view, fields = $("add-fields");
    if (!current(s) || add.hidden || fields.disabled) return;
    const from = document.activeElement;
    fields.disabled = true; attr(add, "aria-busy", true); notice(message);
    let next;
    try { next = await action(s); }
    catch (err) { if (current(s)) notice(`Não foi possível concluir: ${problem(err)}`, true); }
    finally {
      if (current(s)) {
        fields.disabled = false; attr(add, "aria-busy", false);
        const at = document.activeElement;
        if (!add.hidden && (at === from || at === dialog || !dialog.contains(at))) (next || from)?.focus();
      }
    }
  }
  function selection() {
    const ids = [...$("choices").querySelectorAll("input:checked")].map((input) => input.value);
    $("install").disabled = !ids.length; text($("chosen"), quantity(ids.length, "selecionado", "selecionados"));
    return ids;
  }
  function showPreview(s, address, result) {
    if (typeof result?.repo !== "string" || !result.repo || typeof result.revision !== "string" || !result.revision || !validEntries(result.choices)) throw new Error("Prévia incompleta. Confira a URL e tente de novo.");
    s.preview = { url: address, revision: result.revision, repo: result.repo };
    text($("repo"), result.repo); text($("revision"), result.revision);
    $("choices").replaceChildren(...result.choices.map((item, index) => {
      const li = document.createElement("li"), label = document.createElement("label"), check = document.createElement("input"), body = document.createElement("span");
      const info = document.createElement("span"); info.id = `addons-choice-info-${index}`;
      check.type = "checkbox"; check.value = item.id; attr(check, "aria-label", `Selecionar ${item.name}`); attr(check, "aria-describedby", info.id);
      info.append(node("small", kinds[item.kind].title));
      if (item.detail) { const desc = node("span", item.detail); desc.className = "addons-choice-note"; info.append(desc); }
      if (item.requirements) { const req = node("span", `Requisitos: ${item.requirements}`); req.className = "addons-requirements"; info.append(req); }
      body.append(node("strong", item.name), info); label.append(check, body); li.append(label); return li;
    }));
    const empty = !result.choices.length;
    hide($("no-choices"), !empty); hide($("choice-fields"), empty); hide($("install-bar"), empty);
    selection(); $("preview-result").hidden = false; $("preview").className = empty ? "primary" : "secondary";
    notice(empty ? "Nenhum complemento encontrado." : `Prévia pronta: ${quantity(result.choices.length, "complemento", "complementos")} para escolher.`);
    return $("choices").querySelector("input") || url;
  }
  $("new").addEventListener("click", () => { if (current(view) && !$("new").disabled) { notice(); page(view, true); } });
  $("back").addEventListener("click", () => { if (current(view)) { notice(); page(view, false); $("new").focus(); refresh(); } });
  url.addEventListener("input", () => { url.setCustomValidity(""); if (current(view) && view.preview) { resetPreview(view); notice(); } });
  $("github").addEventListener("submit", (e) => {
    e.preventDefault(); const address = url.value.trim();
    try {
      const parsed = new URL(address);
      if (parsed.protocol !== "https:" || !/^(www\.)?github\.com$/.test(parsed.host) || parsed.username || parsed.password || /[?#\\\s]/.test(address)) throw new Error();
    } catch { url.setCustomValidity("Informe a URL HTTPS do repositório no GitHub, sem credenciais, consulta ou fragmento."); url.reportValidity(); return; }
    addAction("Consultando o repositório…", async (s) => {
      resetPreview(s);
      const result = await invoke("addons_github_preview", { url: address });
      if (current(s) && address === url.value.trim()) return showPreview(s, address, result);
    });
  });
  $("choices").addEventListener("change", selection);
  $("install").addEventListener("click", () => {
    const preview = view?.preview, ids = selection();
    if (!preview || preview.url !== url.value.trim() || !ids.length) return;
    addAction("Instalando a seleção…", async (s) => {
      const data = await inOrder(s, () => invoke("addons_github_install", { folder: s.folder, url: preview.url, revision: preview.revision, ids }));
      if (current(s)) doneAdding(s, data, "Instalado na biblioteca privada, sem ativar em nenhum projeto. A busca mostra o repositório adicionado.", preview.repo);
    });
  });
  $("root").addEventListener("click", () => addAction("Escolha a pasta a incluir…", async (s) => {
    const path = await invoke("pick_folder", { purpose: "addons" });
    if (!current(s)) return;
    if (!path) { notice(); return; }
    notice("Lendo a pasta…");
    const data = await inOrder(s, () => invoke("addons_root", { folder: s.folder, path }));
    if (current(s)) doneAdding(s, data, "Pasta incluída no catálogo.");
  }));
  $("pick").addEventListener("click", () => addAction("Escolha a pasta que contém o SKILL.md…", async (s) => {
    const path = await invoke("pick_folder", { purpose: "skill" });
    if (current(s)) { notice(); if (path) { source.value = path; source.setCustomValidity(""); return source; } }
  }));
  kind.addEventListener("change", formKind);
  form.addEventListener("input", (e) => e.target.setCustomValidity?.(""));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const draft = { kind: kind.value, source: source.value.trim(), name: name.value.trim() };
    source.setCustomValidity(sourceError(draft.kind, draft.source));
    name.setCustomValidity(draft.kind === "skill" || draft.name ? "" : "Informe um nome para a biblioteca.");
    if (!form.reportValidity()) return;
    if (draft.kind === "stdio") draft.args = args.value.split(/\r?\n/).filter((line) => line.trim());
    addAction("Salvando o cadastro…", async (s) => {
      await inOrder(s, () => invoke("addons_add", { folder: s.folder, draft }));
      if (!current(s)) return;
      doneAdding(s, null, "Cadastro salvo na biblioteca."); await load(s, "Cadastro salvo na biblioteca.");
    });
  });

  async function terminal(action) {
    const s = view;
    if (!current(s) || s.terminal || s.saving.size || !add.hidden) return;
    const button = $(action);
    s.terminal = true; controls(s);
    for (const row of s.rows.values()) switchState(s, row);
    try {
      const info = readInfo(s);
      if (!current(s)) return;
      applyInfo(s, info);
      const allowed = action === "inspect" ? s.hasMcp && info?.canInspect : action === "reload" ? !s.failed && !s.loading && info?.canReload && info.pending : anyPending(info);
      if (!allowed) { notice(info?.reason || "A conversa não está disponível para essa ação agora.", true); return; }
      // Entregar o foco ao terminal só a pedido da pessoa, nunca em refresh().
      dismiss();
      if (!await ({ reload, fresh, inspect: inspectMcp }[action])(s.project)) throw new Error("A conversa mudou e a ação não foi concluída.");
    } catch (err) {
      if (generation === s.generation && sameProject(s) && !dialog.open) {
        view = s; dialog.showModal(); search.focus();
      }
      if (current(s)) notice(problem(err), true);
    } finally {
      s.terminal = false;
      if (current(s)) {
        controls(s); for (const row of s.rows.values()) switchState(s, row);
        if (document.activeElement === dialog || !dialog.contains(document.activeElement)) (button.disabled || button.closest("[hidden]") ? search : button).focus({ preventScroll: true });
        refresh();
      }
    }
  }
  for (const action of ["reload", "fresh", "inspect"]) $(action).addEventListener("click", () => terminal(action));
  for (const button of filters) button.addEventListener("click", () => { if (current(view) && view.kind !== button.dataset.kind) { view.kind = button.dataset.kind; filtersChanged(view); } });
  activeOnly.addEventListener("click", () => { if (current(view)) { view.activeOnly = !view.activeOnly; filtersChanged(view); } });
  $("clear").addEventListener("click", () => { if (current(view)) { search.value = ""; view.kind = "all"; view.activeOnly = false; filtersChanged(view); search.focus(); } });
  search.addEventListener("input", () => { if (current(view)) { scroll.scrollTop = 0; filterRows(view); } });
  $("retry").addEventListener("click", () => { if (current(view)) { search.focus(); load(view); } });
  $("close").addEventListener("click", dismiss);
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); dismiss(); });
  dialog.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); dismiss(); }
  });
  opener.addEventListener("click", () => {
    const project = getProject();
    if (!project?.folder || dialog.open) return;
    const s = view = { project, id: project.id, folder: project.folder, generation: ++generation, rows: new Map(), serial: 0, info: null, saving: new Set(), kind: "all", activeOnly: false, loading: false, failed: false, hasMcp: false, terminal: false };
    text($("project"), leaf(s.folder)); text($("path"), s.folder); $("target").title = s.folder;
    list.replaceChildren(); search.value = ""; notice(); page(s, false);
    $("provenance").open = false; $("provenance").hidden = true;
    $("add-fields").disabled = false; attr(add, "aria-busy", false); filtersChanged(s);
    scopeBox.open = false; applyScope(s, null); text($("scope-summary"), ""); loadScope(s);
    opener.focus(); dialog.showModal(); search.focus(); library.scrollTop = scroll.scrollTop = 0;
    load(s); refresh();
  });
  return { isOpen: () => dialog.open, refresh: () => { void refresh(); } };
}
