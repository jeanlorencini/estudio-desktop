import { invoke, Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";

// ------------------------------------------------------------------ terminal
// Mesmo visual do Windows Terminal do usuário: Hack Nerd Font Mono 12 pt (16 px),
// esquema "Catppuccin Mocha Escuro", cursor em barra, histórico 9001, Ctrl+C/Ctrl+V.
const FONT = '"Hack Nerd Font Mono", "Hack", "Cascadia Mono", Consolas, monospace';
const theme = {
  background: "#11111B",
  foreground: "#CDD6F4",
  cursor: "#F5E0DC",
  cursorAccent: "#11111B",
  selectionBackground: "#585B70",
  black: "#45475A",
  red: "#F38BA8",
  green: "#A6E3A1",
  yellow: "#F9E2AF",
  blue: "#89B4FA",
  magenta: "#F5C2E7",
  cyan: "#94E2D5",
  white: "#BAC2DE",
  brightBlack: "#585B70",
  brightRed: "#F38BA8",
  brightGreen: "#A6E3A1",
  brightYellow: "#F9E2AF",
  brightBlue: "#89B4FA",
  brightMagenta: "#F5C2E7",
  brightCyan: "#94E2D5",
  brightWhite: "#A6ADC8",
};

const $ = (id) => document.getElementById(id);
const termEl = $("term");

const term = new Terminal({
  fontFamily: FONT,
  fontSize: 16,
  cursorStyle: "bar",
  cursorBlink: !matchMedia("(prefers-reduced-motion: reduce)").matches,
  scrollback: 9001,
  allowProposedApi: true,
  theme,
  windowsPty: { backend: "conpty", buildNumber: 26100 },
  linkHandler: {
    activate: (e, uri) => openLink(e, uri),
    // Como o WT: mostra o destino do link antes do Ctrl+clique.
    hover: (_e, uri) => (termEl.title = `${uri}\nCtrl+clique para abrir`),
    leave: () => (termEl.title = ""),
  },
});
const fit = new FitAddon();
term.loadAddon(fit);
term.loadAddon(new Unicode11Addon());
term.unicode.activeVersion = "11";
term.loadAddon(new WebLinksAddon((e, uri) => openLink(e, uri)));

function openLink(e, uri) {
  // Como no Windows Terminal: Ctrl+clique abre no navegador padrão.
  if (e.ctrlKey && /^https?:\/\//i.test(uri)) invoke("open_url", { url: uri }).catch(() => {});
}

let gen = 0;
let running = false;
let exited = false;
let folder = null;

// Escrita em ordem: um envio por vez, juntando o que chegar enquanto isso.
let pending = "";
let sending = false;
function send(data) {
  pending += data;
  if (!sending) flush();
}
async function flush() {
  sending = true;
  while (pending) {
    const data = pending;
    pending = "";
    try {
      await invoke("pty_write", { generation: gen, data });
    } catch {
      /* sessão encerrada */
    }
  }
  sending = false;
}

term.onData((data) => {
  if (exited) {
    if (data === "\r") startSession(folder);
    return;
  }
  if (running) send(data);
});
// Redimensionar a PTY faz o pi redesenhar a tela inteira: só depois que o tamanho assenta.
let resizeTimer = 0;
term.onResize(({ cols, rows }) => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (running) invoke("pty_resize", { generation: gen, cols, rows }).catch(() => {});
  }, 80);
});

function copySelection() {
  const text = term.getSelection();
  if (text) navigator.clipboard.writeText(text).catch(() => {});
  term.clearSelection();
}

term.attachCustomKeyEventHandler((e) => {
  if (e.type !== "keydown") return true;
  const k = e.key.toLowerCase();
  if (e.ctrlKey && e.shiftKey && !e.altKey && k === "b") {
    e.preventDefault();
    togglePanel();
    return false;
  }
  // Ctrl+C copia se houver seleção; senão segue para o estúdio (como no WT do usuário).
  if (e.ctrlKey && !e.altKey && k === "c" && (e.shiftKey || term.hasSelection())) {
    e.preventDefault();
    copySelection();
    return false;
  }
  // Ctrl+V / Ctrl+Shift+V: deixa o navegador disparar o "paste" nativo (colar com bracketed paste).
  if (e.ctrlKey && !e.altKey && k === "v") return false;
  return true;
});

