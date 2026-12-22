// Chat da conversa (docs/CHAT.md): o Pi em --mode rpc desenhado pelo Estúdio, com a aparência e o
// movimento do chat nativo do Tern (stencil-hq/tern, MIT; medidas em docs/chat/tern-visual-*.md).
// O protocolo está em docs/chat/mapa-rpc.md. Este módulo só desenha e fala JSON; o ciclo de vida
// da aba (abrir, soltar, cair, trocar para o terminal) continua em main.js.
import { Marked } from "marked";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const QUESTION_MARK = "estudio:questionnaire"; // perfil/extensions/questionnaire-chat.ts
const MAX_TURNS = 40; // turnos desenhados de início; os anteriores vêm com "Mostrar conversa anterior"
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------------ ícones (traço, estilo Lucide)
const ICONS = {
  terminal: '<path d="m7 11 2-2-2-2"/><path d="M11 13h4"/><rect width="18" height="18" x="3" y="3" rx="2"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
  filePlus: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 18v-6"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  ask: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  plan: '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  brain: '<path d="M12 5a3 3 0 1 0-6 .13 4 4 0 0 0-2.52 5.77 4 4 0 0 0 .55 6.59A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 6 .13 4 4 0 0 1 2.52 5.77 4 4 0 0 1-.55 6.59A4 4 0 1 1 12 18Z"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  up: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  bulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  queue: '<polyline points="15 10 20 15 15 20"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  model: '<path d="M12 3l1.9 5.8L20 10l-5 3.6L16.5 20 12 16.6 7.5 20 9 13.6 4 10l6.1-1.2Z"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
};
const ico = (name, cls = "ico") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.plug}</svg>`;

// O símbolo do Estúdio (src-tauri/icons/source.svg): prompt, sublinhado e cursor.
const LOGO = `<svg class="cx-logo" viewBox="0 0 52 45" aria-hidden="true">
  <path class="lg-p" d="M6 9.5 19 22.5 6 35.5" />
  <path class="lg-u" d="M24 36h14" />
  <rect class="lg-c" x="41" y="7" width="6.5" height="31" rx="1.6" />
