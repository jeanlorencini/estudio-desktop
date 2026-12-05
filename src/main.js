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
  term.reset();
  fit.fit();
  const channel = new Channel();
  channel.onmessage = (buf) => {
    if (my === gen) term.write(new Uint8Array(buf));
  };
  try {
    await invoke("pty_start", { folder: f, generation: my, cols: term.cols, rows: term.rows, onData: channel });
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

// ------------------------------------------------------------------ painel do BgDesk
const panelEl = $("panel");
const splitter = $("splitter");
const MIN_PANEL = 320;
const MIN_TERM = 420;
let panelVisible = true;
let panelWidth = 560;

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
  const r = panelEl.getBoundingClientRect();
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
    // Durante o arrasto o terminal só é reajustado no fim.
    if (!dragging) fit.fit();
  });
}
new ResizeObserver(queueLayout).observe($("body"));
new ResizeObserver(queueLayout).observe(termEl);
// Mudança de escala (monitor com outro DPI): reposiciona o painel nativo.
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

function togglePanel(force) {
  const user = typeof force !== "boolean";
  panelVisible = user ? !panelVisible : force;
  document.body.classList.toggle("panel-hidden", !panelVisible);
  $("panel-btn").setAttribute("aria-pressed", String(panelVisible));
  if (user) {
    reportPanel({ persistVisible: true });
    queueLayout();
  }
  term.focus();
}
// Ctrl+Shift+B apertado com o foco no visualizador (gancho nativo no Rust).
listen("toggle-panel", () => togglePanel());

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

const STATUS = {
  checking: { bar: "BgDesk: conectando…", title: "Conectando", text: "Abrindo o visualizador do BgDesk…", busy: true },
  starting: {
    bar: "BgDesk: ligando…",
    title: "Ligando o BgDesk",
    text: "Na primeira vez pode levar até um minuto.",
    busy: true,
  },
  live: { bar: "BgDesk: ao vivo", title: "", text: "" },
  offline: {
    bar: "BgDesk: desligado",
    title: "O BgDesk está desligado",
    text: "O painel volta sozinho quando um agente ligar o BgDesk. Você também pode ligar agora.",
    action: "Ligar o BgDesk",
  },
  error: { bar: "BgDesk: falhou", title: "Não consegui abrir o visualizador", text: "", action: "Tentar de novo" },
};

function setStatus(state, detail) {
  const s = STATUS[state] || STATUS.offline;
  $("bg-status").dataset.state = state;
  $("bg-status-text").textContent = s.bar;
  $("panel-title").textContent = s.title;
  $("panel-text").textContent = detail || s.text;
  $("panel-action").hidden = !s.action;
  $("panel-action").textContent = s.action || "";
  $("panel-action").disabled = false;
  $("panel-spinner").hidden = !s.busy;
}

listen("bgdesk-status", ({ payload }) => setStatus(payload.state, payload.detail)).then(() =>
  invoke("bgdesk_status").then((s) => setStatus(s.state, s.detail), () => {}),
);

$("panel-action").addEventListener("click", () => {
  setStatus("starting");
  $("panel-action").disabled = true;
  invoke("bgdesk_connect").catch(() => setStatus("error"));
});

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

// ------------------------------------------------------------------ início
async function boot() {
  await document.fonts.load(`16px ${FONT}`).catch(() => {});
  term.open(termEl);
  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => webgl.dispose());
    term.loadAddon(webgl);
  } catch {
    /* sem WebGL: fica o renderizador DOM */
  }
  const info = await invoke("init");
  panelWidth = info.config.panelWidth;
  togglePanel(info.config.panelVisible);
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