// Área de transferência sem texto (imagem, arquivos): manda Ctrl+V cru para o pi colar a imagem.
termEl.addEventListener(
  "paste",
  (e) => {
    const text = e.clipboardData?.getData("text/plain");
    if (!text) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (running) send("\x16");
    }
  },
  true,
);

// Botão direito, como no WT: copia a seleção ou cola. Se o pi captura o mouse, o clique é dele.
termEl.addEventListener("contextmenu", async (e) => {
  e.preventDefault();
  if (term.modes.mouseTrackingMode !== "none") return;
  if (term.hasSelection()) return copySelection();
  try {
    const text = await navigator.clipboard.readText();
    if (text) term.paste(text);
  } catch {
    /* sem permissão de leitura: Ctrl+V continua funcionando */
  }
});
document.addEventListener("contextmenu", (e) => e.preventDefault());

async function startSession(f) {
  folder = f;
  setFolderLabel(f);
  $("welcome").hidden = true;
  // A geração nasce aqui: saída e aviso de fim de sessões antigas são descartados sem corrida.
  const my = ++gen;
  running = false;
  exited = false;
  pending = "";
  resetPanelSession();
  term.reset();
  fit.fit();
  const channel = new Channel();
  channel.onmessage = (buf) => {
    if (my === gen) term.write(new Uint8Array(buf));
  };
  try {
    await invoke("pty_start", {
      folder: f,
      generation: my,
      cols: term.cols,
      rows: term.rows,
      onData: channel,
    });
    if (my !== gen) return;
    running = true;
    term.focus();
  } catch (err) {
    if (my === gen) showWelcome(String(err), f);
  }
}

function exitLabel(code) {
  if (code == null) return "";
  // Códigos NTSTATUS (ex.: 0xC000013A) ficam legíveis em hexadecimal.
  return code > 0xffff ? ` (código 0x${code.toString(16).toUpperCase()})` : ` (código ${code})`;
}

listen("pty-exit", ({ payload }) => {
  if (payload.generation !== gen) return;
  running = false;
  exited = true;
  term.write(`\r\n\x1b[0m\x1b[2m[O estúdio terminou${exitLabel(payload.code)}. Enter reinicia nesta pasta.]\x1b[0m\r\n`);
});

function baseName(p) {
  return p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
}

function setFolderLabel(f) {
  // O nome do projeto primeiro (é o que some quando o caminho é cortado); o caminho completo na dica.
  $("folder-name").textContent = f ? baseName(f) : "Escolher pasta…";
  $("folder-btn").title = f ? `${f}\nClique para trocar a pasta do projeto` : "Escolher a pasta do projeto";
}

let retryFolder = null;
function showWelcome(error, retry = null) {
  retryFolder = retry;
  $("welcome").hidden = false;
  $("welcome-error").hidden = !error;
  $("welcome-error").textContent = error || "";
  // Se a pasta não é o problema (ex.: estúdio não encontrado), a ação principal é tentar de novo.
  $("welcome-retry").hidden = !retry;
  $("welcome-btn").className = retry ? "secondary" : "primary";
  $("welcome-btn").textContent = retry ? "Escolher outra pasta" : "Escolher pasta do projeto";
  (retry ? $("welcome-retry") : $("welcome-btn")).focus();
}

let picking = false;
function setPicking(on) {
  picking = on;
  $("welcome-btn").disabled = on;
  $("welcome-btn").textContent = on
    ? "Abrindo o seletor de pasta…"
    : retryFolder
      ? "Escolher outra pasta"
      : "Escolher pasta do projeto";
  $("folder-btn").disabled = on;
  if (!folder) $("folder-name").textContent = on ? "Abrindo o seletor…" : "Escolher pasta…";
}

async function chooseFolder() {
  if (picking) return;
  setPicking(true);
  const picked = await invoke("pick_folder").catch(() => null);
  setPicking(false);
  if (!picked) return folder ? term.focus() : $("welcome-btn").focus();
  if (running && picked !== folder) {
    const ok = await invoke("confirm_restart", { folder: picked }).catch(() => false);
    if (!ok) return term.focus();
  } else if (running) {
    return term.focus();
  }
  startSession(picked);
}