</svg>`;

// ------------------------------------------------------------------ texto
const md = new Marked({ gfm: true, breaks: false });
md.use({
  renderer: {
    // HTML vindo do modelo aparece como texto, nunca como marcação.
    html({ text }) {
      return esc(text);
    },
    link({ href, tokens }) {
      const inner = this.parser.parseInline(tokens);
      if (/^https?:\/\//i.test(href ?? "")) return `<a href="${esc(href)}" data-href="${esc(href)}" title="${esc(href)}">${inner}</a>`;
      return `<span class="cx-path" title="${esc(href)}">${inner}</span>`;
    },
    image({ text }) {
      return esc(text ?? "");
    },
    code({ text, lang }) {
      const name = (lang ?? "").split(/\s/)[0];
      const body = /^((ba|z)?sh|shell|powershell|ps1|cmd|console)$/i.test(name) ? shellHtml(text) : esc(text);
      return `<div class="code"><div class="code-head"><span>${esc(name || "texto")}</span><button type="button" class="code-copy" data-act="copy-code">${ico("copy")}<span>Copiar</span></button></div><pre><code>${body}</code></pre></div>`;
    },
  },
});
function mdHtml(text) {
  try {
    return md.parse(String(text ?? ""));
  } catch {
    return `<p>${esc(text)}</p>`;
  }
}

// Comando colorido como no Tern (kinds/shell.rs): programa, opções, textos e caminhos, operadores.
export function shellHtml(cmd) {
  const re = /(#[^\n]*)|('(?:[^'\\]|\\.)*'?|"(?:[^"\\]|\\.)*"?)|(\$\{?[\w@#?*!-]+\}?|\$\()|(\|\||&&|2>&1|\d?>>?|[|;<>&()])|(\s+)|(--?[A-Za-z][\w-]*=?)|([^\s|;<>&()'"]+)/g;
  let out = "";
  let expect = true;
  const sp = (c, t) => `<span class="${c}">${esc(t)}</span>`;
  for (const m of String(cmd ?? "").matchAll(re)) {
    const [t, comment, str, v, op, ws, flag, word] = m;
    if (comment) out += sp("tk-comment", t);
    else if (str) {
      out += sp("tk-string", t);
      expect = false;
    } else if (v) out += sp("tk-variable", t);
    else if (op) {
      out += sp("tk-operator", t);
      if (/^(\|\||&&|[|;&(])$/.test(t)) expect = true;
    } else if (ws) {
      out += esc(t);
      if (t.includes("\n")) expect = true;
    } else if (flag) out += sp("tk-flag", t);
    else if (word) {
      if (expect && !word.includes("=")) {
        const kw = /^(if|then|else|elif|fi|for|do|done|while|until|case|esac|in|function)$/.test(word);
        out += sp(kw ? "tk-keyword" : "tk-function", t);
        expect = kw || /^(sudo|time|env|xargs|exec|nohup)$/.test(word);
      } else if (/^\d+(\.\d+)?$/.test(word)) out += sp("tk-number", t);
      else if (/[\\/]/.test(word) || /\.\w{1,5}$/.test(word)) out += sp("tk-string", t);
      else out += esc(t);
    }
  }
  return out;
}

export function dur(ms) {
  if (!(ms >= 0)) return "";
  const s = ms / 1000;
  // Como no Tern: décimos até um minuto, com ponto ("18.2s").
  if (s < 60) return `${(Math.floor(s * 10) / 10).toFixed(1)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${Math.floor(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
const clock = (t) => (t ? new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "");
export function compact(n) {
  if (!(n >= 0)) return "";
  if (n >= 1e6) return `${+(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M`.replace(".", ",");
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(n);
}
function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((c) => c?.type === "text").map((c) => c.text).join("\n");
}
// O que o Jean escreveu, sem o contexto que a extensão design-context acrescenta (como no celular).
const userText = (content) => textOf(content).replace(/\s*<editor-context>[\s\S]*?<\/editor-context>\s*/g, "\n").trim();
const imagesOf = (content) => (Array.isArray(content) ? content.filter((c) => c?.type === "image" && c.data) : []);
const oneLine = (s, n = 200) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

// ------------------------------------------------------------------ ferramentas
const TOOLS = {
  bash: ["terminal", "Bash"],
  read: ["file", "Ler"],
  edit: ["pencil", "Editar"],
  write: ["filePlus", "Escrever"],
  grep: ["search", "Buscar"],
  find: ["search", "Procurar arquivos"],
  ls: ["folder", "Listar"],
  web_search: ["globe", "Pesquisar na web"],
  questionnaire: ["ask", "Pergunta"],
  update_plan: ["plan", "Plano"],
  subagent: ["users", "Subagente"],
  tool_search: ["search", "Buscar ferramentas"],
};
export function toolLook(name) {
  const known = TOOLS[name];
  if (known) return known;
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name ?? "");
  if (mcp) return ["plug", `${mcp[1].replace(/_/g, " ")} · ${mcp[2].replace(/_/g, " ")}`];
  return ["plug", String(name ?? "ferramenta").replace(/_/g, " ")];
}
export function toolSummary(name, a = {}) {
  if (!a || typeof a !== "object") return "";
  if (name === "bash") return oneLine(a.command, 400);
  if (name === "questionnaire") return oneLine(a.questions?.[0]?.prompt);
  if (name === "update_plan") {
    const steps = a.plan ?? a.steps ?? [];
    return oneLine((Array.isArray(steps) ? steps.find((s) => s.status === "in_progress")?.step : "") ?? "");
  }
  if (name === "subagent") return oneLine(a.task ?? a.tasks?.[0]?.task ?? a.chain?.[0]?.task ?? "");
  for (const k of ["path", "file_path", "pattern", "query", "url", "command", "prompt"]) if (typeof a[k] === "string") return oneLine(a[k]);
  const first = Object.values(a).find((v) => typeof v === "string");
  return oneLine(first ?? "");
}
function diffLine(l) {
  if (/^\+(?!\+\+)/.test(l) || /^\s*\d+\s*\+/.test(l)) return "add";
  if (/^-(?!--)/.test(l) || /^\s*\d+\s*-/.test(l)) return "del";
  return "";
}
function diffStats(diff) {
  let add = 0, del = 0;
  for (const l of String(diff ?? "").split("\n")) {
    const k = diffLine(l);
    if (k === "add") add++;
    else if (k === "del") del++;
  }
  return { add, del };
}
// Passos que o grupo mostra sobre o último antes de juntar os anteriores (Tern: RECENT + 1).
const RECENT = 5;
const exitCodeOf = (text) => Number(/exit(?:ed with)? code (\d+)/i.exec(text ?? "")?.[1] ?? NaN);

// ------------------------------------------------------------------ chat
export function createChat({ host, send, hooks, piVersion, appVersion }) {
  const root = document.createElement("div");
  root.className = "chat-pane cx";
  root.hidden = true;
  root.innerHTML = `
    <div class="cx-scroll" tabindex="-1">
      <div class="cx-main" role="log" aria-live="polite" aria-relevant="additions"></div>
      <div class="cx-spacer"></div>
    </div>
    <canvas class="cx-band" aria-hidden="true"></canvas>
    <div class="cx-rail" aria-hidden="true"><div class="cx-thumb"></div><div class="cx-marks"></div></div>
    <button type="button" class="cx-back" data-act="bottom" title="Voltar ao fim"><span class="lbl">Mais recente</span>${ico("down")}</button>
    <div class="cx-dock">
      <div class="cx-notes" role="status" aria-live="polite"></div>
      <div class="cx-hud"></div>
      <div class="cx-activity"></div>
      <div class="cx-jobs"></div>
      <div class="cx-queue"></div>
      <div class="cx-stack">
        <div class="cx-dialog" hidden></div>
        <div class="cx-editor">
          <div class="cx-meter" hidden><div class="mt-track"><div class="mt-fill"></div></div><span class="mt-lbl"></span><span class="mt-total"></span></div>
          <div class="cx-chips" hidden></div>
          <div class="cx-fold-caption"></div>
          <div class="cx-line"><textarea rows="1" spellcheck="false" autocorrect="off" autocapitalize="off" aria-label="Mensagem para o agente"></textarea><div class="cx-ph" aria-hidden="true"></div></div>
          <div class="cx-slash" hidden></div>
          <div class="cx-bar">
            <button type="button" class="cx-model" data-act="picker" title="Modelo e esforço (Ctrl+M)"><span class="cx-effort" title="Esforço: clique para trocar"></span><span class="cx-model-name">Modelo</span>${ico("chev", "ico chev")}</button>
            <button type="button" class="cx-mode" data-act="access" title="Onde o agente pode trabalhar: abre Complementos">${ico("shield")}<span class="cx-mode-t">Pasta do projeto</span></button>
            <span class="cx-extras"></span>
            <button type="button" class="cx-send" data-act="send" title="Enviar (Enter)" aria-label="Enviar">${ico("up")}</button>
            <button type="button" class="cx-stop" data-act="stop" title="Parar (Esc)" aria-label="Parar" hidden></button>
          </div>
        </div>
      </div>
    </div>
    <div class="cx-picker" hidden></div>
    <div class="cx-fail" hidden></div>`;
  host.appendChild(root);
  const q = (s) => root.querySelector(s);
  const scroller = q(".cx-scroll"), main = q(".cx-main"), spacer = q(".cx-spacer"), dock = q(".cx-dock");
  const input = q("textarea"), ph = q(".cx-ph"), editor = q(".cx-editor"), dialogEl = q(".cx-dialog");
  const picker = q(".cx-picker"), failEl = q(".cx-fail"), slashEl = q(".cx-slash"), chipsEl = q(".cx-chips");

  // ---- estado
  const st = {
    entries: [], // mensagens do ramo (do disco e ao vivo)
    shown: MAX_TURNS,
    streaming: null, // mensagem do assistente em construção
    tools: new Map(), // toolCallId → { name, args, start, end, isError, result, partial }
    working: false,
    workStart: 0,
    activity: null, // rótulo especial (compactando, tentando de novo)
    pendingUser: null, // mensagem enviada antes de o Pi confirmar
    queue: { steering: [], followUp: [] },
    open: new Set(), // linhas de ferramenta abertas
    closed: new Set(), // passos ao vivo que a pessoa fechou (não reabrem sozinhos)
    folds: new Map(), // turno → aberto/fechado escolhido pelo usuário
    expanded: new Set(), // blocos de saída mostrados inteiros
    model: null,
    thinking: null,
    levels: [],
    models: null,
    stats: null,
    name: null,
    dialogs: [], // pedidos de diálogo do Pi; o primeiro está à vista
    images: [],
    stderr: [],
    ready: false,
    loaded: false, // a conversa já veio do disco (antes disso não se sabe se está vazia)
    failed: null,
    history: [],
    histAt: -1,
    commands: [],
    scope: "Pasta do projeto",
  };
  let reqId = 0;
  const waiting = new Map();
  let decoder = new TextDecoder();
  let carry = "";
  let disposed = false;

  // ---- protocolo
  function request(type, body = {}) {
    const id = `c${++reqId}`;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      send({ id, type, ...body }).catch((e) => {
        waiting.delete(id);
        reject(e);
      });
    });
  }
  const tell = (obj) => send(obj).catch(() => {});

  function feed(buf) {
    carry += decoder.decode(new Uint8Array(buf), { stream: true });
    let at;
    while ((at = carry.indexOf("\n")) >= 0) {
      const line = carry.slice(0, at).replace(/\r$/, "");
      carry = carry.slice(at + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue; // texto fora do protocolo
      }
      try {
        handle(msg);
      } catch (e) {
        console.error("chat:", e);
      }
    }
    schedule();
  }

  function handle(m) {
    switch (m.type) {
      case "response": {
        const w = waiting.get(m.id);
        if (!w) return;
        waiting.delete(m.id);
        if (m.success) w.resolve(m.data ?? {});
        else w.reject(new Error(m.error || "O agente recusou o pedido."));
        return;
      }
      case "estudio_stderr":
        st.stderr.push(String(m.line ?? ""));
        if (st.stderr.length > 40) st.stderr.shift();
        return;
      case "agent_start":
        st.working = true;
        st.workStart = Date.now();
        st.activity = null;
        hooks.state("working");
        renderBar();
        renderPlaceholder();
        return;
      case "agent_settled":
        settle(m.aborted);
        return;
      case "message_start":
        if (m.message?.role === "assistant") st.streaming = { ...m.message, content: [...(m.message.content ?? [])] };
        else if (m.message?.role === "user") st.pendingUser = null;
        return;
      case "message_update":
        applyDelta(m.assistantMessageEvent);
        return;
      case "message_end":
        if (m.message?.role === "assistant") st.streaming = null;
        if (m.message) st.entries.push({ kind: "message", message: m.message });
        if (m.message?.role === "user") {
          const t = userText(m.message.content);
          if (t && st.history.at(-1) !== t) st.history.push(t);
        }
        if (m.message?.role === "assistant" && m.message.stopReason === "error") hooks.state("error");
        return;
      case "tool_execution_start":
        st.tools.set(m.toolCallId, { name: m.toolName, args: m.args, start: Date.now(), parent: m.parentToolCallId });
        return;
      case "tool_execution_update": {
        const t = st.tools.get(m.toolCallId);
        if (t) t.partial = m.partialResult;
        return;
      }
      case "tool_execution_end": {
        const t = st.tools.get(m.toolCallId) ?? { name: m.toolName, start: Date.now() };
        Object.assign(t, { end: Date.now(), isError: !!m.isError, result: m.result, durationMs: m.durationMs });
        st.tools.set(m.toolCallId, t);
        // Pergunta respondida pelo celular ou cancelada: o cartão some junto.
        dropDialogs((d) => d.toolCallId === m.toolCallId);
        return;
      }
      case "queue_update":
        st.queue = { steering: m.steering ?? [], followUp: m.followUp ?? [] };
        return;
      case "compaction_start":
        st.activity = m.reason === "manual" ? "Compactando a conversa" : "Compactando para caber no contexto";
        return;
      case "compaction_end":
        st.activity = null;
        if (m.result && !m.aborted) st.entries.push({ kind: "compaction", tokensBefore: m.result.tokensBefore });
        else if (m.errorMessage) note(`A compactação falhou: ${m.errorMessage}`, "error");
        refreshStats();
        return;
      case "auto_retry_start":
        st.activity = `Tentando de novo (${m.attempt}/${m.maxAttempts})`;
        return;
      case "auto_retry_end":
        st.activity = null;
        if (!m.success && m.finalError) note(`Não deu certo depois de ${m.attempt} tentativas: ${oneLine(m.finalError, 160)}`, "error");
        return;
      case "thinking_level_changed":
        st.thinking = m.level;
        renderBar();
        return;
      case "session_info_changed":
        st.name = m.name ?? null;
        hooks.titleChanged();
        renderPlaceholder();
        return;
      case "entry_appended":
        if (m.entry?.type === "custom_message" && m.entry.display) st.entries.push({ kind: "message", message: { role: "custom", content: m.entry.content, display: true, timestamp: Date.now() } });
        return;
      case "extension_ui_request":
        uiRequest(m);
        return;
      case "extension_error":
        note(`Uma extensão falhou (${oneLine(m.extensionPath ?? "", 60)}): ${oneLine(m.error, 160)}`, "error");
        return;
      default:
        return;
    }
  }

  function applyDelta(ev) {
    const s = st.streaming;
    if (!s || !ev) return;
    const i = ev.contentIndex ?? 0;
    switch (ev.type) {
      case "text_start":
        s.content[i] = { type: "text", text: "" };
        break;
      case "text_delta":
        s.content[i] ??= { type: "text", text: "" };
        s.content[i].text += ev.delta ?? "";
        break;
      case "text_end":
        s.content[i] = { type: "text", text: ev.content ?? s.content[i]?.text ?? "" };
        break;
      case "thinking_start":
        s.content[i] = { type: "thinking", thinking: "", live: true };
        break;
      case "thinking_delta":
        s.content[i] ??= { type: "thinking", thinking: "", live: true };
        s.content[i].thinking += ev.delta ?? "";
        break;
      case "thinking_end":
        s.content[i] = { type: "thinking", thinking: ev.content ?? s.content[i]?.thinking ?? "" };
        break;
      case "toolcall_start":
        s.content[i] = { type: "toolCall", id: ev.id, name: ev.toolName, arguments: {}, raw: "" };
        break;
      case "toolcall_delta": {
        const c = s.content[i];
        if (c?.type === "toolCall") {
          c.raw += ev.delta ?? "";
          const cmd = /"command"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(c.raw)?.[1];
          if (cmd) c.arguments = { command: cmd.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\") };
        }
        break;
      }
      case "toolcall_end":
        if (ev.toolCall) s.content[i] = ev.toolCall;
        break;
    }
  }

  function settle(aborted) {
    st.working = false;
    st.activity = null;
    st.streaming = null;
    dropDialogs(() => true);
    hooks.state(aborted ? "idle" : lastFailed() ? "error" : "done");
    renderBar();
    renderPlaceholder();
    refreshStats();
    refreshState();
  }
  function lastFailed() {
    for (let i = st.entries.length - 1; i >= 0; i--) {
      const m = st.entries[i].message;
      if (m?.role === "assistant") return m.stopReason === "error";
      if (m?.role === "user") return false;
    }
    return false;
  }

  // ---- abertura
  async function started() {
    try {
      const s = await request("get_state");
      applyState(s);
      st.ready = true;
      st.failed = null;
      failEl.hidden = true;
      hooks.ready();
      const [entries] = await Promise.all([request("get_entries").catch(() => null), refreshStats()]);
      if (entries) loadEntries(entries);
      st.loaded = true;
      schedule();
      request("get_available_thinking_levels").then((r) => { st.levels = r.levels ?? []; renderBar(); }, () => {});
      request("get_commands").then((r) => { st.commands = r.commands ?? []; renderSlash(); }, () => {});
      if (s.isStreaming) {
        st.working = true;
        st.workStart = Date.now();
        hooks.state("working");
      } else if (!st.working) hooks.state("idle");
      renderBar();
      schedule(true);
    } catch {
      /* o processo saiu antes: exited() mostra o motivo */
    }
  }
  function applyState(s) {
    st.model = s.model ?? st.model;
    st.thinking = s.thinkingLevel ?? st.thinking;
    st.name = s.sessionName ?? null;
    if (s.sessionId) hooks.session(s.sessionId);
    renderBar();
    renderPlaceholder();
  }
  async function refreshState() {
    try {
      applyState(await request("get_state"));
    } catch {
      /* sessão encerrada */
    }
  }
  async function refreshStats() {
    try {
      st.stats = await request("get_session_stats");
      renderMeter();
    } catch {
      /* sem estatística ainda */
    }
  }
  function loadEntries({ entries, leafId }) {
    const byId = new Map((entries ?? []).map((e) => [e.id, e]));
    const branch = [];
    const seen = new Set();
    for (let e = byId.get(leafId); e && !seen.has(e.id); e = byId.get(e.parentId)) {
      seen.add(e.id);
      branch.push(e);
    }
    branch.reverse();
    const out = [];
    for (const e of branch) {
      if (e.type === "message" && e.message) out.push({ kind: "message", message: e.message });
      else if (e.type === "compaction") out.push({ kind: "compaction", tokensBefore: e.tokensBefore });
      else if (e.type === "branch_summary") out.push({ kind: "note", text: "Voltou de outro caminho da conversa." });
      else if (e.type === "custom_message" && e.display) out.push({ kind: "message", message: { role: "custom", content: e.content, display: true, timestamp: Date.parse(e.timestamp) || 0 } });
    }
    // O que chegou ao vivo antes desta leitura já está no arquivo.
    st.entries = out;
    st.history = out.filter((x) => x.message?.role === "user").map((x) => userText(x.message.content)).filter(Boolean);
    schedule(true);
  }

  // ---- turnos
  function turnsOf() {
    const turns = [];
    let cur = null;
    for (const e of st.entries) {
      const m = e.message;
      if (e.kind !== "message") {
        turns.push({ special: e });
        cur = null;
        continue;
      }
      if (m.role === "user" || m.role === "bashExecution") {
        cur = { user: m, items: [] };
        turns.push(cur);
        continue;
      }
      if (m.role === "system" || (m.role === "custom" && !m.display)) continue;
      if (!cur) {
        cur = { user: null, items: [] };
        turns.push(cur);
      }
      cur.items.push(m);
    }
    if (st.streaming) {
      if (!cur || turns.at(-1) !== cur) {
        cur = { user: null, items: [] };
        turns.push(cur);
      }
      cur.items.push({ ...st.streaming, live: true });
    }
    if (st.pendingUser) turns.push({ user: { role: "user", content: st.pendingUser.text, pending: true, timestamp: Date.now(), images: st.pendingUser.images }, items: [] });
    return turns;
  }

  function stepsOf(turn) {
    // Tudo o que o agente fez antes da resposta final vira passos dentro de "Processou por".
    const results = new Map();
    for (const m of turn.items) if (m.role === "toolResult") results.set(m.toolCallId, m);
    const steps = [];
    const answer = [];
    const lastAssistant = turn.items.findLast((x) => x.role === "assistant") ?? null;
    for (const m of turn.items) {
      if (m.role === "assistant") {
        const blocks = m.content ?? [];
        const lastTool = blocks.map((b) => b?.type).lastIndexOf("toolCall");
        blocks.forEach((b, i) => {
          if (!b) return;
          if (b.type === "thinking" && (b.thinking ?? "").trim()) steps.push({ kind: "thinking", text: b.thinking, live: b.live, key: `${m.timestamp}-${i}` });
          else if (b.type === "toolCall") steps.push({ kind: "tool", call: b, result: results.get(b.id), at: m.timestamp });
          else if (b.type === "text" && (b.text ?? "").trim()) {
            if (i < lastTool || m !== lastAssistant) steps.push({ kind: "text", text: b.text, key: `${m.timestamp}-${i}` });
            else answer.push(b.text);
          }
        });
      } else if (m.role === "custom" && m.display) steps.push({ kind: "text", text: textOf(m.content), key: `c${m.timestamp}` });
    }
    return { steps, answer, last: lastAssistant };
  }

  function toolInfo(step, turnLive) {
    const c = step.call;
    const live = st.tools.get(c.id);
    const result = step.result;
    const args = c.arguments && Object.keys(c.arguments).length ? c.arguments : live?.args ?? {};
    const out = result ? textOf(result.content) : live?.result ? textOf(live.result.content) : live?.partial ? textOf(live.partial.content) : "";
    const details = result?.details ?? live?.result?.details ?? live?.partial?.details;
    const running = turnLive && !result && !live?.end;
    const isError = result ? !!result.isError : !!live?.isError;
    let ms = live?.durationMs ?? (live?.end ? live.end - live.start : null);
    if (ms == null && result?.timestamp && step.at) ms = result.timestamp - step.at;
    if (running) ms = null;
    const state = running ? "running" : isError ? "error" : result || live?.end ? "done" : "stale";
    return { id: c.id, name: c.name, args, out, details, state, ms, running, since: running ? live?.start : null };
  }

  // ---- desenho
  let frame = 0;
  let stickNext = false;
  // Se a pessoa acompanha o fim da conversa. Só muda com rolagem visível: com o chat oculto ou a
  // janela minimizada a altura cai a zero e a rolagem iria para o topo.
  let following = true;
  function schedule(stick = false) {
    if (disposed) return;
    stickNext ||= stick;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  function draw() {
    const atEnd = stickNext || following;
    stickNext = false;
    const turns = turnsOf();
    const items = [{ key: "welcome", cls: "cx-welcome", html: welcomeHtml() }];
    const from = Math.max(0, turns.length - st.shown);
    if (from > 0) items.push({ key: "older", cls: "cx-older", html: `<button type="button" data-act="older">Mostrar conversa anterior (${from} ${from === 1 ? "turno" : "turnos"})</button>` });
    turns.slice(from).forEach((t, n) => {
      const idx = from + n;
      blocksOfTurn(t, idx, idx === turns.length - 1 && st.working, items);
    });
    syncKeyed(main, items);
    setFresh(st.loaded && !turns.length && !st.working && !st.pendingUser);
    renderActivity();
    renderQueue();
    renderDialog();
    tickClocks();
    if (atEnd) scroller.scrollTop = scroller.scrollHeight;
    updateScroll();
  }

  // ---- conversa vazia (Tern, omp-chat-reader.css): o campo no meio da tela, numa linha nas cores
  // da marca, com morros de pontos atrás; no primeiro envio ele desce até o rodapé.
  const band = q(".cx-band");
  let glideTimer = 0, bandFrame = 0, bandLast = 0;
  function setFresh(on) {
    if (root.classList.contains("fresh") === on) return;
    if (!on) {
      root.classList.add("glide");
      clearTimeout(glideTimer);
      glideTimer = setTimeout(() => root.classList.remove("glide"), 700);
    }
    root.classList.toggle("fresh", on);
    autosize(); // o campo vazio tem três linhas; encaixado, uma
    if (on) measureFresh();
    if (on && !bandFrame) bandFrame = requestAnimationFrame(drawBand);
  }
  function measureFresh() {
    root.style.setProperty("--ed-h", `${editor.offsetHeight}px`);
    root.style.setProperty("--wel-h", `${main.querySelector(".cx-welcome")?.offsetHeight ?? 0}px`);
  }
  // Morros em pontos de braile: altura de cada coluna por uma soma de colinas que deriva devagar.
  const HILLS = [
    [0.08, 0.17, 70], [0.3, 0.12, 128], [0.45, 0.1, 62], [0.61, 0.045, 140], [0.68, 0.1, 80], [0.86, 0.14, 96],
  ];
  function hillAt(f, t) {
    let h = 0;
    for (const [c, w, a] of HILLS) {
      const d = (f - c - Math.sin(t / 9000 + c * 7) * 0.012) / w;
      h = Math.max(h, a * Math.exp(-d * d));
    }
    return h + 16 + Math.sin(f * 40 + t / 1400) * 2;
  }
  function drawBand(now) {
    bandFrame = 0;
    if (disposed || !root.classList.contains("fresh") || root.hidden) return;
    const still = reduced();
    if (!still && now - bandLast < 100) {
      bandFrame = requestAnimationFrame(drawBand);
      return;
    }
    bandLast = now;
    const dpr = window.devicePixelRatio || 1;
    const w = band.clientWidth, h = band.clientHeight;
    if (band.width !== Math.round(w * dpr) || band.height !== Math.round(h * dpr)) {
      band.width = Math.round(w * dpr);
      band.height = Math.round(h * dpr);
    }
    const g = band.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#e8ecf4";
    const step = 4, t = still ? 0 : now;
    for (let ix = 0, x = 0; x < w; ix++, x += step) {
      const f = x / Math.max(1, w);
      const edge = Math.min(1, f / 0.12, (1 - f) / 0.12);
      if (edge <= 0) continue;
      const top = Math.min(h - 2, hillAt(f, t));
      for (let iy = 0, y = 0; y < top; iy++, y += step) {
        const near = top - y < step * 1.5; // a borda do morro: linha mais clara
        if (!near && (ix + iy) % 2) continue;
        const a = near ? 0.3 : 0.08 + 0.2 * (1 - y / top);
        g.globalAlpha = a * edge;
        g.fillRect(Math.round(x), Math.round(h - 1 - y), 1.2, 1.2);
      }
    }
    if (!still) bandFrame = requestAnimationFrame(drawBand);
  }

  function welcomeHtml() {
    return `<div class="cx-lockup">${LOGO}<div class="cx-mark"><span class="cx-wordmark">Estúdio</span><span class="cx-version">${appVersion ? `versão ${esc(appVersion)} · ` : ""}motor Pi${piVersion ? ` ${esc(piVersion)}` : ""}</span></div></div>
      <div class="cx-tip">${ico("bulb", "ico tip-ic")}<span>Enter envia. Enquanto o agente trabalha, Enter orienta a resposta e Esc para.</span></div>`;
  }

  function blocksOfTurn(t, idx, live, items) {
    if (t.special) {
      const e = t.special;
      if (e.kind === "compaction") items.push({ key: `s${idx}`, cls: "cx-block cx-divider", html: `${ico("layers")}<span>Conversa compactada${e.tokensBefore ? ` · ${compact(e.tokensBefore)} tokens resumidos` : ""}</span>` });
      else items.push({ key: `s${idx}`, cls: "cx-block cx-divider", html: `<span>${esc(e.text)}</span>` });
      return;
    }
    const u = t.user;
    if (u?.role === "bashExecution") {
      items.push({ key: `u${idx}`, cls: "cx-block cx-userbash", html: `<div class="cx-tool open">${runBoxHtml({ id: `ub${idx}`, command: u.command, out: u.output, state: u.cancelled || u.exitCode ? "error" : "done", code: u.exitCode, cancelled: u.cancelled })}</div>` });
    } else if (u) {
      const text = userText(u.content);
      const imgs = [...imagesOf(u.content), ...(u.images ?? [])];
      items.push({
        key: u.pending ? `p${idx}` : `u${idx}`,
        cls: `cx-block cx-user${u.pending ? " pending" : ""}`,
        attrs: { "data-mark": "1" },
        data: text,
        html: `<div class="cx-bubble">${imgs.length ? `<div class="cx-user-imgs">${imgs.map((im) => `<img alt="Imagem enviada" src="data:${esc(im.mimeType)};base64,${im.data}">`).join("")}</div>` : ""}${text ? `<div class="md">${mdHtml(text)}</div>` : ""}
          <div class="cx-user-tools"><button type="button" data-act="copy-user" title="Copiar">${ico("copy")}</button><button type="button" data-act="edit-user" title="Editar no campo">${ico("pencil")}</button><span>·</span><span class="t">${esc(clock(u.timestamp))}</span></div></div>`,
      });
    }
    const { steps, answer, last } = stepsOf(t);
    const tools = steps.filter((s) => s.kind === "tool").map((s) => toolInfo(s, live));
    if (steps.length) {
      const userAt = u?.timestamp ?? 0;
      const endAt = t.items.length ? Math.max(...t.items.map((m) => m.timestamp ?? 0)) : 0;
      const ms = live ? Date.now() - (st.workStart || userAt) : endAt && userAt ? endAt - userAt : null;
      // Como no Tern (fold.rs): o grupo mostra os 5 últimos passos, trabalhando ou não, e junta os
      // anteriores numa linha "+N" só quando são 2 ou mais. Clicar no título mostra todos.
      const all = st.folds.get(idx) === true;
      const label = live ? "Processando" : ms != null && ms >= 0 ? `Processou por ${dur(ms)}` : "Processou";
      // Enquanto o agente trabalha, o último passo aparece inteiro (menos a pergunta, que tem o cartão
      // dela sobre o campo); quando ele termina, vira linha.
      // Se o último é a pergunta, aparece inteiro o passo antes dela (como no Tern, onde a pergunta não é passo).
      let nowAt = steps.length - 1;
      if (live && steps[nowAt]?.kind === "tool" && steps[nowAt].call.name === "questionnaire") nowAt--;
      const nowStep = live ? steps[nowAt] : null;
      const nowId = !nowStep ? null : nowStep.kind === "tool" ? (nowStep.call.name === "questionnaire" ? null : nowStep.call.id) : `th${idx}-${nowAt}`;
      const lines = [];
      const toolsAt = [];
      let toolIdx = 0;
      steps.forEach((s, i) => {
        if (s.kind === "tool") {
          const x = tools[toolIdx++];
          toolsAt.push([i, x]);
          lines.push(lineSpec(x, x.id === nowId));
        } else if (s.kind === "thinking") lines.push(thinkSpec(s, idx, i, `th${idx}-${i}` === nowId && s.live));
        else lines.push({ key: `x${s.key}`, cls: "cx-step cx-step-text md", html: mdHtml(s.text) });
      });
      const held = all || lines.length - RECENT < 2 ? 0 : lines.length - RECENT;
      const heldTools = toolsAt.filter(([i]) => i < held).map(([, x]) => x);
      const icons = [...new Set(heldTools.map((x) => toolLook(x.name)[0]))].slice(0, 4);
      const head = `<span class="cx-work-label${live ? " cx-shimmer" : ""}">${esc(label)}</span><span class="cx-chev">${ico("chev")}</span>`;
      const more = held ? `<div class="cx-work-more" data-act="fold" data-turn="${idx}" role="button" tabindex="0" title="Mostrar todos os passos">${icons.map((n) => `<span class="ic">${ico(n)}</span>`).join("")}<span class="n">+${held}</span></div>` : "";
      items.push({
        key: `w${idx}`,
        cls: `cx-block cx-work${all ? " open" : ""}${live ? " live" : ""}`,
        parts: [
          { cls: "cx-work-head", html: head, attrs: { "data-act": "fold", "data-turn": String(idx), role: "button", tabindex: "0", "aria-expanded": String(all) } },
          { cls: "cx-work-more-wrap", html: more },
          { cls: "cx-lines", items: lines.slice(held) },
        ],
      });
    }
    if (answer.length) items.push({ key: `a${idx}`, cls: "cx-block cx-answer md", html: mdHtml(answer.join("\n\n")) });
    if (last && !last.live) {
      if (last.stopReason === "aborted") items.push({ key: `z${idx}`, cls: "cx-block cx-abort", html: "Interrompido" });
      else if (last.stopReason === "error")
        items.push({ key: `z${idx}`, cls: "cx-block cx-error", html: `<b>A resposta falhou</b><span>${esc(oneLine(last.errorMessage ?? "O modelo devolveu um erro.", 600))}</span>` });
    }
  }

  // Passo aberto: o que a pessoa abriu, ou o passo ao vivo que ela não fechou.
  const isOpen = (id, now) => st.open.has(id) || (now && !st.closed.has(id));

  function thinkSpec(s, turn, i, now = false) {
    const key = `th${turn}-${i}`;
    const open = isOpen(key, now);
    return {
      key,
      cls: `cx-step cx-think${open ? " open" : ""}`,
      html: `<div class="cx-row" data-act="line" data-id="${key}" role="button" tabindex="0" aria-expanded="${open}"><span class="ic">${ico("brain")}</span><span class="tx${s.live ? " cx-shimmer" : ""}">${s.live ? "Raciocinando" : "Raciocínio"}</span><span class="cx-chev">${ico("chev")}</span></div>${open ? `<div class="cx-think-body">${mdHtml(s.text)}</div>` : ""}`,
    };
  }

  function lineSpec(x, now = false) {
    const [icon, label] = toolLook(x.name);
    const open = isOpen(x.id, now);
    let stat = "";
    if (x.name === "edit" || x.name === "write") {
      const d = diffStats(x.details?.diff);
      if (d.add || d.del) stat = `${d.add ? `<span class="add">+${d.add}</span>` : ""}${d.del ? `<span class="del">−${d.del}</span>` : ""}`;
    }
    const cmd = toolSummary(x.name, x.args);
    const head = `<div class="cx-row" data-act="line" data-id="${esc(x.id)}" role="button" tabindex="0" aria-expanded="${open}" title="${esc(cmd)}"><span class="ic">${ico(icon)}</span><span class="tx${x.running ? " cx-shimmer" : ""}">${esc(label)}</span>${stat ? `<span class="stat">${stat}</span>` : ""}<span class="cmd">${esc(cmd)}</span>${timeSpan("time", x.ms, x.since)}<span class="cx-chev">${ico("chev")}</span></div>`;
    let body = "";
    if (open) {
      if (x.name === "bash") {
        const code = exitCodeOf(x.out);
        body = runBoxHtml({ id: x.id, command: x.args?.command ?? "", out: x.out, state: x.state, code: Number.isNaN(code) ? 1 : code });
      } else body = genericBodyHtml(x);
    }
    return { key: `l${x.id}`, cls: `cx-step cx-tool${open ? " open" : ""}`, attrs: { "data-state": x.state }, html: head + body };
  }

  function clamp(id, text, lines, tail) {
    const all = String(text ?? "").replace(/\s+$/, "").split("\n");
    const full = st.expanded.has(id);
    const cut = !full && all.length > lines;
    const shown = cut ? (tail ? all.slice(-lines) : all.slice(0, lines)) : all;
    return { cut, text: shown.join("\n"), full, total: all.length, long: all.length > lines };
  }

  function runBoxHtml({ id, command, out, state, code, cancelled }) {
    const tone = state === "running" ? "pending" : state === "error" ? "error" : "success";
    const cmd = clamp(`${id}:c`, command, 6, false);
    // O Pi encerra a saída com "Command exited with code N"; o rótulo vermelho já diz isso.
    const o = clamp(`${id}:o`, String(out ?? "").replace(/\s*Command exited with code \d+\s*$/i, ""), 10, true);
    const word = state === "error" ? (cancelled ? "cancelado" : `código de saída ${code ?? 1}`) : "";
    const pill = (key, c) => `<button type="button" class="cx-pill${c.full ? " open" : ""}" data-act="expand" data-id="${esc(key)}">${c.full ? "Recolher" : "Expandir"}${ico("chev")}</button>`;
    return `<div class="cx-run" data-tone="${tone}">
      <div class="cx-run-cmd${cmd.cut ? " cut" : ""}"><pre>${shellHtml(cmd.text)}</pre>${cmd.long && !o.long ? pill(`${id}:c`, cmd) : ""}</div>
      ${o.text.trim() ? `<div class="cx-run-out${o.cut ? " cut" : ""}">${o.long ? pill(`${id}:o`, o) : ""}<pre>${esc(o.text)}</pre></div>` : ""}
      <div class="cx-run-state" data-tone="${tone}">${esc(word)}</div>
    </div>`;
  }

  function genericBodyHtml(x) {
    let html = "";
    if (x.name === "edit" && x.details?.diff) {
      const d = clamp(`${x.id}:d`, x.details.diff, 14, false);
      html = `<pre class="cx-diff">${d.text
        .split("\n")
        .map((l) => `<span class="${diffLine(l)}">${esc(l)}</span>`)
        .join("\n")}</pre>${d.long ? `<button type="button" class="cx-more" data-act="expand" data-id="${esc(x.id)}:d">${d.full ? "Recolher" : `Mais ${d.total - 14} linhas`}</button>` : ""}`;
    } else {
      const args = x.args && Object.keys(x.args).length ? JSON.stringify(x.args, null, 2) : "";
      const o = clamp(`${x.id}:g`, x.out, 12, false);
      if (args && !["read", "ls", "find", "grep"].includes(x.name)) html += `<pre class="cx-args">${esc(args.length > 1600 ? `${args.slice(0, 1600)}…` : args)}</pre>`;
      if (o.text.trim()) html += `<pre class="cx-out">${esc(o.text)}</pre>${o.long ? `<button type="button" class="cx-more" data-act="expand" data-id="${esc(x.id)}:g">${o.full ? "Recolher" : `Mais ${o.total - 12} linhas`}</button>` : ""}`;
    }
    return `<div class="cx-tool-body" data-state="${x.state}">${html || '<span class="cx-dim">Sem saída.</span>'}</div>`;
  }

  // Relógios ao vivo: o texto muda, o elemento não (um clique no meio de um redesenho se perderia).
  function timeSpan(cls, ms, since) {
    return since ? `<span class="${cls}" data-since="${since}"></span>` : `<span class="${cls}">${esc(dur(ms))}</span>`;
  }
  function tickClocks() {
    const now = Date.now();
    for (const el of root.querySelectorAll("[data-since]")) setText(el, dur(now - +el.dataset.since));
  }

  // ---- base: processando, comandos, fila
  function renderActivity() {
    const act = q(".cx-activity"), jobs = q(".cx-jobs"), hud = q(".cx-hud");
    if (!st.working) {
      setHtml(act, "");
      setHtml(jobs, "");
      setHtml(hud, "");
      return;
    }
    const running = [...st.tools.entries()].filter(([, t]) => !t.end);
    const label = st.activity ?? (st.dialogs.length ? "Esperando sua resposta" : "Processando");
    const el = dur(Date.now() - st.workStart);
    if (act._label !== label || !act.firstChild) {
      act._label = label;
      setHtml(act, `<div class="cx-working"><span class="cx-spinner">${spindle()}</span><span class="el"></span><span class="sep"></span><span class="lbl cx-shimmer">${esc(label)}</span></div>`);
    }
    setText(act.querySelector(".el"), el);
    const cmds = running.filter(([, t]) => t.name === "bash" || t.name === "subagent");
    const rows = cmds.slice(0, 2).map(([id, t]) => `<div class="cx-job" data-act="job" data-id="${esc(id)}"><i class="dot"></i><span class="nm">${esc(toolSummary(t.name, t.args) || toolLook(t.name)[1])}</span>${timeSpan("tm", null, t.start)}</div>`);
    if (cmds.length > 2) rows.push(`<div class="cx-job more">+${cmds.length - 2} em execução</div>`);
    setHtml(jobs, rows.join(""));
    setHtml(hud, running.length > 1 ? `<span class="cx-hud-pill" title="Em execução: ${running.length}">${ico("terminal")}<b>${running.length}</b></span>` : "");
  }
  function spindle() {
    // O "Spindle" do Tern: três losangos que giram em sequência sobre um eixo.
    return `<svg viewBox="42 6 116 176" aria-hidden="true"><path class="ax" d="M100 30v142"/><circle class="nib" cx="100" cy="26" r="14"/>${[70, 100, 130]
      .map((y, i) => `<g transform="translate(100 ${y}) scale(1 .5)"><rect class="dm d${i}" x="-35.4" y="-35.4" width="70.7" height="70.7"/></g>`)
      .join("")}</svg>`;
  }
  function renderQueue() {
    const list = [...st.queue.steering.map((t) => ["Orientação", t]), ...st.queue.followUp.map((t) => ["Depois", t])];
    setHtml(q(".cx-queue"), list.map(([k, t]) => `<div class="cx-qitem">${ico("queue")}<span class="k">${k}</span><span class="t">${esc(oneLine(t, 140))}</span></div>`).join(""));
  }

  // ---- campo
  function renderPlaceholder() {
    const empty = !input.value;
    ph.hidden = !empty;
    if (!empty) return;
    ph.classList.toggle("em", !!st.name && !st.working);
    ph.textContent = st.working ? "Orientar o agente enquanto ele trabalha…" : st.name ? `“${st.name}”` : "Peça ao agente, / para comandos";
  }
  function renderBar() {
    const name = st.model?.name ?? st.model?.id ?? "Modelo";
    setText(q(".cx-model-name"), name);
    const eff = q(".cx-effort");
    const can = st.model?.reasoning !== false && st.levels.length > 1;
    eff.hidden = !can;
    if (can) setHtml(eff, effortRing(st.thinking, st.levels));
    eff.title = `Esforço: ${st.thinking ?? "—"}. Clique para trocar.`;
    q(".cx-model").title = `${name}${st.thinking ? ` · esforço ${st.thinking}` : ""} (Ctrl+M)`;
    setText(q(".cx-mode-t"), st.scope);
    const working = st.working;
    const hasDraft = !!input.value.trim() || st.images.length > 0;
    q(".cx-send").hidden = working && !hasDraft;
    q(".cx-stop").hidden = !working || hasDraft;
    q(".cx-send").title = working ? "Orientar a resposta (Enter) · Alt+Enter manda para depois" : "Enviar (Enter)";
    editor.dataset.tone = working ? "pending" : "";
  }
  function effortRing(level, levels) {
    const i = Math.max(0, levels.indexOf(level));
    const n = Math.max(1, levels.length - 1);
    const f = level === "off" ? 0 : i / n;
    const c = 2 * Math.PI * 5;
    return `<svg viewBox="0 0 14 14" aria-hidden="true"><circle class="track" cx="7" cy="7" r="5"/><circle class="arc" cx="7" cy="7" r="5" stroke-dasharray="${(f * c).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 7 7)"/></svg>`;
  }
  function renderMeter() {
    const u = st.stats?.contextUsage;
    const m = q(".cx-meter");
    m.hidden = !u?.contextWindow;
    if (m.hidden) return;
    const pct = u.percent ?? (u.tokens != null ? (u.tokens / u.contextWindow) * 100 : null);
    const f = pct == null ? 0 : Math.min(1, pct / 100);
    m.style.setProperty("--fill", f);
    m.dataset.level = f >= 0.85 ? "bad" : f >= 0.6 ? "warn" : "";
    setText(q(".mt-lbl"), pct == null ? "" : `${Math.round(pct)}%`);
    setText(q(".mt-total"), compact(u.contextWindow));
    m.title = pct == null ? `Contexto de ${compact(u.contextWindow)} tokens` : `Contexto ${Math.round(pct)}% usado\n${compact(u.tokens)} de ${compact(u.contextWindow)} tokens`;
  }
  function autosize() {
    input.style.height = "auto";
    const max = Math.min(264, Math.max(66, (root.clientHeight - 40) * 0.4));
    input.style.height = `${Math.min(max, Math.max(22, input.scrollHeight))}px`;
    input.classList.toggle("capped", input.scrollHeight > max);
  }
  function onInput() {
    autosize();
    renderPlaceholder();
    renderBar();
    renderSlash();
    hooks.draft(!!input.value.trim() || st.images.length > 0);
  }
  input.addEventListener("input", onInput);

  function renderChips() {
    chipsEl.hidden = !st.images.length;
    chipsEl.innerHTML = st.images
      .map((im, i) => `<div class="cx-chip"><img alt="" src="data:${esc(im.mimeType)};base64,${im.data}"><span>#${i + 1}</span><button type="button" data-act="unimage" data-i="${i}" title="Tirar a imagem" aria-label="Tirar a imagem ${i + 1}">${ico("x")}</button></div>`)
      .join("");
    hooks.draft(!!input.value.trim() || st.images.length > 0);
    renderBar();
  }
  function addImageFile(file) {
    if (!file?.type?.startsWith("image/")) return false;
    if (st.model?.input && !st.model.input.includes("image")) {
      note("O modelo atual não aceita imagens. Troque de modelo para enviar esta.", "warn");
      return true;
    }
    const r = new FileReader();
    r.onload = () => {
      const [head, data] = String(r.result).split(",");
      st.images.push({ type: "image", data, mimeType: /data:([^;]+)/.exec(head)?.[1] ?? file.type });
      renderChips();
    };
    r.readAsDataURL(file);
    return true;
  }
  input.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    files.forEach(addImageFile);
  });
  root.addEventListener("dragover", (e) => {
    if ([...(e.dataTransfer?.items ?? [])].some((i) => i.type.startsWith("image/"))) {
      e.preventDefault();
      root.classList.add("dropping");
    }
  });
  root.addEventListener("dragleave", (e) => {
    if (!root.contains(e.relatedTarget)) root.classList.remove("dropping");
  });
  root.addEventListener("drop", (e) => {
    root.classList.remove("dropping");
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    files.forEach(addImageFile);
    input.focus();
  });

  // ---- comandos com barra
  // Nome, o que faz, quando usar e um exemplo. O menu mostra os dois últimos no comando selecionado.
  const BUILTIN = [
    ["model", "Trocar o modelo e o esforço", "A tarefa pede um modelo mais forte, mais rápido ou mais barato.", "/model"],
    ["thinking", "Trocar o esforço do raciocínio", "O problema é difícil e vale pensar mais, ou é simples e dá para ir mais rápido.", "/thinking high"],
    ["new", "Começar um chat novo neste projeto", "O assunto mudou e a conversa atual não ajuda no próximo pedido.", "/new"],
    ["resume", "Abrir outra conversa do projeto", "Você quer continuar algo que começou em outra conversa.", "/resume"],
    ["name", "Dar um nome a esta conversa", "Você vai voltar a esta conversa e quer achá-la fácil na lista.", "/name Menu de comandos"],
    ["compact", "Resumir a conversa para liberar contexto", "O contexto está enchendo, mas você quer seguir na mesma conversa. Dá para dizer o que preservar.", "/compact mantenha as decisões de design"],
    ["copy", "Copiar a última resposta", "Você quer colar a resposta em outro lugar.", "/copy"],
    ["export", "Exportar a conversa em HTML", "Você quer guardar ou mostrar a conversa fora do Estúdio.", "/export"],
    ["session", "Ver o uso de tokens da conversa", "Você quer saber quanto a conversa já consumiu.", "/session"],
    ["reload", "Reabrir o agente com os ajustes novos", "Você mudou skills, extensões ou instruções e quer usá-las nesta conversa.", "/reload"],
    ["login", "Entrar numa conta (abre o terminal)", "Falta entrar num provedor, ou o acesso expirou.", "/login"],
    ["settings", "Ajustes do Pi (abre o terminal)", "Você quer mudar uma preferência do agente que não aparece no chat.", "/settings"],
  ];
  // Atalhos do Estúdio (perfil/prompts), na ordem em que costumam entrar num trabalho.
  const STUDIO = [
    ["entrevista", "Fazer perguntas até fechar a ideia, antes de criar", "A ideia ainda está vaga ou tem muitas decisões em aberto. O agente pergunta, anota o combinado e espera seu ok.", "/entrevista um app para controlar meu estoque"],
    ["prove", "Mostrar que a mudança funciona, com antes e depois", "O agente disse que terminou e você quer ver a prova no produto rodando.", "/prove o login com senha errada"],
    ["revisar", "Revisar a mudança com agentes independentes", "A mudança é grande ou arriscada, antes de publicar. O agente corrige os problemas graves que confirmar.", "/revisar a tela de pagamento"],
    ["elegante", "Refazer a solução de um jeito mais limpo", "Funciona, mas ficou remendado depois de várias tentativas.", "/elegante o menu de comandos"],
    ["passagem", "Preparar a continuação em outra conversa", "A conversa ficou longa ou você vai parar por hoje. O agente salva o estado e devolve uma mensagem para colar.", "/passagem terminar os testes"],
    ["atualizar", "Atualizar os componentes do Estúdio", "Saiu versão nova de um componente. Só funciona no projeto do Estúdio Desktop.", "/atualizar codegraph"],
  ];
  const EXTENSIONS = [
    ["fast", "Ligar ou desligar o modo rápido", "Você tem pressa e aceita gastar mais. Só vale para modelos da OpenAI.", "/fast on"],
    ["mcp", "Gerenciar os servidores MCP (abre o terminal)", "Uma ferramenta externa pede login ou parou de responder.", "/mcp"],
  ];
  // Mexem só na barra do terminal: no chat não teriam efeito.
  const NO_EFFECT = new Set(["hud", "status", "header"]);
  // O agente já escolhe a skill pela tarefa; chamar pelo nome garante que ela entre.
  const SKILLS = [
    ["estudio", "Criar um produto completo a partir de uma ideia", "Projeto novo, do documento de design até o teste.", "um site para minha padaria"],
    ["ui", "Desenhar telas e a direção visual", "Uma tela nova, ou uma que precisa de outra cara.", "redesenhe a tela inicial"],
    ["make-interfaces-feel-better", "Polir os detalhes da interface", "A tela funciona, mas parece sem acabamento.", "melhore os botões e as animações"],
    ["ux-heuristics", "Avaliar se a tela é fácil de usar", "As pessoas se perdem, ou você quer uma revisão de usabilidade.", "avalie o cadastro"],
    ["design-everyday-things", "Descobrir por que algo confunde", "As pessoas erram sempre no mesmo ponto.", "por que ninguém acha o botão de salvar?"],
    ["qa", "Testar o produto como uma pessoa usaria", "Antes de entregar, ou para reproduzir um problema.", "teste o fluxo de compra"],
    ["codigo", "Escrever ou corrigir código com verificação", "Uma mudança de código em qualquer linguagem.", "corrija o erro ao salvar"],
    ["fundacoes", "Definir ou consertar a arquitetura", "Escolher as tecnologias, ou quando cada mudança quebra outra parte.", "organize onde os dados ficam salvos"],
    ["repositorio", "Preparar o GitHub e o README", "Você vai publicar o projeto ou melhorar a página dele.", "escreva o README"],
    ["javascript", "Trabalhar em JavaScript ou TypeScript", "O projeto usa Node, Vite, React ou parecido.", "atualize as dependências"],
    ["python", "Trabalhar em Python", "Scripts, automações e programas em Python.", "gere o executável"],
    ["rust", "Trabalhar em Rust e Tauri", "O projeto tem código Rust ou é um app Tauri.", "corrija os avisos do clippy"],
    ["cpp", "Trabalhar em C ou C++", "O projeto compila com MSVC ou CMake.", "corrija o erro de compilação"],
  ].map(([n, d, w, e]) => [`skill:${n}`, d, w, `/skill:${n} ${e}`]);
  const TERMINAL_ONLY = new Set(["login", "logout", "settings", "mcp", "trust", "hotkeys", "scoped-models", "llama", "share", "bug", "import", "changelog", "tree", "fork", "clone", "quit", "exit"]);
  const RUN_NOW = new Set(["model", "thinking", "new", "resume", "compact", "copy", "export", "session", "reload", "login", "settings"]);
  let slashSel = 0;
  const guide = ([name, desc, when, how]) => ({ name, desc, when, how });
  function slashItems() {
    const v = input.value;
    if (!/^\/[\w:.-]*$/.test(v)) return [];
    const word = v.slice(1).toLowerCase();
    const from = (source) => st.commands.filter((c) => c.source === source).map((c) => ({ name: c.name, desc: c.description ?? "" }));
    const has = new Set(st.commands.map((c) => c.name));
    // Só o que este perfil tem; um item sem guia aparece depois, com a descrição dele.
    const guided = (guides, source) => [...guides.map(guide).filter((c) => has.has(c.name)), ...from(source)];
    const groups = [
      ["Atalhos do Estúdio", guided(STUDIO, "prompt")],
      ["Conversa e ajustes", BUILTIN.map(guide)],
      ["Extensões", guided(EXTENSIONS, "extension").filter((c) => !NO_EFFECT.has(c.name))],
      ["Skills", guided(SKILLS, "skill")],
    ];
    const seen = new Set();
    return groups.flatMap(([group, list]) =>
      list
        .filter((c) => !seen.has(c.name) && seen.add(c.name) && (c.name.toLowerCase().startsWith(word) || c.name.toLowerCase().startsWith(`skill:${word}`)))
        .map((c) => ({ ...c, group })));
  }
  let slashList = [];
  function renderSlash() {
    slashList = slashItems();
    slashEl.hidden = !slashList.length;
    if (!slashList.length) {
      slashSel = 0;
      return;
    }
    slashSel = Math.min(slashSel, slashList.length - 1);
    slashEl.innerHTML = `<div class="cx-slash-list" role="listbox" aria-label="Comandos">${slashList
      .map((c, i) => `${c.group !== slashList[i - 1]?.group ? `<div class="cx-slash-group" role="presentation">${c.group}</div>` : ""}<div class="cx-slash-row" role="option" data-act="slash" data-i="${i}" data-name="${esc(c.name)}"><b>/${esc(c.name)}</b><span>${esc(oneLine(c.desc, 90))}</span></div>`)
      .join("")}</div><div class="cx-slash-help" aria-live="polite"></div>`;
    // Cabe entre o topo do chat e o campo; o resto rola.
    const room = q(".cx-editor").getBoundingClientRect().top - root.getBoundingClientRect().top - 20;
    slashEl.style.maxHeight = `${Math.max(120, Math.min(440, room))}px`;
    slashEl.classList.toggle("short", room < 230);
    markSlash(true);
  }
  // Troca só a marca e a explicação: a lista não é refeita e a rolagem fica onde está.
  function markSlash(scroll) {
    const c = slashList[slashSel];
    const box = slashEl.querySelector(".cx-slash-list");
    for (const row of box.querySelectorAll(".cx-slash-row")) {
      const on = +row.dataset.i === slashSel;
      row.classList.toggle("sel", on);
      row.setAttribute("aria-selected", on);
      if (on && scroll) {
        if (slashSel === 0) box.scrollTop = 0;
        else row.scrollIntoView({ block: "nearest" });
      }
    }
    const enter = RUN_NOW.has(c.name) ? "executa" : input.value === `/${c.name}` ? "envia" : "completa";
    slashEl.querySelector(".cx-slash-help").innerHTML =
      `<p>${c.when ? `<b>Quando usar</b> ${esc(c.when)}` : esc(oneLine(c.desc, 260))}</p>` +
      `<div><span class="ex">${c.how ? `<b>Exemplo</b> <code>${esc(c.how)}</code>` : ""}</span><span class="key"><kbd>Enter</kbd> ${enter}</span></div>`;
  }
  slashEl.addEventListener("pointermove", (e) => {
    const row = e.target.closest(".cx-slash-row");
    if (!row || +row.dataset.i === slashSel) return;
    slashSel = +row.dataset.i;
    markSlash(false);
  });
  function pickSlash(name) {
    input.value = `/${name} `;
    slashSel = 0;
    onInput();
    input.focus();
  }

  async function runBuiltin(text) {
    const [, cmd, rest = ""] = /^\/([\w:.-]+)\s*([\s\S]*)$/.exec(text) ?? [];
    const arg = rest.trim();
    if (!cmd) return false;
    if (TERMINAL_ONLY.has(cmd)) {
      note(`/${cmd} só existe no terminal.`, "info", { label: "Abrir no terminal", act: () => hooks.toTerminal() });
      return true;
    }
    switch (cmd) {
      case "model":
        if (arg.includes("/")) {
          const [provider, ...id] = arg.split("/");
          await act(async () => {
            st.model = await request("set_model", { provider, modelId: id.join("/") });
            renderBar();
          });
        } else openPicker(arg);
        return true;
      case "thinking":
        if (arg) await setLevel(arg);
        else openPicker("");
        return true;
      case "new":
        hooks.newChat();
        return true;
      case "resume":
        hooks.openChats();
        return true;
      case "name":
        if (!arg) {
          note("Escreva o nome depois de /name.", "warn");
          return true;
        }
        await act(async () => {
          await request("set_session_name", { name: arg });
          st.name = arg;
          hooks.titleChanged();
          renderPlaceholder();
        });
        return true;
      case "compact":
        st.activity = "Compactando a conversa";
        st.working = true;
        st.workStart = Date.now();
        hooks.state("working");
        renderBar();
        schedule();
        await act(() => request("compact", arg ? { customInstructions: arg } : {}));
        if (st.working && !st.streaming) settle(false);
        return true;
      case "copy": {
        const r = await request("get_last_assistant_text").catch(() => null);
        if (r?.text) {
          await navigator.clipboard.writeText(r.text).catch(() => {});
          note("A última resposta foi copiada.");
        } else note("Ainda não há resposta para copiar.", "warn");
        return true;
      }
      case "export":
        await act(async () => note(`Conversa exportada: ${(await request("export_html", {})).path}`));
        return true;
      case "session": {
        const s = await request("get_session_stats").catch(() => null);
        if (s) note(`${s.userMessages} mensagens suas, ${s.toolCalls} ferramentas, ${compact(s.tokens?.total)} tokens${s.cost ? ` · US$ ${s.cost.toFixed(2)}` : ""}.`);
        return true;
      }
      case "reload":
        hooks.restart();
        return true;
      default:
        return false;
    }
  }
  async function act(fn) {
    try {
      await fn();
    } catch (e) {
      note(String(e?.message ?? e), "error");
    }
  }

  async function submit(mode = "steer", checked = false) {
    const text = input.value.replace(/\s+$/, "");
    const images = st.images;
    if (!text.trim() && !images.length) return;
    if (st.holding) return; // a primeira mensagem está esperando a cópia do projeto
    if (!st.ready) return note("O agente ainda está abrindo.", "warn");
    if (text.startsWith("/") && !images.length) {
      const name = /^\/([\w:.-]+)/.exec(text)?.[1];
      if (name && (BUILTIN.some(([n]) => n === name) || TERMINAL_ONLY.has(name))) {
        clearInput();
        await runBuiltin(text);
        return;
      }
    }
    // Antes da primeira mensagem, a aba decide se a conversa precisa de uma cópia (docs/COPIAS.md).
    // O texto fica no campo até lá: se a cópia não abrir, nada se perde.
    if (!checked && !st.working && !hasUserMessage()) {
      st.holding = true;
      let go = false;
      try {
        go = await hooks.firstMessage();
      } finally {
        st.holding = false;
      }
      if (go && !disposed) await submit(mode, true);
      return;
    }
    clearInput();
    st.histAt = -1;
    const body = { message: text, ...(images.length ? { images } : {}) };
    try {
      if (st.working) {
        const r = await request("prompt", { ...body, streamingBehavior: mode === "follow" ? "followUp" : "steer" });
        if (r.disposition === "handled") refreshState();
      } else {
        st.pendingUser = { text, images };
        schedule(true);
        const r = await request("prompt", body);
        if (r.disposition === "handled") {
          st.pendingUser = null;
          schedule();
          refreshState();
        }
      }
    } catch (e) {
      st.pendingUser = null;
      input.value = text;
      st.images = images;
      renderChips();
      onInput();
      note(String(e?.message ?? e), "error");
      schedule();
    }
  }
  const hasUserMessage = () => !!st.pendingUser || st.entries.some((e) => e.message?.role === "user");
  function clearInput() {
    input.value = "";
    st.images = [];
    renderChips();
    onInput();
  }
  async function stop() {
    // Esc: a fila volta para o campo e a resposta para.
    try {
      const r = await request("clear_queue");
      const back = [...(r.steering ?? []), ...(r.followUp ?? [])].join("\n\n");
      if (back) {
        input.value = input.value ? `${back}\n\n${input.value}` : back;
        onInput();
      }
    } catch {
      /* sem fila */
    }
    tell({ type: "abort" });
  }

  input.addEventListener("keydown", (e) => {
    if (!slashEl.hidden) {
      const list = slashList;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        slashSel = (slashSel + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
        markSlash(true);
        return;
      }
      const pick = list[slashSel];
      // Enter num comando que não pede nada executa na hora; Tab (ou um comando com argumento) só completa.
      if (e.key === "Enter" && !e.shiftKey && pick && RUN_NOW.has(pick.name)) {
        e.preventDefault();
        input.value = `/${pick.name}`;
        slashSel = 0;
        submit("steer");
        return;
      }
      if ((e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) && pick && input.value.trim() !== `/${pick.name}`) {
        e.preventDefault();
        pickSlash(pick.name);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        input.value = "";
        onInput();
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit(e.altKey ? "follow" : "steer");
      return;
    }
    if (e.key === "Escape" && st.working) {
      e.preventDefault();
      e.stopPropagation();
      stop();
      return;
    }
    if (e.key === "ArrowUp" && !input.value && st.history.length) {
      e.preventDefault();
      st.histAt = st.histAt < 0 ? st.history.length - 1 : Math.max(0, st.histAt - 1);
      input.value = st.history[st.histAt];
      onInput();
      return;
    }
    if (e.key === "ArrowDown" && st.histAt >= 0 && !input.value.includes("\n")) {
      e.preventDefault();
      st.histAt++;
      input.value = st.histAt < st.history.length ? st.history[st.histAt] : "";
      if (st.histAt >= st.history.length) st.histAt = -1;
      onInput();
      return;
    }
    if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "m") {
      e.preventDefault();
      openPicker("");
    }
  });

  // ---- avisos
  function note(text, tone = "info", action) {
    const el = document.createElement("div");
    el.className = `cx-note ${tone}`;
    el.innerHTML = `<span>${esc(text)}</span>`;
    if (action) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = action.label;
      b.addEventListener("click", () => {
        el.remove();
        action.act();
      });
      el.appendChild(b);
    }
    const x = document.createElement("button");
    x.type = "button";
    x.className = "x";
    x.title = "Fechar";
    x.setAttribute("aria-label", "Fechar o aviso");
    x.innerHTML = ico("x");
    x.addEventListener("click", () => el.remove());
    el.appendChild(x);
    const box = q(".cx-notes");
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    if (!action) setTimeout(() => el.remove(), tone === "error" ? 12000 : 6000);
  }

  // Aviso que fica até a primeira mensagem seguir (null tira).
  function hold(text) {
    q(".cx-note.hold")?.remove();
    if (!text) return;
    const el = document.createElement("div");
    el.className = "cx-note hold";
    el.innerHTML = `<i aria-hidden="true"></i><span>${esc(text)}</span>`;
    q(".cx-notes").appendChild(el);
  }

  // ---- perguntas e diálogos do Pi
  const statusTexts = {};
  function uiRequest(m) {
    switch (m.method) {
      case "select":
      case "confirm":
      case "input":
      case "editor": {
        let d = { id: m.id, method: m.method, title: m.title ?? "", options: m.options ?? [], message: m.message ?? "", placeholder: m.placeholder ?? "", sel: 0, text: m.prefill ?? "" };
        if (m.method === "input" && m.title === QUESTION_MARK) {
          try {
            const p = JSON.parse(m.placeholder);
            d = { id: m.id, method: "questions", toolCallId: p.id, questions: p.questions ?? [], cur: 0, sel: 0, answers: new Map(), other: new Map() };
          } catch {
            /* um input comum */
          }
        }
        st.dialogs.push(d);
        blocked();
        schedule();
        return;
      }
      case "notify":
        note(m.message ?? "", m.notifyType === "error" ? "error" : m.notifyType === "warning" ? "warn" : "info");
        return;
      case "setStatus":
        if (m.statusText == null) delete statusTexts[m.statusKey];
        else statusTexts[m.statusKey] = m.statusText;
        setHtml(q(".cx-extras"), Object.values(statusTexts).map((t) => `<span class="cx-fact">${esc(oneLine(t, 40))}</span>`).join(""));
        return;
      case "set_editor_text":
        input.value = m.text ?? "";
        onInput();
        input.focus();
        return;
      default:
        return; // setWidget (o plano já está no painel) e setTitle
    }
  }
  function blocked() {
    const d = st.dialogs[0];
    if (!d) return hooks.state(st.working ? "working" : "idle");
    const kind = d.method === "confirm" ? "permission" : "question";
    const msg = d.method === "questions" ? d.questions[0]?.prompt : d.title;
    hooks.state("blocked", kind, oneLine(msg, 160));
  }
  function dropDialogs(pred) {
    const before = st.dialogs.length;
    st.dialogs = st.dialogs.filter((d) => !pred(d));
    if (st.dialogs.length !== before) {
      if (st.working || st.dialogs.length) blocked();
      schedule();
    }
  }
  function answer(d, value) {
    tell({ type: "extension_ui_response", id: d.id, ...value });
    st.dialogs = st.dialogs.filter((x) => x !== d);
    blocked();
    schedule();
    requestAnimationFrame(() => input.focus());
  }
  let dialogKey = "";
  function renderDialog() {
    const d = st.dialogs[0];
    editor.classList.toggle("folded", !!d);
    // Como no Tern: a pílula mostra o título da conversa (o nome dado, senão a primeira mensagem).
    setText(q(".cx-fold-caption"), d ? st.name || oneLine(st.history[0] ?? "", 120) || "Responda acima para o agente continuar" : "");
    if (!d) {
      if (!dialogEl.hidden) {
        dialogEl.hidden = true;
        dialogEl.innerHTML = "";
        dialogKey = "";
      }
      return;
    }
    const html = dialogHtml(d);
    const key = `${d.id}|${html}`;
    if (key === dialogKey) return;
    const focusKey = dialogEl.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    const caret = document.activeElement?.selectionStart;
    const wasHidden = dialogEl.hidden;
    dialogKey = key;
    dialogEl.hidden = false;
    dialogEl.innerHTML = html;
    if (wasHidden) {
      dialogEl.classList.remove("rise");
      void dialogEl.offsetWidth;
      dialogEl.classList.add("rise");
    }
    const f = (focusKey && dialogEl.querySelector(`[data-focus="${focusKey}"]`)) || dialogEl.querySelector("[data-autofocus]") || dialogEl.querySelector(".cx-sheet");
    f?.focus();
    if (f?.setSelectionRange && caret != null) f.setSelectionRange(caret, caret);
  }
  function optRows(options, sel, chosen, qi) {
    return options
      .map((o, i) => {
        const label = typeof o === "string" ? o : o.label;
        const desc = typeof o === "string" ? "" : (o.description ?? "");
        const rec = /\((recomendad[oa]|recommended)\)/i.test(label);
        const clean = label.replace(/\s*\((recomendad[oa]|recommended)\)\s*/i, " ").trim();
        return `<div class="cx-opt${i === sel ? " sel" : ""}${chosen === i ? " on" : ""}" role="radio" aria-checked="${chosen === i}" data-act="opt" data-i="${i}" data-q="${qi}"><span class="mark"></span><span class="lb">${esc(clean)}</span>${rec ? '<span class="rec">Recomendada</span>' : ""}${desc ? `<span class="dt">${esc(desc)}</span>` : ""}</div>`;
      })
      .join("");
  }
  // Como no Tern: as opções, "Escrever outra coisa" e um campo de nota sempre à vista. A nota
  // vale sozinha (outra resposta) ou junto da opção escolhida.
  function answered(d, qid) {
    return d.answers.get(qid)?.index != null || !!(d.other.get(qid) ?? "").trim();
  }
  function payload(d, x) {
    const a = d.answers.get(x.id);
    const note = x.allowOther !== false ? (d.other.get(x.id) ?? "").trim() : "";
    if (!note) return a?.index != null ? { id: x.id, index: a.index } : { id: x.id };
    if (a?.index == null) return { id: x.id, text: note };
    const o = x.options[a.index - 1];
    return { id: x.id, text: `${typeof o === "string" ? o : o?.label}. Nota: ${note}` };
  }
  function dialogHtml(d) {
    const btn = (actName, label, tone = "", extra = "") => `<button type="button" class="cx-btn${tone ? ` ${tone}` : ""}" data-act="${actName}" ${extra}>${esc(label)}</button>`;
    if (d.method === "questions") {
      const qs = d.questions;
      const cur = qs[d.cur];
      const ans = d.answers.get(cur.id);
      const otherIdx = cur.options.length;
      const tabs =
        qs.length > 1
          ? `<div class="cx-qtabs" role="tablist">${qs
              .map((x, i) => `<button type="button" role="tab" class="${i === d.cur ? "on" : ""}" data-act="qtab" data-i="${i}" aria-selected="${i === d.cur}">${answered(d, x.id) ? ico("check", "ico ok") : ""}${esc(x.label || `P${i + 1}`)}</button>`)
              .join("")}</div>`
          : "";
      const chosen = ans?.index != null ? ans.index - 1 : ans?.other ? otherIdx : -1;
      let rows = optRows(cur.options, d.sel, chosen, d.cur);
      let note = "";
      if (cur.allowOther !== false) {
        const on = chosen === otherIdx;
        rows += `<div class="cx-opt other${d.sel === otherIdx ? " sel" : ""}${on ? " on" : ""}" role="radio" aria-checked="${on}" data-act="opt" data-i="${otherIdx}" data-q="${d.cur}"><span class="mark"></span><span class="lb">Escrever outra coisa</span><span class="dt">Dê outra resposta no campo de nota.</span></div>`;
        note = `<label class="cx-note-field"><span>Resposta adicional ou nota</span><input type="text" data-focus="other" ${on ? "data-autofocus" : ""} placeholder="Digite sua resposta" value="${esc(d.other.get(cur.id) ?? "")}"></label>`;
      }
      const last = d.cur === qs.length - 1;
      const decline = cur.allowOther !== false ? btn("ddecline", "Recusar", "", 'title="Dizer ao agente que você prefere não responder"') : "";
      return `<div class="cx-sheet" tabindex="-1" data-focus="sheet" ${chosen === otherIdx ? "" : "data-autofocus"}>${tabs}<div class="cx-sheet-body"><div class="cx-q">${mdHtml(cur.prompt)}</div><div class="cx-opts" role="radiogroup" aria-label="Opções (↑↓ escolhe, 1 a 9 marca)">${rows}</div>${note}</div>
        <div class="cx-actions">${d.warn ? `<span class="hint warn" role="alert">${esc(d.warn)}</span>` : ""}${decline}${btn("dcancel", "Cancelar", "", 'title="Fechar sem responder (Esc)"')}${btn(last ? "dsubmit" : "dnext", last ? "Enviar" : "Próxima", "accent", `title="${last ? "Enviar" : "Ir para a próxima pergunta"} (Enter)"`)}</div></div>`;
    }
    if (d.method === "select")
      return `<div class="cx-sheet" tabindex="-1" data-autofocus><div class="cx-sheet-body"><div class="cx-q">${mdHtml(d.title)}</div><div class="cx-opts" role="radiogroup">${optRows(d.options, d.sel, -1, 0)}</div></div><div class="cx-actions"><span class="hint">↑↓ escolhe · Enter confirma · Esc cancela</span>${btn("dcancel", "Cancelar")}</div></div>`;
    if (d.method === "confirm")
      return `<div class="cx-sheet" tabindex="-1"><div class="cx-sheet-body"><div class="cx-q">${mdHtml(d.title)}</div>${d.message ? `<div class="cx-msg">${mdHtml(d.message)}</div>` : ""}</div><div class="cx-actions"><span class="hint">Esc recusa</span>${btn("dno", "Não")}${btn("dyes", "Sim", "accent", "data-autofocus")}</div></div>`;
    const area = d.method === "editor" ? `<textarea data-focus="field" data-autofocus rows="6">${esc(d.text)}</textarea>` : `<input type="text" data-focus="field" data-autofocus placeholder="${esc(d.placeholder)}" value="${esc(d.text)}">`;
    return `<div class="cx-sheet" tabindex="-1"><div class="cx-sheet-body"><div class="cx-q">${mdHtml(d.title)}</div><div class="cx-field">${area}</div></div><div class="cx-actions"><span class="hint">${d.method === "editor" ? "Ctrl+Enter envia" : "Enter envia"} · Esc cancela</span>${btn("dcancel", "Cancelar")}${btn("dsend", "Enviar", "accent")}</div></div>`;
  }
  function chooseOpt(d, i) {
    if (d.method === "select") return answer(d, { value: d.options[i] });
    const cur = d.questions[d.cur];
    d.sel = i;
    d.warn = "";
    if (i === cur.options.length) {
      d.answers.set(cur.id, { other: true });
      schedule();
      requestAnimationFrame(() => dialogEl.querySelector('[data-focus="other"]')?.focus());
      return;
    }
    d.answers.set(cur.id, { index: i + 1 });
    d.warn = "";
    schedule();
  }
  function submitQuestions(d) {
    const missing = d.questions.findIndex((x) => !answered(d, x.id));
    if (missing >= 0) {
      // Enviar fica sempre azul, como no Tern; sem resposta, leva à pergunta que falta.
      d.cur = missing;
      d.warn = "Escolha uma opção ou escreva uma nota.";
      schedule();
      return;
    }
    answer(d, { value: JSON.stringify(d.questions.map((x) => payload(d, x))) });
  }
  function nextQuestion(d) {
    if (!answered(d, d.questions[d.cur].id)) return submitQuestions(d);
    if (d.cur === d.questions.length - 1) return submitQuestions(d);
    d.cur++;
    d.sel = 0;
    schedule();
  }
  dialogEl.addEventListener("input", (e) => {
    const d = st.dialogs[0];
    if (!d) return;
    if (d.method === "questions" && e.target.dataset.focus === "other") {
      const cur = d.questions[d.cur];
      d.other.set(cur.id, e.target.value);
      d.warn = "";
      schedule();
    } else if (e.target.dataset.focus === "field") d.text = e.target.value;
  });
  dialogEl.addEventListener("keydown", (e) => {
    const d = st.dialogs[0];
    if (!d) return;
    const inField = e.target.matches("input, textarea");
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return d.method === "confirm" ? answer(d, { confirmed: false }) : answer(d, { cancelled: true });
    }
    if (d.method === "questions" || d.method === "select") {
      const n = d.method === "select" ? d.options.length : d.questions[d.cur].options.length + (d.questions[d.cur].allowOther !== false ? 1 : 0);
      if (!inField && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        d.sel = (d.sel + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
        schedule();
        return;
      }
      if (!inField && /^[1-9]$/.test(e.key) && +e.key <= n) {
        e.preventDefault();
        chooseOpt(d, +e.key - 1);
        return;
      }
      if (!inField && e.key === " ") {
        e.preventDefault();
        chooseOpt(d, d.sel);
        return;
      }
      if (e.key === "Tab" && d.method === "questions" && d.questions.length > 1) {
        e.preventDefault();
        d.cur = (d.cur + (e.shiftKey ? -1 : 1) + d.questions.length) % d.questions.length;
        d.sel = 0;
        schedule();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (d.method === "select") return answer(d, { value: d.options[d.sel] });
        const cur = d.questions[d.cur];
        if (!inField && !d.answers.has(cur.id)) {
          chooseOpt(d, d.sel);
          if (d.sel === cur.options.length) return; // "outra coisa": primeiro escrever
        }
        nextQuestion(d);
        return;
      }
    }
    if (d.method === "input" && e.key === "Enter") {
      e.preventDefault();
      answer(d, { value: d.text });
    }
    if (d.method === "confirm" && e.key === "Enter") {
      e.preventDefault();
      answer(d, { confirmed: !e.target.closest('[data-act="dno"]') });
    }
    if (d.method === "editor" && e.key === "Enter" && e.ctrlKey) {
      e.preventDefault();
      answer(d, { value: d.text });
    }
  });

  // ---- seletor de modelo e esforço
  const pk = { open: false, query: "", sel: 0, rows: [] };
  async function openPicker(query = "") {
    pk.open = true;
    pk.query = query;
    pk.sel = 0;
    picker.hidden = false;
    picker.classList.remove("closing");
    renderPicker(true);
    if (!st.models) {
      try {
        st.models = (await request("get_available_models")).models ?? [];
      } catch (e) {
        st.models = [];
        note(String(e?.message ?? e), "error");
      }
      const curIdx = (st.models ?? []).findIndex((m) => m.id === st.model?.id && m.provider === st.model?.provider);
      if (curIdx >= 0 && !pk.query) pk.sel = curIdx;
      renderPicker();
    }
  }
  function closePicker() {
    if (!pk.open) return;
    pk.open = false;
    if (!reduced()) {
      picker.classList.add("closing");
      setTimeout(() => {
        picker.classList.remove("closing");
        if (!pk.open) picker.hidden = true;
      }, 130);
    } else picker.hidden = true;
    input.focus();
  }
  function pickerRows() {
    const qy = pk.query.trim().toLowerCase();
    const list = (st.models ?? []).filter((m) => !qy || `${m.name} ${m.id} ${m.provider}`.toLowerCase().includes(qy));
    const groups = new Map();
    for (const m of list) {
      if (!groups.has(m.provider)) groups.set(m.provider, []);
      groups.get(m.provider).push(m);
    }
    const rows = [];
    for (const [prov, ms] of groups) {
      rows.push({ grp: prov, count: ms.length });
      for (const m of ms) rows.push({ m });
    }
    return rows;
  }
  function renderPicker(first = false) {
    if (!pk.open) return;
    const rows = pickerRows();
    pk.rows = rows.filter((r) => r.m);
    pk.sel = Math.min(pk.sel, Math.max(0, pk.rows.length - 1));
    const cur = st.model;
    let n = -1;
    const rowsHtml = !st.models
      ? '<div class="pk-empty">Carregando os modelos…</div>'
      : rows.length
        ? rows
            .map((r) => {
              if (r.grp) return `<div class="pk-row grp"><span class="pk-gl">${esc(r.grp)}</span><span class="pk-gc">${r.count}</span></div>`;
              n++;
              const isCur = cur && r.m.id === cur.id && r.m.provider === cur.provider;
              return `<div class="pk-row${n === pk.sel ? " sel" : ""}" role="option" aria-selected="${n === pk.sel}" data-act="pk" data-n="${n}"><span class="pk-lead">${ico(r.m.reasoning ? "brain" : "model")}</span><span class="pk-label">${esc(r.m.name ?? r.m.id)}</span><span class="pk-detail">${esc(r.m.id)}</span><span class="pk-sp"></span>${r.m.input?.includes("image") ? `<span class="pk-fact" title="Aceita imagens">${ico("image")}</span>` : ""}<span class="pk-fact">${esc(r.m.contextWindow ? compact(r.m.contextWindow) : "")}</span><span class="pk-cur">${isCur ? ico("check") : ""}</span></div>`;
            })
            .join("")
        : '<div class="pk-empty">Nenhum modelo encontrado.</div>';
    const lv = st.levels;
    const li = Math.max(0, lv.indexOf(st.thinking));
    const heat = lv.length > 1 ? Math.round((li / (lv.length - 1)) * 5) : 0;
    const level =
      lv.length > 1 && st.model?.reasoning !== false
        ? `<div class="pk-level" data-heat="${heat}"><span class="pk-lv-l">${ico("brain")}</span><span class="pk-lv-t">Esforço</span><div class="pk-lv-track" title="← → troca o esforço"><div class="pk-lv-glow" style="width:calc(26px + (100% - 26px) * ${li / (lv.length - 1)})"></div><div class="pk-lv-fill" style="width:calc(26px + (100% - 26px) * ${li / (lv.length - 1)})"></div>${lv
            .map((l, i) => `<i class="pk-lv-tick${i <= li ? " lit" : ""}" style="left:calc(13px + (100% - 26px) * ${i / (lv.length - 1)})"></i>`)
            .join("")}<span class="pk-lv-chip">${effortRing(st.thinking, lv)}<span class="pk-lv-name">${esc(st.thinking ?? "")}</span></span></div></div>`
        : "";
    const focused = document.activeElement?.classList.contains("pk-search");
    const caret = focused ? document.activeElement.selectionStart : null;
    picker.innerHTML = `<div class="pk-dim" data-act="pk-close"></div><div class="pk-sheet${first ? " rise" : ""}" role="dialog" aria-label="Modelo e esforço"><div class="pk-head">${ico("search", "ico pk-ic")}<input class="pk-search" placeholder="Buscar modelos" value="${esc(pk.query)}" aria-label="Buscar modelos"></div><div class="pk-list" role="listbox">${rowsHtml}</div>${level}</div>`;
    const s = picker.querySelector(".pk-search");
    s.focus();
    const at = caret ?? s.value.length;
    s.setSelectionRange(at, at);
    placePicker();
    // Rola só a lista: scrollIntoView rolaria também o painel, que não tem barra.
    const list = picker.querySelector(".pk-list");
    const row = picker.querySelector(".pk-row.sel");
    if (list && row) {
      const top = row.offsetTop - list.offsetTop;
      if (top < list.scrollTop + 30) list.scrollTop = Math.max(0, top - 30);
      else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + row.offsetHeight - list.clientHeight + 8;
    }
  }
  function placePicker() {
    const sheet = picker.querySelector(".pk-sheet");
    if (!sheet) return;
    const pr = root.getBoundingClientRect();
    const er = editor.getBoundingClientRect();
    sheet.style.left = `${er.left - pr.left}px`;
    sheet.style.bottom = `${pr.bottom - er.top + 8}px`;
    sheet.style.width = `${Math.min(560, er.width)}px`;
    sheet.style.height = `${Math.max(180, Math.min(420, er.top - pr.top - 24))}px`;
  }
  async function chooseModel(m) {
    closePicker();
    await act(async () => {
      st.model = await request("set_model", { provider: m.provider, modelId: m.id });
      const l = await request("get_available_thinking_levels").catch(() => null);
      if (l) st.levels = l.levels ?? [];
      await refreshState();
      refreshStats();
    });
    renderBar();
  }
  async function setLevel(level) {
    if (!level) return;
    await act(async () => {
      await request("set_thinking_level", { level });
      st.thinking = level;
    });
    renderBar();
    renderPicker();
  }
  function stepLevel(dir, wrap = false) {
    const lv = st.levels;
    if (lv.length < 2) return;
    const i = Math.max(0, lv.indexOf(st.thinking));
    const next = wrap ? (i + dir + lv.length) % lv.length : Math.min(lv.length - 1, Math.max(0, i + dir));
    if (next !== i) setLevel(lv[next]);
  }
  picker.addEventListener("input", (e) => {
    if (!e.target.classList.contains("pk-search")) return;
    pk.query = e.target.value;
    pk.sel = 0;
    renderPicker();
  });
  picker.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closePicker();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!pk.rows.length) return;
      pk.sel = (pk.sel + (e.key === "ArrowDown" ? 1 : -1) + pk.rows.length) % pk.rows.length;
      renderPicker();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const r = pk.rows[pk.sel];
      if (r) chooseModel(r.m);
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && (e.altKey || !pk.query)) {
      e.preventDefault();
      stepLevel(e.key === "ArrowRight" ? 1 : -1);
    }
  });
  picker.addEventListener("pointerdown", (e) => {
    const track = e.target.closest(".pk-lv-track");
    if (!track) return;
    const lv = st.levels;
    const before = st.thinking;
    const pick = (x) => {
      const r = track.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (x - r.left - 13) / (r.width - 26)));
      return lv[Math.round(f * (lv.length - 1))];
    };
    e.preventDefault();
    track.setPointerCapture(e.pointerId);
    st.thinking = pick(e.clientX);
    renderPicker();
    const live = picker.querySelector(".pk-lv-track");
    const move = (ev) => {
      const l = pick(ev.clientX);
      if (l !== st.thinking) {
        st.thinking = l;
        renderPicker();
      }
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const l = pick(ev.clientX);
      st.thinking = before;
      setLevel(l);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    void live;
  });

  // ---- cliques
  root.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-href]");
    if (link) {
      e.preventDefault();
      hooks.openUrl(link.dataset.href);
      return;
    }
    const t = e.target.closest("[data-act]");
    if (!t || !root.contains(t)) return;
    const d = st.dialogs[0];
    switch (t.dataset.act) {
      case "send":
        submit("steer");
        break;
      case "stop":
        stop();
        break;
      case "picker":
        if (e.target.closest(".cx-effort")) stepLevel(1, true);
        else openPicker("");
        break;
      case "access":
        hooks.openAccess();
        break;
      case "bottom":
        scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduced() ? "auto" : "smooth" });
        break;
      case "older":
        st.shown += MAX_TURNS;
        schedule();
        break;
      case "fold": {
        const idx = +t.dataset.turn;
        st.folds.set(idx, !t.closest(".cx-work")?.classList.contains("open"));
        schedule();
        break;
      }
      case "line": {
        const id = t.dataset.id;
        const shown = t.getAttribute("aria-expanded") === "true";
        if (shown) {
          st.open.delete(id);
          st.closed.add(id);
        } else {
          st.closed.delete(id);
          st.open.add(id);
        }
        schedule();
        break;
      }
      case "job": {
        const id = t.dataset.id;
        st.open.add(id);
        schedule();
        requestAnimationFrame(() => {
          meant();
          const el = main.querySelector(`[data-id="${CSS.escape(id)}"]`);
          if (el) scroller.scrollTo({ top: el.offsetTop - scroller.clientHeight / 3, behavior: reduced() ? "auto" : "smooth" });
        });
        break;
      }
      case "expand": {
        const id = t.dataset.id;
        if (st.expanded.has(id)) st.expanded.delete(id);
        else st.expanded.add(id);
        schedule();
        break;
      }
      case "copy-code": {
        const pre = t.closest(".code")?.querySelector("pre");
        if (pre) navigator.clipboard.writeText(pre.innerText).then(() => flash(t, "Copiado"), () => {});
        break;
      }
      case "copy-user": {
        const text = t.closest(".cx-user")?._data;
        if (text) navigator.clipboard.writeText(text).then(() => flash(t), () => {});
        break;
      }
      case "edit-user": {
        const text = t.closest(".cx-user")?._data;
        if (text) {
          input.value = text;
          onInput();
          input.focus();
        }
        break;
      }
      case "unimage":
        st.images.splice(+t.dataset.i, 1);
        renderChips();
        break;
      case "slash":
        pickSlash(t.dataset.name);
        break;
      case "opt":
        if (d) {
          chooseOpt(d, +t.dataset.i);
          if (e.detail === 2 && d.method === "questions") nextQuestion(d);
        }
        break;
      case "qtab":
        if (d) {
          d.cur = +t.dataset.i;
          d.sel = 0;
          schedule();
        }
        break;
      case "dcancel":
        if (d) answer(d, { cancelled: true });
        break;
      case "ddecline":
        // Recusar: o agente recebe "prefiro não responder" em cada pergunta e segue.
        if (d) answer(d, { value: JSON.stringify(d.questions.map((x) => ({ id: x.id, text: "Prefiro não responder." }))) });
        break;
      case "dnext":
        if (d) nextQuestion(d);
        break;
      case "dsubmit":
        if (d) submitQuestions(d);
        break;
      case "dyes":
        if (d) answer(d, { confirmed: true });
        break;
      case "dno":
        if (d) answer(d, { confirmed: false });
        break;
      case "dsend":
        if (d) answer(d, { value: d.text });
        break;
      case "pk-close":
        closePicker();
        break;
      case "pk": {
        const r = pk.rows[+t.dataset.n];
        if (r) chooseModel(r.m);
        break;
      }
      case "fail-terminal":
        hooks.toTerminal();
        break;
      case "fail-retry":
        hooks.restart();
        break;
    }
  });
  root.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches?.('[role="button"][data-act]')) {
      e.preventDefault();
      e.target.click();
      return;
    }
    // Esc para a resposta com o foco em qualquer ponto do chat (o cartão e o seletor tratam o deles antes).
    if (e.key === "Escape" && !e.defaultPrevented && st.working && !dialogEl.contains(e.target) && !picker.contains(e.target)) {
      e.preventDefault();
      stop();
    }
  });
  function flash(btn, text) {
    btn.classList.add("done");
    const span = btn.querySelector("span");
    const was = span?.textContent;
    if (span && text) span.textContent = text;
    setTimeout(() => {
      btn.classList.remove("done");
      if (span && was != null) span.textContent = was;
    }, 1200);
  }

  // ---- rolagem, marcas e fim
  const rail = q(".cx-rail"), thumb = q(".cx-thumb"), marks = q(".cx-marks"), back = q(".cx-back");
  let railTimer = 0;
  function updateScroll() {
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    const far = scrollHeight - scrollTop - clientHeight;
    root.classList.toggle("scrolled", far > 48);
    back.classList.toggle("on", far > 240);
    const has = scrollHeight > clientHeight + 4;
    rail.classList.toggle("has", has);
    if (!has) return;
    const h = rail.clientHeight;
    const th = Math.max(24, (clientHeight / scrollHeight) * h);
    thumb.style.height = `${th}px`;
    thumb.style.transform = `translateY(${(scrollTop / Math.max(1, scrollHeight - clientHeight)) * (h - th)}px)`;
    const users = [...main.querySelectorAll('[data-mark="1"]')];
    const key = `${users.map((u) => u.offsetTop).join(",")}|${scrollHeight}|${h}`;
    if (marks._k !== key) {
      marks._k = key;
      marks.innerHTML = users.map((u, i) => `<i style="top:${((u.offsetTop / scrollHeight) * h).toFixed(1)}px" data-i="${i}"></i>`).join("");
    }
    const reading = users.findLastIndex((u) => u.offsetTop <= scrollTop + clientHeight * 0.4);
    marks.querySelectorAll("i").forEach((m, i) => m.classList.toggle("lit", i === reading));
  }
  scroller.addEventListener(
    "scroll",
    () => {
      // Chegar ao fim volta a acompanhar; sair dele só conta quando foi a pessoa que rolou
      // (uma janela que encolhe, some ou volta também dispara rolagem, e isso não é intenção).
      if (scroller.clientHeight) {
        const end = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48;
        if (end) following = true;
        else if (performance.now() - intent < 600) following = false;
      }
      updateScroll();
      rail.classList.add("on");
      clearTimeout(railTimer);
      railTimer = setTimeout(() => rail.classList.remove("on"), 900);
    },
    { passive: true },
  );
  let intent = -Infinity;
  const meant = () => (intent = performance.now());
  for (const ev of ["wheel", "touchmove"]) root.addEventListener(ev, meant, { passive: true });
  for (const ev of ["keydown", "pointerdown"]) scroller.addEventListener(ev, meant, { passive: true });
  rail.addEventListener("pointermove", (e) => e.buttons && meant(), { passive: true });
  rail.addEventListener("pointerdown", (e) => {
    meant();
    const mark = e.target.closest(".cx-marks i");
    if (mark) {
      const u = main.querySelectorAll('[data-mark="1"]')[+mark.dataset.i];
      if (u) scroller.scrollTo({ top: u.offsetTop - 24, behavior: reduced() ? "auto" : "smooth" });
      return;
    }
    e.preventDefault();
    rail.setPointerCapture(e.pointerId);
    rail.classList.add("drag");
    const r = rail.getBoundingClientRect();
    const th = thumb.offsetHeight;
    const go = (y) => {
      const f = Math.min(1, Math.max(0, (y - r.top - th / 2) / (r.height - th)));
      scroller.scrollTop = f * (scroller.scrollHeight - scroller.clientHeight);
    };
    go(e.clientY);
    const move = (ev) => go(ev.clientY);
    const up = () => {
      rail.classList.remove("drag");
      rail.removeEventListener("pointermove", move);
      rail.removeEventListener("pointerup", up);
    };
    rail.addEventListener("pointermove", move);
    rail.addEventListener("pointerup", up);
  });
  // O painel não rola: só a conversa (um foco ou scrollIntoView não pode deslocá-lo).
  root.addEventListener("scroll", () => {
    if (root.scrollTop || root.scrollLeft) root.scrollTop = root.scrollLeft = 0;
  });
  const ro = new ResizeObserver(() => {
    const h = dock.offsetHeight;
    root.style.setProperty("--dock-h", `${h}px`);
    spacer.style.height = `${h + 8}px`;
    if (pk.open) placePicker();
    if (root.classList.contains("fresh")) {
      measureFresh();
      if (!bandFrame) bandFrame = requestAnimationFrame(drawBand);
    }
    if (following && scroller.clientHeight) scroller.scrollTop = scroller.scrollHeight;
    updateScroll();
  });
  ro.observe(dock);
  ro.observe(root);
  ro.observe(editor);
  ro.observe(main); // a conversa cresce depois do desenho (fontes, imagens, cartões abrindo)

  // Relógio: tempo do "Processando" e dos comandos em execução.
  const ticker = setInterval(() => {
    if (!st.working || root.hidden) return;
    renderActivity();
    tickClocks();
  }, 100); // décimos, como no Tern: só textos mudam

  // ---- fim do processo
  function exited({ code, startup, retrying, crashed }) {
    st.working = false;
    st.streaming = null;
    st.dialogs = [];
    st.activity = null;
    for (const [, w] of waiting) w.reject(new Error("O agente fechou."));
    waiting.clear();
    decoder = new TextDecoder();
    carry = "";
    if (startup) {
      const reason = st.stderr.filter((l) => l.trim() && !/^\s*at\s/.test(l)).slice(-6).join("\n") || `O agente saiu antes de abrir${code != null ? ` (código ${code})` : ""}.`;
      const login = /login|api key|no model|auth|credential|provider/i.test(reason);
      st.failed = reason;
      failEl.hidden = false;
      failEl.innerHTML = `<div class="cx-fail-card"><b>O chat não conseguiu abrir</b><pre>${esc(reason)}</pre><p>${login ? "Parece faltar login ou modelo. O terminal abre a mesma conversa, onde /login resolve." : "A mesma conversa abre no terminal, que mostra mais detalhes."}</p><div class="cx-actions"><button type="button" class="cx-btn" data-act="fail-retry">Tentar de novo</button><button type="button" class="cx-btn accent" data-act="fail-terminal">Abrir no terminal</button></div></div>`;
      failEl.querySelector(".accent")?.focus();
    } else if (retrying) note(`O agente caiu${code != null ? ` (código ${code})` : ""}. Reabrindo a conversa…`, "warn");
    else if (crashed) note("O agente caiu 3 vezes em 5 minutos e não reabre sozinho para não repetir o erro.", "error", { label: "Tentar de novo", act: () => hooks.restart() });
    else note(`O agente terminou${code != null && code !== 0 ? ` (código ${code})` : ""}.`, "info", { label: "Continuar", act: () => hooks.restart() });
    st.ready = false;
    st.stderr = [];
    renderBar();
    schedule();
  }

  function reset() {
    // Nova geração do mesmo chat: o histórico volta pelo get_entries.
    for (const [, w] of waiting) w.reject(new Error("reiniciado"));
    waiting.clear();
    decoder = new TextDecoder();
    carry = "";
    following = true;
    Object.assign(st, { streaming: null, working: false, activity: null, pendingUser: null, queue: { steering: [], followUp: [] }, dialogs: [], ready: false, loaded: false, failed: null, stderr: [], models: null });
    st.tools.clear();
    failEl.hidden = true;
    q(".cx-notes").replaceChildren();
    renderBar();
    schedule();
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(bandFrame);
    clearTimeout(glideTimer);
    clearInterval(ticker);
    cancelAnimationFrame(frame);
    ro.disconnect();
    for (const [, w] of waiting) w.reject(new Error("fechado"));
    waiting.clear();
    root.remove();
  }

  renderBar();
  renderPlaceholder();
  schedule();

  return {
    el: root,
    feed,
    started,
    exited,
    reset,
    dispose,
    text: () => main.innerText,
    focus() {
      if (pk.open) return picker.querySelector(".pk-search")?.focus();
      const d = st.dialogs[0] && (dialogEl.querySelector("[data-autofocus]") || dialogEl.querySelector(".cx-sheet"));
      (d || input).focus();
    },
    isWorking: () => st.working,
    draftText: () => input.value,
    hasDraft: () => !!input.value.trim() || st.images.length > 0,
    // null enquanto o histórico não foi lido: ainda não dá para saber.
    isEmpty: () => (st.loaded ? !st.working && !st.name && !st.dialogs.length && !hasUserMessage() : null),
    setDraft(text) {
      if (!text) return;
      input.value = input.value ? `${input.value}\n${text}` : text;
      onInput();
    },
    setScope(label) {
      st.scope = label;
      renderBar();
    },
    shown() {
      autosize();
      schedule(true);
    },
    prompt(textToSend) {
      input.value = textToSend;
      onInput();
      return submit("steer");
    },
    note,
    hold,
    snapshot: () => ({ ready: st.ready, working: st.working, dialogs: st.dialogs.map((d) => d.method), entries: st.entries.length, model: st.model?.id ?? null, thinking: st.thinking, failed: st.failed }),
  };
}