// ------------------------------------------------------------------ painel: a tela que o agente desta sessão testa
// O painel mostra uma fonte por vez: o navegador do Playwright ou a área de trabalho (camada do
// BgDesk) desta sessão. Abre sozinho quando um teste visual começa; nunca fecha sozinho. Se o
// usuário o fecha, só um pedido de ajuda o reabre, até a próxima sessão.
const panelEl = $("panel");
const splitter = $("splitter");
const MIN_PANEL = 320;
const MIN_TERM = 420;
let panelVisible = true;
let panelWidth = 560;

let snap = { session: false, sources: [], bgdesk: "off", control: null, problem: null };
let snapAt = Date.now();
let selected = null;
let pinned = false; // o usuário escolheu uma aba: o painel não troca sozinho
let autoBlocked = false; // o usuário fechou o painel nesta sessão
const seen = new Set();
const helpSeen = new Map();
const prevState = new Map();
const lastFrame = new Map();
// Número fixo de cada tela na sessão ("Navegador 2" não vira "Navegador 1" quando a outra some).
const numbers = new Map();
const counters = { browser: 0, desktop: 0 };

function resetPanelSession() {
  selected = null;
  pinned = false;
  autoBlocked = false;
  seen.clear();
  helpSeen.clear();
  prevState.clear();
  lastFrame.clear();
  numbers.clear();
  counters.browser = counters.desktop = 0;
}

function clampWidth(w) {
  const max = Math.max(MIN_PANEL, document.body.clientWidth - MIN_TERM);
  return Math.round(Math.min(Math.max(w, MIN_PANEL), max));
}
function applyPanelWidth(w) {
  document.documentElement.style.setProperty("--panel-w", `${clampWidth(w)}px`);
}

let layoutQueued = false;
let booted = false; // nada é enviado antes de ler as preferências (senão "escondido" se perderia)
let dragging = false;
function reportPanel({ persistWidth = null, persistVisible = false } = {}) {
  if (!booted) return;
  // O visualizador original (quando aberto) ocupa o espaço abaixo da barra de controle.
  const r = $("viewer-slot").getBoundingClientRect();
  invoke("panel_layout", {
    x: r.left,
    y: r.top,
    width: r.width,
    height: r.height,
    visible: panelVisible,
    persistVisible,
    persistWidth,
  }).catch(() => {});
}
function queueLayout() {
  if (layoutQueued || !booted) return;
  layoutQueued = true;
  requestAnimationFrame(() => {
    layoutQueued = false;
    applyPanelWidth(panelWidth);
    reportPanel();
    updateWatch();
    // Durante o arrasto o terminal acompanha a cada 100 ms: cada ajuste faz o pi redesenhar a conversa.
    if (dragging) fitDuringDrag();
    else fit.fit();
  });
}
let dragFitTimer = 0;
function fitDuringDrag() {
  if (!dragFitTimer) dragFitTimer = setTimeout(() => { dragFitTimer = 0; fit.fit(); }, 100);
}
new ResizeObserver(queueLayout).observe($("body"));
new ResizeObserver(queueLayout).observe(termEl);
new ResizeObserver(queueLayout).observe($("viewer-slot"));
new ResizeObserver(queueLayout).observe($("stage"));
// Mudança de escala (monitor com outro DPI): reposiciona o visualizador nativo.
function watchScale() {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      queueLayout();
      watchScale();
    },
    { once: true },
  );
}
watchScale();

function setPanel(show, { user = false } = {}) {
  panelVisible = show;
  document.body.classList.toggle("panel-hidden", !show);
  $("panel-btn").setAttribute("aria-pressed", String(show));
  if (user && !show) autoBlocked = true;
  if (booted) {
    reportPanel({ persistVisible: user });
    queueLayout();
  }
  term.focus();
}
function togglePanel() {
  setPanel(!panelVisible, { user: true });
}
// Ctrl+Shift+B apertado com o foco no visualizador (gancho nativo no Rust).
listen("toggle-panel", () => togglePanel());