// ------------------------------------------------------------------ desenho por chave
// Cada bloco tem uma chave estável: só os novos entram com a animação de chegada (Tern, omp-arrive).
function setHtml(el, html) {
  if (el._h !== html) {
    el.innerHTML = html;
    el._h = html;
  }
}
function setText(el, t) {
  if (el && el.textContent !== t) el.textContent = t;
}
function applyAttrs(el, attrs) {
  if (!attrs) return;
  for (const [k, v] of Object.entries(attrs)) if (el.getAttribute(k) !== v) el.setAttribute(k, v);
}
function renderSpec(el, spec) {
  if (el.className !== spec.cls) el.className = spec.cls;
  applyAttrs(el, spec.attrs);
  if (spec.data !== undefined) el._data = spec.data;
  if ("html" in spec) setHtml(el, spec.html);
  else if (spec.parts) {
    while (el.children.length < spec.parts.length) el.appendChild(document.createElement("div"));
    while (el.children.length > spec.parts.length) el.lastChild.remove();
    spec.parts.forEach((p, i) => renderSpec(el.children[i], p));
  } else if (spec.items) syncKeyed(el, spec.items);
}
function syncKeyed(parent, items) {
  const old = new Map();
  for (const c of [...parent.children]) if (c._k) old.set(c._k, c);
  let prev = null;
  for (const it of items) {
    let el = old.get(it.key);
    if (el) old.delete(it.key);
    else {
      el = document.createElement("div");
      el._k = it.key;
    }
    renderSpec(el, it);
    const want = prev ? prev.nextSibling : parent.firstChild;
    if (el !== want) parent.insertBefore(el, want);
    prev = el;
  }
  for (const el of old.values()) el.remove();
}