function autoShow(help) {
  if (panelVisible || (!help && autoBlocked)) return;
  setPanel(true);
}

splitter.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  splitter.setPointerCapture(e.pointerId);
  const startX = e.clientX;
  const startW = panelEl.getBoundingClientRect().width;
  dragging = true;
  splitter.classList.add("dragging");
  document.body.classList.add("dragging");
  const move = (ev) => {
    panelWidth = clampWidth(startW + (startX - ev.clientX));
    queueLayout();
  };
  const up = () => {
    splitter.removeEventListener("pointermove", move);
    splitter.removeEventListener("pointerup", up);
    splitter.removeEventListener("pointercancel", up);
    splitter.removeEventListener("lostpointercapture", up);
    dragging = false;
    splitter.classList.remove("dragging");
    document.body.classList.remove("dragging");
    reportPanel({ persistWidth: panelWidth });
    fit.fit();
    term.focus();
  };
  splitter.addEventListener("pointermove", move);
  splitter.addEventListener("pointerup", up);
  splitter.addEventListener("pointercancel", up);
  splitter.addEventListener("lostpointercapture", up);
});
splitter.addEventListener("dblclick", () => {
  panelWidth = clampWidth(560);
  applyPanelWidth(panelWidth);
  reportPanel({ persistWidth: panelWidth });
  term.focus();
});

// ---- textos
const KIND = { browser: "Navegador", desktop: "Área de trabalho" };
function nameOf(src) {
  if (!numbers.has(src.id)) numbers.set(src.id, ++counters[src.kind]);
  const n = numbers.get(src.id);
  const many = counters[src.kind] > 1;
  return many ? `${KIND[src.kind]} ${n}` : KIND[src.kind];
}

// O BgDesk descreve as ações em inglês; o painel fala português.
const SCROLL = { up: "para cima", down: "para baixo", left: "para a esquerda", right: "para a direita" };
const OPS = [
  [/^click(?: (right|middle))?(?: x(\d+))? at (-?\d+),(-?\d+)$/, (b, n, x, y) => `clique${b === "right" ? " direito" : b === "middle" ? " do meio" : ""}${n ? ` ${n}×` : ""} em ${x},${y}`],
  [/^move to (-?\d+),(-?\d+)$/, (x, y) => `mouse em ${x},${y}`],
  [/^scroll (\w+) at (-?\d+),(-?\d+)$/, (d, x, y) => `rolagem ${SCROLL[d] || d} em ${x},${y}`],
  [/^drag over (\d+) points$/, (n) => `arrasto por ${n} pontos`],
  [/^key (.+)$/, (k) => `tecla ${k}`],
  [/^type (\d+) characters$/, (n) => `digitou ${n} caracteres`],
  [/^(?:open|launch) (.+)$/, (p) => `abriu ${p}`],
  [/^launch$/, () => "abriu um programa"],
  [/^list windows$/, () => "listou as janelas"],
  [/^screenshot$/, () => "captura de tela"],
  [/^read clipboard$/, () => "leu a área de transferência"],
  [/^write clipboard \((\d+) characters\)$/, (n) => `copiou ${n} caracteres`],
  [/^stop$/, () => "fechou a área de trabalho"],
  [/^ask the user$/, () => "pediu ajuda"],
];
function opText(s) {
  for (const [re, f] of OPS) {
    const m = re.exec(s);
    if (m) return f(...m.slice(1));
  }
  return s;
}
function agoText(seconds) {
  if (seconds < 5) return "agora";
  if (seconds < 60) return `há ${Math.floor(seconds / 5) * 5} s`;
  if (seconds < 3600) return `há ${Math.floor(seconds / 60)} min`;
  return `há ${Math.floor(seconds / 3600)} h`;
}
function hostOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === "data:" ? "página gerada (data:)" : u.host || u.protocol.replace(":", "");
  } catch {
    return url;
  }
}

const DESK_STATE = {
  working: ["trabalhando", "live"],
  idle: ["parada", "quiet"],
  needs: ["precisa de você", "needs"],
  user: ["com você", "user"],
};

// ---- desenho
function renderPanel() {
  const ctl = snap.control;
  const src = snap.sources.find((s) => s.id === selected);
  $("control").hidden = !ctl;
  $("panel-live").hidden = !!ctl || !src;
  $("panel-empty").hidden = !!ctl || !!src;
  if (ctl) {
    const layer = snap.sources.find((s) => s.id === ctl.source);
    const mine = layer?.state === "user";
    $("control-text").textContent =
      ctl.reason === "help"
        ? "O agente pediu ajuda"
        : ctl.reason === "full"
          ? "Todas as camadas do BgDesk"
          : "Controle da área de trabalho";
    // O visualizador é do BgDesk (em inglês): o segundo passo fica dito aqui.
    $("control-hint").textContent =
      ctl.reason === "full"
        ? "Só para olhar. Volte ao painel para ver só esta sessão."
        : mine
          ? "Você está no controle. Devolva para o agente continuar."
          : "Clique em Take over para usar o mouse e o teclado; Hand back devolve.";
    // Fechar com o controle na mão devolve a tela ao agente: o botão diz isso.
    $("control-close").textContent = mine ? "Devolver ao agente" : "Voltar ao painel";
  }

  // Abas só quando há mais de uma tela.
  const tabs = $("tabs");
  tabs.hidden = snap.sources.length < 2;
  tabs.replaceChildren(
    ...(snap.sources.length < 2
      ? []
      : snap.sources.map((s) => {
          const b = document.createElement("button");
          b.className = "tab";
          b.setAttribute("role", "tab");
          b.setAttribute("aria-selected", String(s.id === selected));
          b.dataset.needs = String(s.state === "needs");
          b.textContent = nameOf(s);
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", () => {
            selected = s.id;
            pinned = true;
            renderPanel();
            updateWatch();
            term.focus();
          });
          return b;
        })),
  );

  if (src) {
    $("src-icon").firstElementChild.setAttribute("href", src.kind === "browser" ? "#i-browser" : "#i-desktop");
    $("src-title").textContent = nameOf(src);
    $("src-detail").textContent = detailOf(src);
    $("src-detail").title = src.kind === "browser" ? src.url || "" : "";
    const help = src.kind === "desktop" ? src.help : null;
    $("help-box").hidden = !help;
    if (help) $("help-text").textContent = help;
    $("take-btn").hidden = src.kind !== "desktop" || snap.bgdesk !== "on";
    if (ctl && takeOpening) setTakeOpening(false);
    $("stage").title =
      src.kind === "browser"
        ? "Só para assistir: o navegador é do agente."
        : "Só para assistir. Para usar o mouse e o teclado nesta tela, clique em Assumir o controle.";
  } else {
    const note = !snap.session
      ? "Nenhuma sessão do estúdio aberta."
      : [snap.problem, snap.browserNote].filter(Boolean).join(" ");
    $("empty-note").hidden = !note;
    $("empty-note").textContent = note;
    // Saída para o visualizador completo: discreta, e só quando ele existe.
    $("full-btn").hidden = snap.bgdesk !== "on";
  }
  renderBadge();
  renderStatus();
}

// O DevTools entrega o título com entidades HTML; sem <title>, o título é a própria URL.
function pageTitleOf(src) {
  const raw = src.pageTitle || "";
  const t = new DOMParser().parseFromString(raw, "text/html").documentElement.textContent.trim();
  if (!t || t === src.url || /^(data|https?|about|file):/i.test(t)) return "";
  return t;
}

function detailOf(src) {
  if (src.kind === "browser") {
    if (!src.url) return "Abrindo…";
    const title = pageTitleOf(src);
    return title ? `${title} — ${hostOf(src.url)}` : hostOf(src.url);
  }
  if (src.doing) return `Agora: ${opText(src.doing)}`;
  if (src.last) {
    const ago = (src.lastAgoS ?? 0) + Math.floor((Date.now() - snapAt) / 1000);
    return `Última ação: ${opText(src.last)} · ${agoText(ago)}`;
  }
  return "Nenhuma ação ainda";
}

function renderBadge() {
  const src = snap.sources.find((s) => s.id === selected);
  if (!src) return;
  const at = lastFrame.get(src.id);
  const age = at ? Math.floor((Date.now() - at) / 1000) : null;
  let text;
  let kind;
  if (src.kind === "desktop") [text, kind] = DESK_STATE[src.state] || DESK_STATE.idle;
  else if (age == null) [text, kind] = ["carregando", "quiet"];
  else if (age < 5) [text, kind] = ["ao vivo", "live"];
  else [text, kind] = ["aberto", "quiet"];
  $("src-badge").textContent = text;
  $("src-badge").dataset.kind = kind;
  // A imagem só chega quando muda: uma tela parada não é um painel travado.
  $("frame-age").hidden = age == null || age < 5;
  if (age != null && age >= 5) $("frame-age").textContent = `Sem mudanças ${agoText(age)}`;
  if (src.kind === "desktop") $("src-detail").textContent = detailOf(src);
}

function renderStatus() {
  const el = $("src-status");
  const ctl = snap.control;
  const src = snap.sources.find((s) => s.id === selected);
  const needs = snap.sources.find((s) => s.state === "needs");
  let text;
  let state;
  if (ctl) {
    [text, state] = [ctl.reason === "help" ? "Pedido de ajuda aberto" : "Visualizador do BgDesk aberto", "control"];
    // Outra tela (um subagente) pedindo ajuda não fica escondida atrás do visualizador.
    if (needs && needs.id !== ctl.source) [text, state] = [`${text} · outra tela precisa de você`, "needs"];
  }
  else if (needs) [text, state] = ["Área de trabalho: precisa de você", "needs"];
  else if (src?.kind === "browser") {
    const at = lastFrame.get(src.id);
    const live = panelVisible && at && Date.now() - at < 5000;
    [text, state] = live ? ["Navegador ao vivo", "live"] : ["Navegador aberto", "idle"];
  } else if (src) {
    const [t, k] = DESK_STATE[src.state] || DESK_STATE.idle;
    [text, state] = [`Área de trabalho: ${t}`, k === "quiet" ? "idle" : k === "user" ? "control" : k];
  } else [text, state] = [snap.session ? "Nada visual agora" : "Sem sessão", "none"];
  if (!ctl && snap.sources.length > 1) text += ` (+${snap.sources.length - 1})`;
  el.dataset.state = state;
  $("src-status-text").textContent = text;
}
setInterval(() => {
  renderBadge();
  renderStatus();
}, 1000);

function onSnapshot(s) {
  // Retrato de uma sessão anterior (chegou durante a troca de pasta): ignorado.
  if (s.generation !== gen) return;
  snap = s;
  snapAt = Date.now();
  const ids = new Set(s.sources.map((x) => x.id));
  for (const id of [...seen]) {
    if (!ids.has(id)) {
      seen.delete(id);
      lastFrame.delete(id);
      prevState.delete(id);
    }
  }
  let appeared = null;
  for (const src of s.sources) {
    if (!seen.has(src.id)) {
      seen.add(src.id);
      appeared = src;
    }
    // Uma área de trabalho que volta a trabalhar passa à frente, se o usuário não escolheu outra aba.
    const was = prevState.get(src.id);
    if (src.kind === "desktop" && src.state === "working" && was && was !== "working" && !pinned) selected = src.id;
    prevState.set(src.id, src.state);
  }
  // Um teste visual começou: o painel abre sozinho (se o usuário não o fechou nesta sessão).
  // A tela nova só toma a frente se o usuário não tiver escolhido uma aba.
  if (appeared) {
    if (!pinned || !ids.has(selected)) selected = appeared.id;
    autoShow(false);
  }
  // Pedido de ajuda: abre o painel (mesmo se o usuário o fechou) e o visualizador já na camada.
  for (const src of s.sources) {
    if (src.kind !== "desktop") continue;
    if (src.help && helpSeen.get(src.id) !== src.help) {
      helpSeen.set(src.id, src.help);
      selected = src.id;
      autoShow(true);
      if (!s.control) invoke("panel_control", { source: src.id, reason: "help" }).catch(showPanelError);
    } else if (!src.help) helpSeen.delete(src.id);
  }
  if (!selected || !ids.has(selected)) {
    selected = s.sources[0]?.id ?? null;
    pinned = false;
  }
  renderPanel();
  updateWatch();
}

listen("panel-sources", ({ payload }) => onSnapshot(payload)).then(() =>
  invoke("panel_state").then(onSnapshot, () => {}),
);

// ---- quadros ao vivo
// Só se pede imagem do que está na tela: painel visível, sem o visualizador aberto.
let watchKey = "";
let frameSource = null;
function updateWatch() {
  if (!booted || dragging) return;
  const stage = $("stage");
  // Janela minimizada ou escondida: nada de quadros.
  const on = panelVisible && !document.hidden && !snap.control && !!selected && !$("panel-live").hidden;
  const dpr = devicePixelRatio || 1;
  const w = on ? Math.round(stage.clientWidth * dpr) : 0;
  const h = on ? Math.round(stage.clientHeight * dpr) : 0;
  const source = on && w > 0 && h > 0 ? selected : null;
  const key = source ? `${source}|${Math.round(w / 64)}|${Math.round(h / 64)}` : "";
  if (source !== frameSource) {
    frameSource = source;
    clearFrame();
  }
  if (key === watchKey) return;
  watchKey = key;
  invoke("panel_watch", { source, width: w, height: h }).catch(() => {});
}

document.addEventListener("visibilitychange", updateWatch);

// Canvas 2D na CPU (willReadFrequently): medido com quadros contínuos, o canvas acelerado, o
// bitmaprenderer e o <img> deixavam 250–340 MB a mais no processo de GPU do WebView2 (DECISOES.md).
const view = $("frame");
const ctx2d = view.getContext("2d", { willReadFrequently: true });
let decoding = false;
let nextFrame = null;
function clearFrame() {
  nextFrame = null;
  view.width = 1;
  view.height = 1;
  view.hidden = true;
  $("frame-wait").hidden = false;
}
async function paint(blob) {
  const bmp = await createImageBitmap(blob);
  if (view.width !== bmp.width || view.height !== bmp.height) {
    view.width = bmp.width;
    view.height = bmp.height;
  }
  ctx2d.drawImage(bmp, 0, 0);
  bmp.close();
}
async function drawFrames() {
  decoding = true;
  while (nextFrame) {
    const { source, blob } = nextFrame;
    nextFrame = null;
    try {
      if (source === frameSource) {
        await paint(blob);
        view.hidden = false;
        $("frame-wait").hidden = true;
      }
    } catch {
      /* quadro corrompido: espera o próximo */
    }
    // Só um quadro por vez a caminho: o próximo vem depois de este estar na tela.
    invoke("panel_frame_done").catch(() => {});
  }
  decoding = false;
}
function onFrame(header, jpeg) {
  lastFrame.set(header.source, Date.now());
  if (header.source !== frameSource) return invoke("panel_frame_done").catch(() => {});
  nextFrame = { source: header.source, blob: new Blob([jpeg], { type: "image/jpeg" }) };
  if (!decoding) drawFrames();
  renderBadge();
}
// Caminho principal dos quadros: memória compartilhada do WebView2 (o quadro não passa pela busca
// HTTP do IPC, cuja memória crescia a cada quadro). O Channel do Tauri fica de reserva.
const sharedBuffers = typeof window.chrome?.webview?.addEventListener === "function";
if (sharedBuffers) {
  window.chrome.webview.addEventListener("sharedbufferreceived", (e) => {
    const buf = e.getBuffer();
    const bytes = new Uint8Array(buf).slice();
    window.chrome.webview.releaseBuffer(buf);
    onFrame(e.additionalData || {}, bytes);
  });
}
// Reserva: o Channel do Tauri.
const frames = new Channel();
frames.onmessage = (buf) => {
  const bytes = new Uint8Array(buf);
  if (bytes.length < 4) return invoke("panel_frame_done").catch(() => {});
  const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  let header;
  try {
    header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + n)));
  } catch {
    return invoke("panel_frame_done").catch(() => {});
  }
  onFrame(header, bytes.subarray(4 + n));
};
invoke("panel_subscribe", { onFrame: frames, sharedBuffer: sharedBuffers }).catch(() => {});

// ---- ações
let errorTimer = 0;
function showPanelError(err) {
  $("panel-error").textContent = String(err);
  $("panel-error").hidden = false;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => ($("panel-error").hidden = true), 6000);
}
// "Abrindo…" até o visualizador aparecer (o link do BgDesk leva um instante).
let takeOpening = false;
let takeTimer = 0;
function setTakeOpening(on) {
  takeOpening = on;
  clearTimeout(takeTimer);
  $("take-btn").disabled = on;
  $("help-open").disabled = on;
  $("take-btn").textContent = on ? "Abrindo…" : "Assumir o controle";
  if (on) takeTimer = setTimeout(() => setTakeOpening(false), 20000);
}
function openControl(reason) {
  const src = snap.sources.find((s) => s.id === selected);
  if (!src || src.kind !== "desktop" || takeOpening) return;
  setTakeOpening(true);
  invoke("panel_control", { source: src.id, reason }).catch((e) => {
    setTakeOpening(false);
    showPanelError(e);
  });
  term.focus();
}
$("take-btn").addEventListener("click", () => openControl("control"));
$("help-open").addEventListener("click", () => openControl("help"));
$("full-btn").addEventListener("click", () => {
  invoke("panel_control", { source: null, reason: "full" }).catch(showPanelError);
  term.focus();
});
$("control-close").addEventListener("click", () => {
  invoke("panel_control_close").catch(() => {});
  term.focus();
});
for (const b of document.querySelectorAll("#panel button")) b.addEventListener("mousedown", (e) => e.preventDefault());

// ------------------------------------------------------------------ barra e atalhos
// Botões da barra não pegam o foco: o teclado continua no terminal.
for (const b of document.querySelectorAll(".bar-btn")) b.addEventListener("mousedown", (e) => e.preventDefault());
$("panel-btn").addEventListener("click", () => togglePanel());
$("folder-btn").addEventListener("click", chooseFolder);
$("welcome-btn").addEventListener("click", chooseFolder);
$("welcome-retry").addEventListener("click", () => retryFolder && startSession(retryFolder));
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "b" && !termEl.contains(e.target)) {
    e.preventDefault();
    togglePanel();
  }
});

// O atlas de glifos do WebGL guarda cada combinação de glifo, cor, fundo e estilo em canvases na
// memória do renderer, e só cresce (páginas de 512 px que se juntam até o limite da GPU). Passando
// de ~32 MB, ele é limpo e refeito sob demanda com o que está na tela (DECISOES.md, RAM).
const ATLAS_LIMIT = 2048 * 2048 * 2;
function watchAtlas(webgl) {
  const pages = new Set();
  let pending = 0;
  const check = () => {
    pending = 0;
    let pixels = 0;
    for (const c of pages) pixels += c.width * c.height;
    if (pixels > ATLAS_LIMIT) term.clearTextureAtlas();
  };
  const later = () => {
    if (!pending) pending = setTimeout(check, 1000);
  };
  webgl.onAddTextureAtlasCanvas((c) => {
    pages.add(c);
    later();
  });
  webgl.onRemoveTextureAtlasCanvas((c) => pages.delete(c));
  webgl.onChangeTextureAtlas(later);
}

// ------------------------------------------------------------------ início
async function boot() {
  await document.fonts.load(`16px ${FONT}`).catch(() => {});
  term.open(termEl);
  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => webgl.dispose());
    watchAtlas(webgl);
    term.loadAddon(webgl);
  } catch {
    /* sem WebGL: fica o renderizador DOM */
  }
  const info = await invoke("init");
  panelWidth = info.config.panelWidth;
  setPanel(info.config.panelVisible);
  applyPanelWidth(panelWidth);
  booted = true;
  queueLayout();
  fit.fit();
  if (info.folderOk) {
    startSession(info.config.lastFolder);
  } else {
    setFolderLabel(null);
    showWelcome(info.config.lastFolder ? `A pasta anterior não existe mais: ${info.config.lastFolder}` : "");
  }
}
boot();
