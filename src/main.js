import { invoke, Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { createProjectTerminal } from "./project-terminal.js";
import { acceptPlan, createTrailView } from "./trail.js";
import { createAddons, recordAddonAck, recordAddonCatalog, addonFeedback } from "./addons.js";
import { initCelular } from "./celular-pc.js";
import { createCopias } from "./copias.js";
import { createChat } from "./chat.js";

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
const termHost = $("term-host");

// ------------------------------------------------------------------ abas
// Cada aba é um projeto (docs/ABAS.md) com os seus chats (docs/CHATS.md). Cada chat aberto é uma
// unidade em `tabs`, com o seu terminal e o seu estúdio, e continua rodando quando não está à
// vista. Parada por 10 min, ou além da única unidade de fundo ociosa permitida, é solta (como o
// OhMyGame): o chat à vista de um projeto volta à mesma conversa (--session <id>) ao ser aberto;
// um chat de fundo sai da aba e continua salvo no seletor de conversas.

/** Aba de fundo parada há tanto tempo é solta (OhMyGame, native-session.js IDLE_PROCESS_MS). */
let IDLE_MS = 10 * 60_000;
/** Abas de fundo ociosas que continuam vivas (OhMyGame, preview.js MAX_UNUSED_PREVIEWS). */
const MAX_UNUSED = 1;
/** Varredura (OhMyGame: preview.js a cada 10 s). */
const SWEEP_MS = 10_000;
/** Terminal do projeto fora de vista, sem comando rodando, é liberado depois disso (docs/PROTOTIPO-FERRAMENTAS.md). */
let SHELL_IDLE_MS = 5 * 60_000;
/** Conferência dos comandos rodando nos terminais (aviso na aba e liberação). */
const SHELL_POLL_MS = 3_000;
/** Limite de quedas (OhMyGame, extension-hosts.js): 3 em 5 min, e a aba não reabre sozinha. */
const CRASH_LIMIT = 3;
const CRASH_WINDOW_MS = 5 * 60_000;

const tabs = []; // unidades de chat (de todos os projetos)
const projects = []; // abas da barra, na ordem: { id, folder, current, list, unseen }
let active = null; // unidade à vista (o chat atual do projeto ativo)
let addonsPanel;
let nextTabId = 1;
let nextProjectId = 1;
const chatTitles = new Map(); // id da conversa → título (lido pelo chat_list)
const metrics = []; // tempos de reabertura (lidos nos testes)

function makeProject(folder) {
  // list: conversas do disco (chat_list); unseen: chats de fundo que terminaram sem ser vistos e
  // já saíram da aba.
  return { id: `p${nextProjectId++}`, folder, current: null, list: null, unseen: new Set(), tool: "trail", shell: null };
}
function chatsOf(p) {
  return tabs.filter((t) => t.project === p);
}
function chatName(t) {
  if (!t) return "";
  if (t.sessionId && chatTitles.has(t.sessionId)) return chatTitles.get(t.sessionId);
  if (t.sessionId) return "Novo chat";
  // Aberto com -c, antes de o pi informar o id (ele só informa depois que a conversa tem arquivo):
  // é a conversa mais recente do projeto, ou uma nova se não houver nenhuma.
  const list = t.project.list;
  if (!list) return "Última conversa";
  return list[0]?.title ?? "Novo chat";
}
// "projeto · chat" quando o projeto tem mais de um chat aberto.
function unitLabel(t) {
  const name = baseName(t.project.folder);
  return chatsOf(t.project).length > 1 ? `${name} · ${chatName(t)}` : name;
}

function baseName(p) {
  return p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
}
function sameFolder(a, b) {
  const n = (s) => s.replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();
  return n(a) === n(b);
}

function newPanelState() {
  return {
    selected: null,
    pinned: false, // o usuário escolheu uma tela: o painel não troca sozinho
    autoBlocked: false, // o usuário fechou o painel nesta sessão
    seen: new Set(),
    helpSeen: new Map(),
    prevState: new Map(),
    // Número fixo de cada tela na sessão ("Navegador 2" não vira "Navegador 1" quando a outra some).
    numbers: new Map(),
    counters: { browser: 0, desktop: 0 },
    // Tela que apareceu com a aba de fundo: o painel abre quando a aba vier para a frente.
    pendingShow: null,
  };
}
function emptySnap(tab) {
  return { tab: tab?.id ?? "", generation: tab?.gen ?? 0, session: false, sources: [], bgdesk: "off", control: null, problem: null, extra: [] };
}

// Conversas que passaram por este Desktop: ele sabe se elas estão trabalhando, sem olhar o arquivo.
const ownSessions = new Set();
// `copy`: a cópia da conversa (docs/COPIAS.md). O Pi roda nela; os complementos continuam do projeto.
function makeTab(project, sessionId = null, copy = null) {
  if (sessionId) ownSessions.add(sessionId);
  const el = document.createElement("div");
  el.className = "term-pane";
  el.hidden = true;
  termHost.appendChild(el);
  const tab = {
    id: `t${nextTabId++}`,
    project,
    folder: copy?.pasta ?? project.folder,
    copy,
    copyState: null,
    preparing: false, // criando ou recriando a cópia
    copyError: null, // a cópia pedida não pôde ser criada
    setupFailed: null, // saída do script "depois de criar" que falhou
    novo: false, // criada aqui e ainda sem mensagem
    moving: false, // a primeira mensagem espera a cópia abrir
    autoCopy: false, // a cópia nasceu com a primeira mensagem
    noCopy: false, // a cópia automática foi cancelada nesta conversa
    onReady: null,
    sessionId,
    // Só uma confirmação desta PTY pode descartar as mudanças até a revisão que ela leu.
    addonChanges: [], addonAck: null, addonKeep: false,
    terminalUsed: false,
    exitCode: null,
    // O chat é o padrão e o terminal fica a um clique (docs/CHAT.md). Os dois nunca rodam juntos.
    mode: "chat",
    chat: null,
    rpcChain: Promise.resolve(),
    switching: false,
    awaitExit: null,
    pendingPaste: "",
    el,
    term: null,
    fit: null,
    webgl: null,
    gen: 0,
    running: false, // o estúdio desta aba está vivo
    starting: false, // abrindo, antes do primeiro relatório do pi
    ready: false,
    exited: false,
    released: false, // solta: sem estúdio, volta à conversa ao ser aberta
    releasedAt: 0,
    closing: false,
    missing: false,
    error: null,
    crashes: [],
    crashed: false,
    piState: null, // working | blocked | done | error | idle (OSC 7501)
    draft: false, // texto digitado e não enviado
    unseen: false, // terminou enquanto estava de fundo
    idleSince: null,
    resumeAt: 0,
    pending: "",
    sending: false,
    snap: null,
    panel: newPanelState(),
  };
  tab.snap = emptySnap(tab);
  return tab;
}

// ---- terminal de cada aba
function openLink(e, uri) {
  // Como no Windows Terminal: Ctrl+clique abre no navegador padrão.
  if (e.ctrlKey && /^https?:\/\//i.test(uri)) invoke("open_url", { url: uri }).catch(() => {});
}

function ensureTerm(tab) {
  if (tab.term) return;
  const el = tab.el;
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
      hover: (_e, uri) => (el.title = `${uri}\nCtrl+clique para abrir`),
      leave: () => (el.title = ""),
    },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";
  term.loadAddon(new WebLinksAddon((e, uri) => openLink(e, uri)));
  term.open(el);
  tab.term = term;
  tab.fit = fit;

  // Depois de qualquer interação o Pi pode estar num menu ou com histórico recuperado,
  // mesmo com status idle. Nesse caso Complementos não pode reiniciar essa PTY.
  for (const event of ["keydown", "pointerdown", "paste", "drop", "beforeinput"]) {
    el.addEventListener(event, () => { tab.terminalUsed = true; }, true);
  }
  term.onData((data) => {
    if (tab.exited) {
      if (data === "\r") retrySession(tab);
      return;
    }
    if (!tab.running) return;
    trackDraft(tab, data);
    send(tab, data);
  });
  // Redimensionar a PTY faz o pi redesenhar a tela inteira: só depois que o tamanho assenta.
  let resizeTimer = 0;
  term.onResize(({ cols, rows }) => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (tab.running) invoke("pty_resize", { tab: tab.id, generation: tab.gen, cols, rows }).catch(() => {});
    }, 80);
  });
  term.attachCustomKeyEventHandler((e) => handleTermKey(tab, e));

  // Área de transferência sem texto (imagem, arquivos): manda Ctrl+V cru para o pi colar a imagem.
  el.addEventListener(
    "paste",
    (e) => {
      const text = e.clipboardData?.getData("text/plain");
      if (!text) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (tab.running) send(tab, "\x16");
      }
    },
    true,
  );
  // Botão direito, como no WT: copia a seleção ou cola. Se o pi captura o mouse, o clique é dele.
  el.addEventListener("contextmenu", async (e) => {
    e.preventDefault();
    if (term.modes.mouseTrackingMode !== "none") return;
    if (term.hasSelection()) return copySelection(tab);
    try {
      const text = await navigator.clipboard.readText();
      if (text) term.paste(text);
    } catch {
      /* sem permissão de leitura: Ctrl+V continua funcionando */
    }
  });
}

// Cada aba viva tem o seu renderizador WebGL, criado uma vez. Trocar o WebGL de aba a cada troca
// vazava memória: o Chromium não devolve o contexto descartado (medido: GPU de 214 para 366 MB em
// 10 trocas). Abas soltas não têm terminal, então os contextos vivos são poucos (DECISOES.md).
function attachWebgl(tab) {
  if (!tab.term || tab.webgl) return;
  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => {
      webgl.dispose();
      if (tab.webgl === webgl) tab.webgl = null;
    });
    watchAtlas(tab.term, webgl);
    tab.term.loadAddon(webgl);
    tab.webgl = webgl;
  } catch {
    /* sem WebGL: fica o renderizador DOM */
  }
}
function detachWebgl(tab) {
  if (!tab.webgl) return;
  // Devolve o contexto na hora, sem esperar a coleta de lixo do canvas.
  for (const c of tab.el.querySelectorAll("canvas")) {
    try {
      c.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      /* canvas 2D: não tem contexto WebGL */
    }
  }
  try {
    tab.webgl.dispose();
  } catch {
    /* já descartado */
  }
  tab.webgl = null;
}
// Aba solta: o terminal é descartado (ao reabrir, o pi redesenha tudo na tela alternativa).
function disposeTerm(tab) {
  detachWebgl(tab);
  tab.term?.dispose();
  tab.term = null;
  tab.fit = null;
  tab.el.replaceChildren();
}

// ---- chat de cada aba (docs/CHAT.md): o Pi em --mode rpc, desenhado em src/chat.js
let piVersion = null;
let appVersion = null;
function ensureChat(tab) {
  if (tab.chat) return tab.chat;
  tab.chat = createChat({
    host: termHost,
    piVersion,
    appVersion,
    send: (obj) => rpcSend(tab, obj),
    hooks: {
      state: (state, kind, message) => applyStatus(tab, { state, kind, message }),
      session: (id) => {
        if (!tab.exited && !tab.closing) identifyChat(tab, id);
      },
      ready: () => tab.onReady?.(true),
      firstMessage: () => copyIfNeeded(tab),
      draft: (on) => {
        tab.draft = on;
      },
      titleChanged: () => {
        tab.novo = false;
        queueChatRefresh(tab.project);
      },
      toTerminal: () => switchMode(tab, "terminal"),
      restart: () => retrySession(tab),
      newChat: () => newChat(tab.project),
      openChats: () => {
        if (active === tab) openChatMenu();
      },
      openAccess: () => $("addons-btn").click(),
      openUrl: (url) => invoke("open_url", { url }).catch(() => {}),
    },
  });
  refreshScope(tab);
  return tab.chat;
}
// Um comando JSON por escrita, em ordem (o Rust confere que cada uma é um objeto).
function rpcSend(tab, obj) {
  const generation = tab.gen;
  const run = tab.rpcChain.then(() => {
    if (generation !== tab.gen) throw new Error("A conversa foi reaberta.");
    return invoke("pty_write", { tab: tab.id, generation, data: JSON.stringify(obj) });
  });
  tab.rpcChain = run.catch(() => {});
  return run;
}
function disposeChat(tab) {
  tab.chat?.dispose();
  tab.chat = null;
}
async function refreshScope(tab) {
  const scope = await invoke("addons_folders", { folder: tab.project.folder }).catch(() => null);
  if (!scope || !tab.chat) return;
  tab.chat.setScope(scope.everywhere ? "Computador todo" : scope.extra?.length ? `Projeto e mais ${scope.extra.length} ${scope.extra.length === 1 ? "pasta" : "pastas"}` : "Pasta do projeto");
}
// O teclado vai para o chat (campo de mensagem) ou para o terminal, conforme o modo da aba.
function focusUnit(tab) {
  if (!tab) return;
  if (tab.mode === "chat") tab.chat?.focus();
  else tab.term?.focus();
}
function showUnit(tab, visible = true) {
  const chat = tab.mode === "chat";
  if (chat && visible) ensureChat(tab);
  tab.el.hidden = !visible || chat;
  if (tab.chat) tab.chat.el.hidden = !visible || !chat;
  if (visible && chat) tab.chat.shown();
}
// Troca o modo da aba: encerra um processo e abre o outro na mesma conversa (--session <id>).
async function switchMode(tab, mode) {
  if (!tab || tab.mode === mode || tab.switching) return;
  const risks = [];
  if (tab.running && tab.piState === "working") risks.push("O agente está no meio de uma resposta, que será interrompida.");
  if (tab.running && tab.piState === "blocked") risks.push("O agente está esperando uma resposta sua, que será cancelada.");
  if (tab.running && tab.mode === "terminal" && tab.draft) risks.push("O texto digitado no terminal e não enviado se perde.");
  if (risks.length) {
    const ok = await invoke("confirm", {
      title: mode === "terminal" ? "Abrir no terminal" : "Voltar ao chat",
      message: `${risks.join("\n")}\n\nA conversa continua salva e abre no ${mode === "terminal" ? "terminal" : "chat"}.`,
      ok: "Trocar agora",
      cancel: "Esperar",
    }).catch(() => false);
    if (!ok || tab.mode === mode) return;
  }
  // O texto do campo vai junto; se o terminal ainda não o recebeu, ele volta para o chat.
  const draft = tab.mode === "chat" ? (tab.chat?.draftText() ?? "") : tab.pendingPaste;
  tab.switching = true;
  renderChatBar();
  // No terminal o app não vê a primeira mensagem sair: a cópia é decidida agora.
  const empty = mode === "terminal" && isEmptyChat(tab);
  if (tab.running) await stopAndWait(tab);
  if (empty && !(await copyIfNeeded(tab, { open: false }))) {
    tab.switching = false;
    return renderChatBar();
  }
  if (tab.mode === "chat") disposeChat(tab);
  else disposeTerm(tab);
  tab.mode = mode;
  tab.switching = false;
  tab.draft = false; // o rascunho (se houver) chega pelo novo modo
  tab.pendingPaste = mode === "terminal" ? draft : "";
  if (!tabs.includes(tab)) return;
  if (tab === active) showUnit(tab);
  await startSession(tab, { resume: !!tab.sessionId });
  if (mode === "chat" && draft) tab.chat?.setDraft(draft);
  renderChatBar();
}
// Fecha o processo da aba e espera ele sair (o Pi não trava o arquivo da sessão: nunca dois juntos).
function stopAndWait(tab) {
  return new Promise((resolve) => {
    const done = () => {
      if (tab.awaitExit?.resolve === done) tab.awaitExit = null;
      resolve();
    };
    tab.awaitExit = { gen: tab.gen, resolve: done };
    tab.running = false;
    invoke("pty_close", { tab: tab.id }).catch(() => {});
    setTimeout(done, 4000);
  });
}

// Escrita em ordem, por aba: um envio por vez, juntando o que chegar enquanto isso.
function send(tab, data) {
  tab.pending += data;
  if (!tab.sending) flush(tab);
}
async function flush(tab) {
  tab.sending = true;
  while (tab.pending) {
    const data = tab.pending;
    tab.pending = "";
    try {
      await invoke("pty_write", { tab: tab.id, generation: tab.gen, data });
    } catch {
      /* sessão encerrada */
    }
  }
  tab.sending = false;
  if (tab === active && addonsPanel?.isOpen()) addonsPanel.refresh();
}

// Texto digitado e não enviado conta como "ocupada": a aba não é solta e fechar pergunta antes.
// Regra conservadora: Enter, Ctrl+C ou o pi passar a "working" desmarcam; um engano só adia a soltura.
// As respostas do terminal às consultas do pi (cor de fundo, atributos, foco) também passam por
// onData, e todas começam com ESC, como as setas e o Alt+tecla: nada disso é texto digitado.
function trackDraft(tab, data) {
  if (data.startsWith("\x1b[200~")) {
    tab.draft = true;
    return;
  }
  if (data.startsWith("\x1b")) return;
  if (/[\r\x03]/.test(data)) {
    tab.draft = false;
    return;
  }
  if (/[^\x00-\x1f\x7f]/.test(data)) tab.draft = true;
}

function copySelection(tab) {
  const text = tab.term?.getSelection();
  if (text) navigator.clipboard.writeText(text).catch(() => {});
  tab.term?.clearSelection();
}

// Atalhos de aba iguais aos do Windows Terminal; Ctrl+W e Ctrl+T continuam com o pi. Chats:
// Ctrl+Shift+N (novo, livre no pi: app.session.new não tem tecla) e Ctrl+Shift+E (conversas).
function tabShortcut(e) {
  if (e.key === "F6" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && active && panelVisible) return "tool-focus";
  if (!e.ctrlKey || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === "tab") return e.shiftKey ? "prev" : "next";
  if (e.shiftKey && k === "t") return "menu";
  if (e.shiftKey && k === "w") return "close";
  if (e.shiftKey && k === "b") return "panel";
  if (e.shiftKey && k === "n") return "newchat";
  if (e.shiftKey && k === "e") return "chats";
  if (e.shiftKey && k === "j") return "jump";
  if (e.shiftKey && k === "m") return "mode";
  return null;
}
function runShortcut(action) {
  if (action === "next" || action === "prev") cycleTab(action === "next" ? 1 : -1);
  else if (action === "menu") openMenu();
  else if (action === "newchat") newChat();
  else if (action === "chats") openChatMenu();
  else if (action === "jump") jumpToWaiting();
  else if (action === "mode" && active) switchMode(active, active.mode === "chat" ? "terminal" : "chat");
  else if (action === "close" && active) closeTab(active);
  else if (action === "panel") togglePanel();
  else if (action === "tool-focus") {
    if ($("panel").contains(document.activeElement)) focusUnit(active);
    else $(`tool-${panelTool()}`).focus();
  }
}

function handleTermKey(tab, e) {
  if (e.type !== "keydown") {
    // O keyup/keypress de um atalho do app não vai para o pi.
    return !tabShortcut(e);
  }
  const action = tabShortcut(e);
  if (action) {
    e.preventDefault();
    e.stopPropagation();
    runShortcut(action);
    return false;
  }
  const k = e.key.toLowerCase();
  // Ctrl+C copia se houver seleção; senão segue para o estúdio (como no WT do usuário).
  if (e.ctrlKey && !e.altKey && k === "c" && (e.shiftKey || tab.term.hasSelection())) {
    e.preventDefault();
    copySelection(tab);
    return false;
  }
  // Ctrl+V / Ctrl+Shift+V: deixa o navegador disparar o "paste" nativo (colar com bracketed paste).
  if (e.ctrlKey && !e.altKey && k === "v") return false;
  return true;
}
document.addEventListener("contextmenu", (e) => e.preventDefault());

// ---- sessão do estúdio de uma aba
// Abre o estúdio: com o id da conversa (aba solta, restaurada ou reiniciada) volta exatamente a
// ela (--session <id>); sem id (projeto aberto pelo seletor ou pelos recentes), -c.
async function startSession(tab, { resume = false } = {}) {
  const chatMode = tab.mode === "chat";
  if (chatMode) {
    ensureChat(tab).reset();
    if (tab === active) showUnit(tab);
  } else {
    ensureTerm(tab);
    if (tab === active) attachWebgl(tab);
  }
  const my = ++tab.gen;
  tab.rpcChain = Promise.resolve();
  tab.trail = null; // a nova geração só exibe o ramo que o Pi efetivamente reabriu
  tab.addonAck = null; // abrir a PTY não significa que o Pi terminou o load
  tab.addonKeep = false;
  tab.terminalUsed = false;
  Object.assign(tab, {
    running: false,
    starting: true,
    ready: false,
    exited: false,
    released: false,
    closing: false,
    missing: false,
    error: null,
    piState: null,
    draft: false,
    pending: "",
    idleSince: null,
    resumeAt: resume ? performance.now() : 0,
  });
  tab.snap = emptySnap(tab);
  tab.panel = newPanelState();
  if (tab === active) ps = tab.panel;
  if (!chatMode) {
    tab.term.reset();
    if (tab === active) tab.fit.fit();
  }
  const channel = new Channel();
  let firstOutput = 0;
  channel.onmessage = (buf) => {
    if (my !== tab.gen) return;
    if (chatMode) tab.chat?.feed(buf);
    else if (tab.term) tab.term.write(new Uint8Array(buf));
    else return;
    if (tab.resumeAt) {
      firstOutput ||= performance.now();
      tab.lastOutputAt = performance.now();
    }
  };
  // Se o pi nunca mandar relatório (versão antiga?), "abrindo" não fica para sempre.
  setTimeout(() => {
    if (my === tab.gen && tab.starting) {
      tab.starting = false;
      renderAll();
    }
  }, 60_000);
  renderAll();
  if (!(await prepareCopy(tab, my))) return;
  try {
    await invoke("pty_start", {
      tab: tab.id,
      folder: tab.folder,
      project: tab.project.folder,
      generation: my,
      session: tab.sessionId ?? null,
      cols: tab.term?.cols ?? 120,
      rows: tab.term?.rows ?? 30,
      mode: chatMode ? "rpc" : null,
      onData: channel,
    });
    if (my !== tab.gen) return;
    tab.running = true;
    if (chatMode) tab.chat?.started();
    if (tab === active && !addonsPanel?.isOpen() && !panelEl.contains(document.activeElement)) focusUnit(tab);
  } catch (err) {
    if (my !== tab.gen) return;
    tab.starting = false;
    const msg = String(err);
    tab.missing = /não existe mais/.test(msg);
    tab.error = msg;
    tab.onReady?.(false);
  }
  renderAll();
}

// Conversa numa cópia: a pasta recolhida volta antes de o Pi abrir. Uma conversa gravada sem cópia
// conhecida (aba restaurada, seletor) é procurada nas cópias do projeto pelo id.
async function prepareCopy(tab, my) {
  if (!tab.copy && !tab.sessionId) return true;
  const slow = !!tab.copy;
  if (slow) { tab.preparing = true; renderOverlay(); }
  let r;
  try {
    r = await invoke("copia_preparar", { folder: tab.project.folder, cwd: tab.copy?.pasta ?? null, session: tab.copy ? null : tab.sessionId });
  } catch (err) {
    if (my !== tab.gen) return false;
    tab.preparing = false;
    // Conversa vazia numa cópia que a limpeza já apagou: nasce outra.
    if (tab.novo && tab.copy && !tab.moving) {
      createCopy(tab, { asked: true });
      return false;
    }
    Object.assign(tab, { starting: false, error: String(err) });
    tab.onReady?.(false);
    renderAll();
    return false;
  }
  if (my !== tab.gen) return false;
  tab.preparing = false;
  if (r) {
    tab.copy = r.copia;
    tab.folder = r.copia.pasta;
    refreshCopy(tab);
    if (r.scriptFalhou) {
      Object.assign(tab, { starting: false, setupFailed: r.scriptFalhou });
      renderAll();
      return false;
    }
  }
  return true;
}

async function refreshCopy(tab) {
  if (!tab?.copy) return;
  const s = await invoke("copia_estado", { cwd: tab.copy.pasta }).catch(() => null);
  if (!tabs.includes(tab)) return;
  tab.copyState = s;
  if (tab === active) renderChatBar();
}

// Enter depois do fim, ou "Tentar de novo": ação do usuário, então a contagem de quedas recomeça.
function retrySession(tab) {
  tab.crashes = [];
  tab.crashed = false;
  startSession(tab, { resume: !!tab.sessionId });
}

function exitLabel(code) {
  if (code == null) return "";
  // Códigos NTSTATUS (ex.: 0xC000013A) ficam legíveis em hexadecimal.
  return code > 0xffff ? ` (código 0x${code.toString(16).toUpperCase()})` : ` (código ${code})`;
}

function tabOf(payload) {
  const tab = tabs.find((t) => t.id === payload.tab);
  return tab && payload.generation === tab.gen ? tab : null;
}

listen("pty-addons", ({ payload }) => {
  const tab = tabOf(payload);
  if (!tab || tab.closing || tab.exited) return;
  recordAddonAck(tab, payload);
  if (tab.addonAck && !tab.terminalUsed) tab.addonKeep = false;
  if (active?.project === tab.project) addonsPanel?.refresh(); // o selo da conversa de fundo também mudou
});

listen("pty-exit", ({ payload }) => {
  const waiter = tabs.find((t) => t.id === payload.tab)?.awaitExit;
  if (waiter && waiter.gen === payload.generation) return waiter.resolve(); // troca de modo
  const tab = tabOf(payload);
  if (!tab || tab.closing) return;
  tab.onReady?.(false);
  const wasStarting = !tab.ready;
  // Chat que nem abriu (sem login ou modelo, por exemplo): diz o motivo e oferece o terminal,
  // sem reabrir sozinho repetindo o mesmo erro.
  if (tab.mode === "chat" && wasStarting) {
    Object.assign(tab, { running: false, starting: false, exited: true, exitCode: payload.code ?? null, piState: null });
    tab.snap = emptySnap(tab);
    tab.chat?.exited({ code: payload.code ?? null, startup: true });
    renderAll();
    return;
  }
  tab.running = false;
  tab.starting = false;
  tab.exited = true;
  tab.exitCode = payload.code ?? null;
  tab.piState = null;
  if (tab.trail) tab.trail.live = false;
  // Queda: terminou sozinho com erro, ou antes de o pi ficar pronto. /quit e Ctrl+D saem com 0 e
  // não contam. Uma queda reabre sozinha a mesma conversa, como o OhMyGame relança o host de
  // extensões, até 3 quedas em 5 min; aí a aba para e mostra o erro (extension-hosts.js).
  const crash = payload.code !== 0 || wasStarting;
  tab.snap = emptySnap(tab);
  if (crash) {
    const now = Date.now();
    tab.crashes = [...tab.crashes.filter((t) => now - t < CRASH_WINDOW_MS), now];
    tab.crashed = tab.crashes.length >= CRASH_LIMIT;
    if (!tab.crashed) {
      tab.chat?.exited({ code: payload.code ?? null, retrying: true });
      tab.term?.write("\x1b[?1049l\x1b[?25h");
      tab.term?.write(`\r\n\x1b[0m\x1b[33m[O estúdio caiu${exitLabel(payload.code)}. Reabrindo a conversa…]\x1b[0m\r\n`);
      const my = tab.gen;
      setTimeout(() => {
        if (my === tab.gen && tab.exited && tabs.includes(tab)) startSession(tab, { resume: !!tab.sessionId });
      }, 1000);
      renderAll();
      return;
    }
  }
  tab.chat?.exited({ code: payload.code ?? null, crashed: tab.crashed });
  // O pi pode ter morrido dentro da tela alternativa: a mensagem vai para a tela normal.
  if (crash) tab.term?.write("\x1b[?1049l\x1b[?25h");
  tab.term?.write(
    tab.crashed
      ? `\r\n\x1b[0m\x1b[31m[O estúdio caiu ${tab.crashes.length} vezes em 5 minutos${exitLabel(payload.code)}. Ele não reabre sozinho. Enter tenta de novo.]\x1b[0m\r\n`
      : `\r\n\x1b[0m\x1b[2m[O estúdio terminou${exitLabel(payload.code)}. Enter continua a conversa.]\x1b[0m\r\n`,
  );
  renderAll();
});

listen("pty-status", ({ payload }) => {
  const tab = tabOf(payload);
  // No chat, o estado vem dos eventos do protocolo (src/chat.js), não do OSC 7501.
  if (tab && tab.mode !== "chat") applyStatus(tab, payload);
});

// Estado do Pi na aba: working | blocked | done | error | idle (docs/AVISOS.md).
function applyStatus(tab, payload) {
  const state = payload.state;
  if (tab.pendingPaste && !tab.ready && tab.mode === "terminal") {
    // Texto que estava no campo do chat, levado para o editor do terminal.
    const text = tab.pendingPaste;
    tab.pendingPaste = "";
    setTimeout(() => {
      send(tab, `\x1b[200~${text}\x1b[201~`);
      tab.draft = true;
    }, 300);
  }
  if (!tab.ready) {
    tab.ready = true;
    tab.starting = false;
    if (tab.resumeAt) {
      // Tempo de reabertura: até o pi ficar pronto (e, logo depois, até a tela parar de mudar).
      const m = { folder: baseName(tab.folder), readyMs: Math.round(performance.now() - tab.resumeAt) };
      metrics.push(m);
      const started = tab.resumeAt;
      const settle = () => {
        if (performance.now() - (tab.lastOutputAt || 0) > 500) m.drawnMs = Math.round((tab.lastOutputAt || performance.now()) - started);
        else setTimeout(settle, 100);
      };
      setTimeout(settle, 100);
      tab.resumeAt = 0;
    }
  }
  if (state === "working") { tab.novo = false; tab.draft = false; tab.addonKeep = false; }
  else if (tab.copy && tab.piState === "working") {
    // O turno vira commit na cópia logo depois (copia.js, agent_settled).
    refreshCopy(tab);
    setTimeout(() => refreshCopy(tab), 2500);
  }
  // Começar outro turno não torna atual a etapa de um turno encerrado.
  if (tab.trail && !["working", "blocked"].includes(state)) tab.trail.live = false;
  // Esperando uma decisão: o tipo (question | permission | auth) e a pergunta vêm do pi (docs/AVISOS.md).
  tab.blockedKind = state === "blocked" ? (payload.kind ?? null) : null;
  tab.blockedMsg = state === "blocked" ? (payload.message ?? null) : null;
  if ((state === "done" || state === "error") && (tab !== active || document.hidden)) tab.unseen = true;
  // Fim de turno: o título do chat pode ter aparecido (primeira mensagem ou /name).
  if (state !== "working" && tab.piState === "working") queueChatRefresh(tab.project);
  // Primeira mensagem de um chat novo: o arquivo e o título aparecem já no começo do turno.
  if (state === "working" && tab.sessionId && !chatTitles.has(tab.sessionId)) queueChatRefresh(tab.project);
  tab.piState = state;
  renderAll();
}

function identifyChat(tab, id) {
  if (!id || tab.sessionId === id) return;
  if (tab.sessionId) { tab.piState = null; tab.blockedMsg = null; tab.blockedKind = null; }
  tab.sessionId = id;
  ownSessions.add(id);
  saveTabs();
  queueChatRefresh(tab.project);
  renderTabs();
}

// 7577 continua disponível sem a ponte. Durante um vínculo assinado, um 7577 atrasado
// (sem número de ordem) não pode trocar a identidade que acabou de ser confirmada.
listen("pty-session", ({ payload }) => {
  const tab = tabOf(payload);
  if (tab && !tab.exited && !tab.closing && !tab.trail?.branch) identifyChat(tab, payload.sessionId);
});
listen("pty-plan", ({ payload }) => {
  const tab = tabOf(payload);
  if (!acceptPlan(tab, payload)) return;
  if (payload.plan.kind === "restore") identifyChat(tab, payload.plan.sessionId);
  if (tab === active && panelVisible && panelTool() === "trail") renderTrail(tab, snap.sources);
});

// ---- ocupada e soltura
// "Ocupada" (docs/ABAS.md, seção 4): a aba nunca é solta e fechar pergunta antes, dizendo o motivo.
function busyReasons(tab) {
  if (!tab.running) return [];
  const r = [];
  if (tab.starting) r.push("o estúdio está abrindo");
  if (tab.piState === "working") r.push("o agente está trabalhando");
  if (tab.piState === "blocked") r.push("o agente está esperando uma resposta sua");
  if (tab.snap.sources.length || tab.snap.control) r.push("há um teste visual aberto");
  if (tab.draft) r.push("há texto digitado e não enviado");
  else if (tab.addonKeep) r.push("pode haver um rascunho no Pi");
  if (tab.snap.extra?.length) r.push(`um processo do projeto está rodando (${tab.snap.extra.join(", ")})`);
  if (celularOlhando.has(tab.id)) r.push("a conversa está aberta no celular");
  return r;
}

// Conversa sem nenhuma mensagem nem texto digitado: não vale guardar. Existe no máximo uma por
// projeto, a que está à vista; sair dela a descarta (docs/CHATS.md).
function isEmptyChat(tab) {
  if (tab.draft || tab.addonKeep || tab.moving || celularOlhando.has(tab.id)) return false;
  if (tab.piState === "working" || tab.piState === "blocked" || tab.snap.sources.length || tab.snap.control) return false;
  return tab.chat?.isEmpty() ?? tab.novo;
}
function discardEmpty(tab) {
  const copy = tab.copy;
  dropUnit(tab);
  if (!copy?.ramo) return;
  // Depois que o processo sai da pasta. Com algo dentro, a cópia fica no painel.
  setTimeout(async () => {
    const s = await invoke("copia_estado", { cwd: copy.pasta }).catch(() => null);
    if (s && !s.aTrazer && !s.pendentes) invoke("copia_remover", { cwd: copy.pasta, apagar: true, forcar: false }).catch(() => {});
  }, 4500);
}

function release(tab) {
  if (!tab.running) return;
  tab.closing = true;
  tab.gen++; // saída e avisos atrasados desta sessão são descartados
  tab.running = false;
  tab.starting = false;
  tab.released = true;
  tab.trail = null;
  tab.releasedAt = Date.now();
  tab.piState = null;
  tab.draft = false;
  tab.idleSince = null;
  invoke("pty_close", { tab: tab.id }).catch(() => {});
  disposeTerm(tab);
  disposeChat(tab);
  tab.snap = emptySnap(tab);
  tab.panel = newPanelState();
  // Chat de fundo solto sai da aba: a conversa continua no seletor (docs/CHATS.md).
  if (tab !== tab.project.current) dropUnit(tab);
  renderTabs();
}

// Tira um chat da aba do projeto: encerra o estúdio dele (se houver) e descarta o terminal.
function dropUnit(tab) {
  if (!tabs.includes(tab)) return;
  if (tab.unseen && tab.sessionId) tab.project.unseen.add(tab.sessionId);
  tab.closing = true;
  tab.gen++;
  invoke("pty_close", { tab: tab.id }).catch(() => {});
  disposeTerm(tab);
  disposeChat(tab);
  tab.el.remove();
  tabs.splice(tabs.indexOf(tab), 1);
  if (active?.project === tab.project) addonsPanel?.refresh();
}

// Como o OhMyGame: a cada varredura e ao sair de uma aba. Aba ativa e aba ocupada nunca contam.
function sweep() {
  const now = Date.now();
  const idle = [];
  for (const t of [...tabs]) {
    // Chat de fundo que terminou normalmente (/quit) sai da aba; o terminal dele ocuparia memória.
    if (!t.running && t !== active && t !== t.project.current && t.exited && t.exitCode === 0) dropUnit(t);
    if (!t.running) continue;
    if (t === active || busyReasons(t).length) {
      t.idleSince = null;
      continue;
    }
    t.idleSince ??= now;
    if (now - t.idleSince >= IDLE_MS) release(t);
    else idle.push(t);
  }
  // Além do limite, a ociosa há mais tempo é solta na hora.
  idle.sort((a, b) => b.idleSince - a.idleSince);
  while (idle.length > MAX_UNUSED) release(idle.pop());
}
setInterval(sweep, SWEEP_MS);

// ---- esperando você (docs/AVISOS.md)
const BLOCKED_TEXT = { question: "Esperando sua resposta", permission: "Esperando sua permissão", auth: "Esperando seu login" };
function needsText(t) {
  if (t.piState === "blocked") {
    const base = BLOCKED_TEXT[t.blockedKind] ?? "Esperando sua decisão";
    return t.blockedMsg ? `${base}: ${t.blockedMsg}` : base;
  }
  const help = t.snap.sources.find((s) => s.help)?.help;
  return help ? `Pediu sua ajuda na tela: ${help}` : "Precisa de você na tela";
}
function needsDetail(t) {
  const since = t.needsSince ? ` · ${agoText((Date.now() - t.needsSince) / 1000)}` : "";
  return needsText(t) + since;
}

// Cada chat que passa a esperar ganha a hora (para "há 2 min" e para ir ao mais antigo primeiro).
// A barra ganha o aviso que leva até ele, e o Windows, o ícone sobreposto e o botão piscando.
let attentionKey = "";
let baseTitle = "Estúdio";
let shownTitle = "";
function waitingUnits() {
  return tabs.filter((t) => t.needsSince).sort((a, b) => a.needsSince - b.needsSince);
}
function updateAttention() {
  const now = Date.now();
  let fresh = false;
  for (const t of tabs) {
    const needs = t.running && tabSignal(t)[0] === "needs";
    if (needs && !t.needsSince) {
      t.needsSince = now;
      fresh = true;
    } else if (!needs) t.needsSince = 0;
  }
  const waiting = waitingUnits();
  renderAttention(waiting.filter((t) => t !== active));
  setTitle();
  const key = String(waiting.length);
  if (fresh || key !== attentionKey) {
    attentionKey = key;
    invoke("attention", { waiting: waiting.length, flash: fresh }).catch(() => {});
  }
}
function renderAttention(away) {
  const btn = $("attention");
  btn.hidden = !away.length;
  if (!away.length) {
    btn.dataset.text = "";
    return;
  }
  const text = away.length === 1 ? `${unitLabel(away[0])} espera você` : `${away.length} esperam você`;
  if (btn.dataset.text !== text) {
    btn.dataset.text = text;
    $("attention-text").textContent = text;
    // Entrada visível quando o aviso muda (o olho percebe movimento na periferia).
    btn.classList.remove("arrive");
    void btn.offsetWidth;
    btn.classList.add("arrive");
  }
  btn.title = `${away.map((t) => `• ${unitLabel(t)}: ${needsDetail(t)}`).join("\n")}\n\nClique para ir até lá (Ctrl+Shift+J)`;
  btn.setAttribute("aria-label", `${text}. Ir até lá`);
}
// Vai ao chat que espera há mais tempo (fora o que está à vista); repetido, percorre todos.
function jumpToWaiting() {
  const next = waitingUnits().find((t) => t !== active);
  if (next) activate(next);
}
function setBaseTitle(title) {
  baseTitle = title;
  setTitle();
}
// "⚠ " no começo do título enquanto algum chat espera: aparece no Alt+Tab e na barra de tarefas.
function setTitle() {
  const title = (tabs.some((t) => t.needsSince) ? "⚠ " : "") + baseTitle;
  if (title === shownTitle) return;
  shownTitle = title;
  invoke("set_title", { title }).catch(() => {});
}

// ---- barra de abas
function tabSignal(t) {
  if (t.missing) return ["missing", "A pasta não existe mais"];
  if (t.error && !t.running) return ["crashed", t.error];
  if (t.crashed && !t.running) return ["crashed", `O estúdio caiu ${t.crashes.length} vezes em 5 minutos e não reabre sozinho`];
  if (t.running) {
    if (t.piState === "blocked" || t.snap.sources.some((s) => s.state === "needs" || s.help)) return ["needs", needsDetail(t)];
    if (t.snap.sources.length) return ["visual", "Teste visual aberto"];
    if (t.starting) return ["working", "Abrindo o estúdio…"];
    if (t.piState === "working") return ["working", "O agente está trabalhando"];
  }
  if (t.unseen) return ["done", "Terminou enquanto você estava em outra aba"];
  if (t.released) {
    const at = new Date(t.releasedAt || Date.now()).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return ["released", t.releasedAt ? `Solta às ${at} para liberar memória. Clique para continuar a conversa.` : "Clique para continuar a conversa."];
  }
  if (t.exited) return ["exited", "O estúdio terminou. Enter, no terminal, continua a conversa."];
  return ["idle", "Parada"];
}

const SIG_HTML = {
  visual: '<svg aria-hidden="true"><use href="#i-screen"/></svg>',
  released: '<svg aria-hidden="true"><use href="#i-moon"/></svg>',
  needs: "<b>!</b>",
  crashed: "<b>×</b>",
  missing: "<b>×</b>",
};

// Sinal da aba do projeto: o do chat à vista, a não ser que um chat de fundo peça mais atenção.
const SIG_ORDER = ["missing", "crashed", "needs", "visual", "working", "done", "released", "exited", "idle"];
const BG_SIGNALS = new Set(["needs", "visual", "working", "done"]);
const rank = (s) => SIG_ORDER.indexOf(s);
function projectSignal(p) {
  let best = p.current ? tabSignal(p.current) : ["idle", "Parada"];
  for (const t of chatsOf(p)) {
    if (t === p.current) continue;
    const s = tabSignal(t);
    if (BG_SIGNALS.has(s[0]) && rank(s[0]) < rank(best[0])) best = [s[0], `Chat “${chatName(t)}”: ${s[1]}`];
  }
  if (p.unseen.size && rank("done") < rank(best[0])) best = ["done", "Um chat terminou enquanto você estava em outro lugar"];
  return best;
}

let scrolledTo = null;
function renderTabs() {
  const bar = $("tabbar");
  const keep = new Map([...bar.children].map((el) => [el.dataset.tab, el]));
  const activeProject = active?.project ?? null;
  const els = projects.map((p) => {
    const t = p;
    let el = keep.get(t.id);
    if (!el) {
      el = document.createElement("div");
      el.className = "ptab";
      el.dataset.tab = t.id;
      el.innerHTML =
        '<button class="ptab-main" role="tab"><span class="sig"></span><span class="ptab-name"></span></button>' +
        '<button class="ptab-x"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg></button>';
      const main = el.querySelector(".ptab-main");
      const x = el.querySelector(".ptab-x");
      for (const b of [main, x]) b.addEventListener("mousedown", (e) => e.button === 0 && e.preventDefault());
      main.addEventListener("click", () => activate(projects.find((v) => v.id === t.id)?.current));
      x.addEventListener("click", (e) => {
        e.stopPropagation();
        closeProject(projects.find((v) => v.id === t.id));
      });
      // Clique do meio fecha, como nos navegadores e no Windows Terminal.
      el.addEventListener("auxclick", (e) => {
        if (e.button === 1) closeProject(projects.find((v) => v.id === t.id));
      });
      el.addEventListener("mousedown", (e) => e.button === 1 && e.preventDefault());
    }
    const [signal, text] = projectSignal(p);
    const name = baseName(t.folder);
    const selected = p === activeProject;
    el.dataset.signal = signal;
    el.setAttribute("aria-selected", String(selected));
    el.querySelector(".ptab-main").setAttribute("aria-selected", String(selected));
    el.querySelector(".ptab-name").textContent = name;
    const sig = el.querySelector(".sig");
    const html = SIG_HTML[signal] || "<i></i>";
    if (sig.dataset.kind !== signal) {
      sig.innerHTML = html;
      sig.dataset.kind = signal;
    }
    const open = chatsOf(p).length;
    el.querySelector(".ptab-main").title = [
      t.folder,
      p.current ? `Conversa: ${chatName(p.current)}` : "",
      open > 1 ? `${open} chats abertos` : "",
      text,
    ]
      .filter(Boolean)
      .join("\n");
    el.querySelector(".ptab-main").setAttribute("aria-label", `${name}: ${text}`);
    el.querySelector(".ptab-x").title = `Fechar a aba ${name} (Ctrl+Shift+W)`;
    el.querySelector(".ptab-x").setAttribute("aria-label", `Fechar a aba ${name}`);
    return el;
  });
  bar.replaceChildren(...els);
  // Só quando a aba ativa muda: o redesenho periódico não tira a barra de onde o usuário a rolou.
  if (scrolledTo !== activeProject) {
    scrolledTo = activeProject;
    bar.querySelector('.ptab[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  // Só "precisa de você" é anunciado ao leitor de tela.
  const needs = projects.filter((p) => p !== activeProject && projectSignal(p)[0] === "needs").map((p) => baseName(p.folder));
  $("tabbar").setAttribute("aria-description", needs.length ? `Esperam você: ${needs.join(", ")}` : "");
  renderChatBar();
  updateAttention();
}

function renderOverlay() {
  const ov = $("tab-overlay");
  const t = active;
  let state = null;
  if (t?.copyError) state = ["Não consegui criar a cópia", t.copyError, false, true, true, "Abrir na pasta do projeto"];
  else if (t?.setupFailed && !t.running) state = ["O script depois de criar a cópia falhou", t.setupFailed, false, true, true, "Abrir assim mesmo"];
  else if (t?.preparing && !t.moving) state = ["Preparando a cópia da conversa…", `${baseName(t.project.folder)}${t.copy?.ramo ? ` · ${t.copy.ramo}` : ""}`, true, false, false];
  else if (t?.missing) state = ["A pasta não existe mais", t.folder, false, false, true];
  else if (t?.error && !t.running) state = ["Não consegui abrir o estúdio", t.error, false, true, true];
  else if (t?.crashed && !t.running) state = ["O estúdio desta aba caiu", `Ele caiu ${t.crashes.length} vezes em 5 minutos e não reabre sozinho para não repetir o erro sem fim.`, false, true, true];
  else if (t?.starting && t.resumeAt) state = ["Continuando a conversa…", `${baseName(t.folder)} · ${chatName(t)}`, true, false, false];
  ov.hidden = !state;
  if (!state) return;
  const [title, text, spin, retry, close, anyway] = state;
  $("overlay-anyway").hidden = !anyway;
  if (anyway) $("overlay-anyway").textContent = anyway;
  $("overlay-close").textContent = anyway ? "Cancelar" : "Fechar a aba";
  ov.classList.toggle("light", spin);
  $("overlay-title").textContent = title;
  $("overlay-text").textContent = text;
  $("overlay-spin").hidden = !spin;
  $("overlay-retry").hidden = !retry;
  $("overlay-close").hidden = !close;
}

function renderAll() {
  renderTabs();
  renderOverlay();
  renderPanel();
  celular.agendar();
}

// ---- celular (docs/CELULAR.md)
let celularOlhando = new Set(); // conversas abertas em algum celular: não são soltas
function celularRetrato() {
  return projects.map((p) => ({
    id: p.id,
    pasta: p.folder,
    nome: baseName(p.folder),
    conversas: chatsOf(p).map((t) => {
      const [sinal, detalhe] = tabSignal(t);
      return {
        tab: t.id,
        sessionId: t.sessionId,
        titulo: chatName(t),
        sinal,
        detalhe,
        vivo: t.running && !t.exited,
        noPc: t === active,
      };
    }),
  }));
}
function celularProjeto(pasta) {
  let p = projects.find((x) => sameFolder(x.folder, pasta));
  if (!p) {
    p = makeProject(pasta);
    projects.push(p);
  }
  return p;
}
// Os pedidos do celular usam as mesmas funções da interface; devolvem a conversa aberta.
async function celularAcao({ tipo, pasta, sessionId, tab }) {
  if (tipo === "projeto") {
    openProject(pasta);
    return active?.id ?? null;
  }
  const p = celularProjeto(pasta);
  if (tipo === "nova") {
    // A primeira mensagem do celular não passa pelo campo do PC: a cópia é decidida ao abrir.
    const want = await needsCopy(p);
    const cur = p.current;
    if (cur && reusable(cur) && !!cur.copy === want) {
      activate(cur);
      return cur.id;
    }
    const t = makeTab(p, crypto.randomUUID());
    t.novo = true;
    tabs.push(t);
    activate(t);
    if (want) createCopy(t, { asked: false });
    else startSession(t);
    return t.id;
  }
  if (tipo === "conversa" && sessionId) {
    openChat(p, sessionId);
    return active?.id ?? null;
  }
  if (tipo === "retomar") {
    const t = tabs.find((x) => x.id === tab);
    if (!t) return null;
    if (t.exited && !t.missing) retrySession(t);
    activate(t);
    return t.id;
  }
  return null;
}
const celular = initCelular({
  retrato: celularRetrato,
  acao: celularAcao,
  olhando: (ids) => {
    celularOlhando = ids;
  },
});

// Uma entrada por projeto, com o chat que estava à vista nele (os de fundo ficam no seletor).
function saveTabs() {
  invoke("tabs_save", {
    tabs: projects.map((p) => ({ folder: p.folder, sessionId: p.current?.sessionId ?? null })),
    active: Math.max(0, projects.indexOf(active?.project)),
  }).catch(() => {});
}

// ---- trocar, abrir e fechar abas
function activate(tab) {
  if (!tab) return;
  closeMenu();
  if (chatMenuProject && chatMenuProject !== tab.project) closeChatMenu();
  const prev = active;
  if (prev && prev !== tab) showUnit(prev, false);
  active = tab;
  const was = tab.project.current;
  tab.project.current = tab;
  if (was && was !== tab && tabs.includes(was) && isEmptyChat(was)) discardEmpty(was);
  tab.unseen = false;
  if (tab.sessionId) tab.project.unseen.delete(tab.sessionId);
  if (prev?.project !== tab.project || !tab.project.list) refreshChats(tab.project);
  showUnit(tab);
  $("welcome").hidden = true;
  ps = tab.panel;
  snap = tab.snap;
  invoke("panel_set_active", { tab: tab.id }).catch(() => {});
  setBaseTitle(`${baseName(tab.project.folder)} — Estúdio`);
  if (tab.copy) refreshCopy(tab);
  if (tab.mode === "terminal" && tab.term) {
    attachWebgl(tab);
    tab.fit.fit();
    tab.term.focus();
  } else if (tab.mode === "chat") tab.chat?.focus();
  // Uma tela que apareceu com a aba de fundo: o painel abre agora, como se ela começasse agora.
  const show = ps.pendingShow;
  ps.pendingShow = null;
  if (show && snap.sources.some((s) => s.id === show)) {
    if (!ps.pinned) ps.selected = show;
    autoShow(false);
  }
  if (tab.released && !tab.crashed && !tab.missing) startSession(tab, { resume: true });
  else if (prev !== tab) onSnapshot(tab.snap, true);
  if (prev && prev !== tab) sweep(); // sair de uma aba solta a ociosa mais antiga na hora (OhMyGame)
  saveTabs();
  renderAll();
  updateWatch();
  queueLayout();
}

function cycleTab(dir) {
  if (projects.length < 2 || !active) return;
  const i = projects.indexOf(active.project);
  activate(projects[(i + dir + projects.length) % projects.length].current);
}

function openProject(folder) {
  const open = projects.find((p) => sameFolder(p.folder, folder));
  // Uma aba por pasta; os outros chats do projeto ficam no seletor de conversas.
  if (open) return activate(open.current);
  const project = makeProject(folder);
  const tab = makeTab(project, null);
  projects.push(project);
  tabs.push(tab);
  activate(tab);
  if (!tab.term && !tab.running) startSession(tab);
}

// ---- chats do projeto (docs/CHATS.md)
// Chat novo: o id nasce aqui e o estúdio abre com --session-id <id> (o arquivo só aparece depois
// da primeira mensagem). O chat anterior continua rodando; parado, é solto pela varredura.
// Se a conversa à vista ainda está vazia, é ela que serve. Numa cópia (docs/COPIAS.md) quando pedido;
// sozinha, a cópia só nasce com a primeira mensagem (copyIfNeeded). `fresh`: o Pi precisa reabrir.
function newChat(project = active?.project, { copy = false, fresh = false } = {}) {
  if (!project || project.current?.missing) return;
  closeChatMenu();
  const cur = project.current;
  if (!fresh && cur && reusable(cur) && !!cur.copy === copy) {
    activate(cur);
    focusUnit(cur);
    return;
  }
  const tab = makeTab(project, crypto.randomUUID());
  tab.novo = true;
  tabs.push(tab);
  activate(tab);
  if (copy) createCopy(tab, { asked: true });
  else startSession(tab);
}
function reusable(tab) {
  return isEmptyChat(tab) && !tab.exited && !tab.error && !tab.copyError && !tab.setupFailed && !tab.preparing;
}

// Outra conversa trabalhando agora na pasta do projeto? As deste Desktop, pelo estado; as de fora
// (um terminal), pelo arquivo. Conversa vazia, parada ou encerrada não conta.
function needsCopy(project, except = null) {
  const live = chatsOf(project).some((t) => t !== except && !t.copy && t.running && (t.piState === "working" || t.piState === "blocked"));
  return invoke("copia_precisa", { folder: project.folder, live, own: [...ownSessions] }).catch(() => false);
}

// Primeira mensagem da conversa: se outra estiver trabalhando no projeto, esta passa para uma cópia
// antes de a mensagem sair. Devolve se a mensagem pode seguir.
async function copyIfNeeded(tab, { open = true } = {}) {
  if (tab.copy || tab.noCopy || !(tab.chat?.isEmpty() ?? tab.novo)) return true;
  tab.moving = true;
  try {
    if (!(await needsCopy(tab.project, tab))) return tabs.includes(tab);
    // O aviso fica junto do campo, sem cobrir o texto que espera para seguir.
    const wait = "Outra conversa está trabalhando neste projeto. Preparando uma cópia só para esta; a mensagem segue sozinha.";
    tab.preparing = true;
    tab.chat?.hold(wait);
    renderAll();
    let r;
    try {
      r = await invoke("copia_criar", { folder: tab.project.folder });
    } catch (err) {
      tab.preparing = false;
      renderAll();
      tab.chat?.note(`Não consegui criar a cópia, então esta conversa segue na pasta do projeto. ${err}`, "warn");
      return tabs.includes(tab);
    }
    if (tabs.includes(tab) && tab.running) await stopAndWait(tab);
    if (!tabs.includes(tab)) {
      invoke("copia_remover", { cwd: r.copia.pasta, apagar: true, forcar: true }).catch(() => {});
      return false;
    }
    Object.assign(tab, { preparing: false, copy: r.copia, folder: r.copia.pasta, autoCopy: true });
    if (r.scriptFalhou) {
      Object.assign(tab, { setupFailed: r.scriptFalhou, starting: false, draft: !!tab.chat?.hasDraft() });
      renderAll();
      return false;
    }
    if (!open) return true;
    const ready = new Promise((resolve) => {
      tab.onReady = resolve;
      setTimeout(() => resolve(false), 60_000);
    });
    startSession(tab);
    tab.chat?.hold(wait); // a reabertura limpa os avisos
    tab.draft = true; // o texto continua no campo
    const ok = await ready;
    tab.onReady = null;
    refreshCopy(tab);
    return ok && tabs.includes(tab);
  } finally {
    tab.moving = false;
    tab.chat?.hold(null);
  }
}

async function createCopy(tab, { asked }) {
  Object.assign(tab, { preparing: true, copyError: null, setupFailed: null });
  renderAll();
  let r;
  try {
    r = await invoke("copia_criar", { folder: tab.project.folder });
  } catch (err) {
    if (!tabs.includes(tab)) return;
    tab.preparing = false;
    // A automática que falha (disco, ramo sem commit) segue na pasta do projeto, como antes.
    if (asked) { tab.copyError = String(err); renderAll(); } else startSession(tab);
    return;
  }
  if (!tabs.includes(tab)) return invoke("copia_remover", { cwd: r.copia.pasta, apagar: true, forcar: true }).catch(() => {});
  Object.assign(tab, { preparing: false, copy: r.copia, folder: r.copia.pasta });
  if (r.scriptFalhou) { tab.setupFailed = r.scriptFalhou; renderAll(); return; }
  startSession(tab);
}

// "Cancelar" na cópia que não abriu: volta a outro chat do projeto, e a cópia nova e vazia sai.
function cancelCopyTab(tab) {
  const p = tab.project;
  const copy = tab.novo ? tab.copy : null;
  if (tab.autoCopy) {
    // A cópia veio sozinha: a conversa volta à pasta do projeto, com o texto ainda no campo.
    Object.assign(tab, { copy: null, copyState: null, folder: p.folder, setupFailed: null, autoCopy: false, noCopy: true });
    startSession(tab);
    tab.draft = !!tab.chat?.hasDraft();
    if (copy) invoke("copia_remover", { cwd: copy.pasta, apagar: true, forcar: true }).catch(() => {});
    return renderAll();
  }
  tab.novo = false; // quem apaga a cópia é esta função
  const other = chatsOf(p).find((t) => t !== tab);
  if (other) activate(other);
  else {
    const t = makeTab(p, null);
    tabs.push(t);
    activate(t);
    startSession(t);
  }
  dropUnit(tab);
  if (copy) invoke("copia_remover", { cwd: copy.pasta, apagar: true, forcar: true }).catch(() => {});
  renderAll();
}

// Abre uma conversa do seletor: a unidade dela, se estiver aberta; senão volta à conversa.
function openChat(project, sessionId, copyFolder = null) {
  closeChatMenu();
  const open = chatsOf(project).find((t) => t.sessionId === sessionId);
  if (open) return activate(open);
  const tab = makeTab(project, sessionId, copyFolder ? { pasta: copyFolder } : null);
  tab.released = true; // activate liga o estúdio na mesma conversa
  tabs.push(tab);
  activate(tab);
}

const chatRefreshTimers = new Map();
async function refreshChats(project) {
  const list = await invoke("chat_list", { folder: project.folder }).catch(() => null);
  if (!list || !projects.includes(project)) return;
  project.list = list;
  for (const c of list) if (c.title) chatTitles.set(c.id, c.title);
  renderTabs();
  if (chatMenuProject === project) renderChatMenu();
}
function queueChatRefresh(project) {
  if (!project) return;
  clearTimeout(chatRefreshTimers.get(project.id));
  chatRefreshTimers.set(
    project.id,
    setTimeout(() => {
      chatRefreshTimers.delete(project.id);
      refreshChats(project);
    }, 1500),
  );
}

function closeTab(tab) {
  if (tab) closeProject(tab.project);
}

// Fechar a aba encerra seus chats e o terminal manual, se tiver sido aberto.
async function closeProject(project) {
  if (!project || !projects.includes(project)) return;
  const busy = chatsOf(project)
    .map((t) => [t, busyReasons(t)])
    .filter(([, r]) => r.length);
  // Terminal só parado no prompt não pergunta, como um chat ocioso.
  const shellRunning = await shellBusy(project);
  if (!projects.includes(project)) return;
  if (busy.length || shellRunning.length) {
    const name = baseName(project.folder);
    const details = busy.length === 0 ? "" : busy.length === 1 && chatsOf(project).length === 1
      ? `Em “${name}”, ${busy[0][1].join(", ")}.`
      : `Em “${name}”:\n\n${busy.map(([t, r]) => `• ${chatName(t)}: ${r.join(", ")}`).join("\n")}`;
    const what = [details, shellRunning.length && `O Terminal de “${name}” está rodando: ${shellRunning.join(", ")}.`].filter(Boolean).join("\n\n");
    const ok = await invoke("confirm", {
      title: "Fechar a aba",
      message: `${what}\n\nFechar a aba encerra ${shellRunning.length ? "o Terminal e " : ""}os estúdios dela. As conversas ficam salvas.`,
      ok: "Fechar a aba",
      cancel: "Cancelar",
    }).catch(() => false);
    if (!ok) return focusToolInput();
    if (!projects.includes(project)) return;
  }
  const wasActive = active?.project === project;
  if (wasActive) active = null;
  project.shell?.dispose();
  for (const t of chatsOf(project)) dropUnit(t);
  if (chatMenuProject === project) closeChatMenu();
  const i = projects.indexOf(project);
  projects.splice(i, 1);
  if (wasActive) {
    const next = projects[i] || projects[i - 1];
    if (next) activate(next.current);
    else showWelcome();
  }
  saveTabs();
  renderAll();
}

// ---- fechar a janela: avisa sobre conversas ocupadas e terminais que serão encerrados
listen("close-requested", async () => {
  invoke("close_ack").catch(() => {});
  const busy = tabs.map((t) => [t, busyReasons(t)]).filter(([, r]) => r.length);
  const shells = (await Promise.all(projects.map(async (p) => [p, await shellBusy(p)]))).filter(([, r]) => r.length);
  if (!busy.length && !shells.length) return invoke("app_exit").catch(() => {});
  const lines = [
    ...busy.map(([t, r]) => `• ${unitLabel(t)}: ${r.join(", ")}`),
    ...shells.map(([p, r]) => `• ${baseName(p.folder)}: Terminal rodando ${r.join(", ")}`),
  ].join("\n");
  const ok = await invoke("confirm", {
    title: "Fechar o Estúdio",
    message: `Antes de fechar:\n\n${lines}\n\nFechar a janela encerra ${shells.length ? "os terminais e " : ""}os estúdios. As conversas ficam salvas e as abas voltam ao reabrir.`,
    ok: "Fechar o Estúdio",
    cancel: "Cancelar",
  }).catch(() => false);
  if (ok) invoke("app_exit").catch(() => {});
  else {
    invoke("close_cancel").catch(() => {});
    focusToolInput();
  }
});

// ---- tela inicial e menu "+" (abrir pasta e recentes)
function showWelcome(error = "") {
  $("welcome").hidden = false;
  $("welcome-error").hidden = !error;
  $("welcome-error").textContent = error;
  setBaseTitle("Estúdio");
  ps = newPanelState();
  snap = emptySnap(null);
  invoke("panel_set_active", { tab: null }).catch(() => {});
  fillRecents($("welcome-recent"));
  $("welcome-btn").focus();
  renderAll();
  updateWatch();
}

function agoText(seconds) {
  if (seconds < 5) return "agora";
  if (seconds < 60) return `há ${Math.floor(seconds / 5) * 5} s`;
  if (seconds < 3600) return `há ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `há ${Math.floor(seconds / 3600)} h`;
  return `há ${Math.floor(seconds / 86400)} d`;
}

async function fillRecents(box) {
  const items = box.querySelector(".recent-items");
  const list = await invoke("recent_list").catch(() => []);
  box.hidden = !list.length && box.id === "welcome-recent";
  if (!list.length) {
    items.innerHTML = '<p class="recent-empty">Nenhum projeto aberto ainda.</p>';
    return;
  }
  items.replaceChildren(
    ...list.map((r) => {
      const b = document.createElement("button");
      b.className = "menu-item recent";
      b.setAttribute("role", "menuitem");
      const open = projects.some((p) => sameFolder(p.folder, r.folder));
      const when = open ? "aberta" : r.lastMs ? agoText((Date.now() - r.lastMs) / 1000) : "";
      b.innerHTML = '<span class="mi-top"><span class="mi-name"></span><span class="mi-when"></span></span><span class="mi-sub"></span><span class="mi-path"></span>';
      b.querySelector(".mi-name").textContent = r.name;
      b.querySelector(".mi-when").textContent = r.exists ? when : "a pasta não existe mais";
      b.querySelector(".mi-when").classList.toggle("open", open);
      b.querySelector(".mi-sub").textContent = r.title ? `“${r.title}”` : "Sem conversa ainda";
      b.querySelector(".mi-path").textContent = r.folder;
      b.title = r.folder;
      b.disabled = !r.exists;
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => {
        closeMenu();
        openProject(r.folder);
      });
      return b;
    }),
  );
}

function openMenu() {
  const menu = $("menu");
  if (!menu.hidden) return closeMenu();
  const r = $("new-tab").getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 448))}px`;
  menu.style.top = `${r.bottom + 4}px`;
  menu.hidden = false;
  $("new-tab").setAttribute("aria-expanded", "true");
  menu.querySelector(".open-folder").focus();
  fillRecents(menu.querySelector(".recent-list"));
}
function closeMenu(refocus = false) {
  if ($("menu").hidden) return;
  $("menu").hidden = true;
  $("new-tab").setAttribute("aria-expanded", "false");
  if (refocus) focusUnit(active);
}
// Setas e Esc nos dois menus ("+" e conversas).
function menuKeys(menu, close) {
  menu.addEventListener("keydown", (e) => {
    const items = [...menu.querySelectorAll(".menu-item:not(:disabled)")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = items.length;
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + n) % n]?.focus();
    }
  });
}
menuKeys($("menu"), closeMenu);
menuKeys($("chat-menu"), closeChatMenu);
menuKeys($("tool-menu"), closeToolMenu);
document.addEventListener("mousedown", (e) => {
  if (!$("menu").hidden && !$("menu").contains(e.target) && !$("new-tab").contains(e.target)) closeMenu();
  if (!$("chat-menu").hidden && !$("chat-menu").contains(e.target) && !$("chat-btn").contains(e.target)) closeChatMenu();
  if (!$("tool-menu").hidden && !$("tool-menu").contains(e.target) && !$("tool-add").contains(e.target)) closeToolMenu();
});

// ---- seletor de conversas do projeto ativo (docs/CHATS.md)
// O botão mostra o chat à vista e acende quando outro chat do projeto pede atenção.
function renderChatBar() {
  const p = active?.project;
  $("chat-bar").hidden = !p;
  if (!p) return;
  const name = chatName(active);
  $("chat-title").textContent = name;
  const others = chatsOf(p).filter((t) => t !== active).map((t) => tabSignal(t)[0]);
  let sig = ["needs", "visual", "working", "done"].find((s) => others.includes(s)) ?? "";
  if (!sig && p.unseen.size) sig = "done";
  const btn = $("chat-btn");
  btn.dataset.signal = sig;
  const hint = { needs: "Outro chat precisa de você", visual: "Outro chat está com um teste visual", working: "Outro chat está trabalhando", done: "Outro chat terminou" }[sig];
  btn.title = [`Conversa: ${name}`, hint, "Conversas deste projeto (Ctrl+Shift+E)"].filter(Boolean).join("\n");
  btn.setAttribute("aria-label", `Conversa: ${name}${hint ? `. ${hint}` : ""}. Trocar de conversa`);
  $("new-chat").disabled = !!active.missing;
  const toTerm = active.mode === "chat";
  const mb = $("mode-btn");
  $("mode-label").textContent = toTerm ? "Terminal" : "Chat";
  mb.title = toTerm ? "Abrir esta conversa no terminal clássico (Ctrl+Shift+M)" : "Voltar esta conversa ao chat (Ctrl+Shift+M)";
  mb.setAttribute("aria-label", toTerm ? "Abrir no terminal" : "Voltar ao chat");
  mb.disabled = !!active.missing || active.switching;
  renderCopyBar();
  if (chatMenuProject) renderChatMenu(); // estados ao vivo na lista aberta (só redesenha se mudou)
}

const CHAT_STATE = {
  needs: "espera você",
  visual: "teste visual",
  working: "trabalhando",
  done: "terminou",
  idle: "aberta",
  released: "solta",
  exited: "terminou",
  crashed: "caiu",
  missing: "sem pasta",
};

let chatMenuProject = null;
function openChatMenu() {
  const p = active?.project;
  if (!p) return;
  if (!$("chat-menu").hidden) return closeChatMenu(true);
  closeMenu();
  chatMenuProject = p;
  const menu = $("chat-menu");
  const r = $("chat-btn").getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 448))}px`;
  menu.style.top = `${r.bottom + 4}px`;
  menu.hidden = false;
  $("chat-btn").setAttribute("aria-expanded", "true");
  renderChatMenu();
  menu.querySelector(".new-chat-item").focus();
  refreshChats(p);
}
function closeChatMenu(refocus = false) {
  if ($("chat-menu").hidden) return;
  $("chat-menu").hidden = true;
  chatMenuProject = null;
  $("chat-btn").setAttribute("aria-expanded", "false");
  if (refocus) focusUnit(active);
}

// Chats abertos sem arquivo ainda (novos) primeiro; depois as conversas do disco, mais recentes antes.
function renderChatMenu() {
  const p = chatMenuProject;
  if (!p) return;
  const menu = $("chat-menu");
  const focused = [...menu.querySelectorAll(".menu-item")].indexOf(document.activeElement);
  $("chat-menu-title").textContent = `Conversas · ${baseName(p.folder)}`;
  const live = chatsOf(p);
  const list = p.list ?? [];
  const onDisk = new Set(list.map((c) => c.id));
  const rows = [
    ...live.filter((t) => !t.sessionId || !onDisk.has(t.sessionId)).map((t) => ({ unit: t, id: t.sessionId, title: chatName(t), lastMs: null, branch: t.copy?.ramo })),
    ...list.map((c) => ({ unit: live.find((t) => t.sessionId === c.id), id: c.id, title: c.title || "Sem mensagens ainda", lastMs: c.lastMs, folder: c.folder, branch: c.branch })),
  ];
  const items = menu.querySelector(".chat-items");
  // Nada mudou: os botões ficam (um refresh no meio de um clique não o perde).
  const key = JSON.stringify([!!p.list, active?.id, rows.map((r) => [r.unit?.id, r.id, r.title, r.unit ? tabSignal(r.unit)[0] : p.unseen.has(r.id), r.lastMs && Math.floor((Date.now() - r.lastMs) / 60000)])]);
  if (items.dataset.key === key) return;
  items.dataset.key = key;
  if (!rows.length) {
    items.innerHTML = `<p class="recent-empty">${p.list ? "Nenhuma conversa salva ainda." : "Lendo as conversas…"}</p>`;
  } else {
    items.replaceChildren(
      ...rows.map((row) => {
        const b = document.createElement("button");
        b.className = "menu-item chat-item";
        b.setAttribute("role", "menuitemradio");
        b.setAttribute("aria-checked", String(row.unit === active));
        b.innerHTML = '<span class="sig"></span><span class="mi-name"></span><span class="mi-tag" hidden>cópia</span><span class="mi-when"></span>';
        if (row.branch) {
          const tag = b.querySelector(".mi-tag");
          tag.hidden = false;
          tag.title = `Trabalha numa cópia do projeto, no ramo ${row.branch}`;
        }
        let signal = "";
        let when;
        if (row.unit === active) when = "à vista";
        else if (row.unit) {
          signal = tabSignal(row.unit)[0];
          when = CHAT_STATE[signal] ?? "aberta";
        } else if (row.id && p.unseen.has(row.id)) {
          signal = "done";
          when = "terminou";
        } else when = row.lastMs ? agoText((Date.now() - row.lastMs) / 1000) : "";
        b.dataset.signal = row.unit === active ? "current" : signal;
        b.querySelector(".sig").innerHTML = SIG_HTML[signal] || "<i></i>";
        b.querySelector(".mi-name").textContent = row.title;
        b.querySelector(".mi-when").textContent = when;
        b.title = signal === "needs" ? `${row.title}\n${needsDetail(row.unit)}` : row.title;
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("click", () => {
          if (row.unit) {
            closeChatMenu();
            activate(row.unit);
          } else openChat(p, row.id, row.folder ?? null);
        });
        return b;
      }),
    );
  }
  if (focused >= 0) menu.querySelectorAll(".menu-item")[focused]?.focus();
}
$("chat-menu").querySelector(".new-chat-item").addEventListener("click", () => newChat(chatMenuProject ?? undefined));
$("chat-menu").querySelector(".new-copy-item").addEventListener("click", () => newChat(chatMenuProject ?? undefined, { copy: true }));
$("chat-menu").querySelector(".copies-item").addEventListener("click", () => {
  const p = chatMenuProject ?? active?.project;
  closeChatMenu();
  if (p) copiasPanel.open(p);
});
$("menu").querySelector(".open-folder").addEventListener("click", () => {
  closeMenu();
  chooseFolder();
});

let picking = false;
async function chooseFolder() {
  if (picking) return;
  picking = true;
  $("welcome-btn").disabled = true;
  $("welcome-btn").textContent = "Abrindo o seletor de pasta…";
  $("new-tab").disabled = true;
  const picked = await invoke("pick_folder").catch(() => null);
  picking = false;
  $("welcome-btn").disabled = false;
  $("welcome-btn").textContent = "Abrir pasta do projeto";
  $("new-tab").disabled = false;
  if (!picked) return active ? focusUnit(active) : $("welcome-btn").focus();
  openProject(picked);
}

$("overlay-retry").addEventListener("click", async () => {
  const t = active;
  if (!t) return;
  if (t.copyError) return createCopy(t, { asked: true });
  if (!t.setupFailed) return retrySession(t);
  t.preparing = true;
  t.setupFailed = null;
  renderAll();
  const out = await invoke("copia_script", { cwd: t.copy.pasta }).catch((e) => String(e));
  if (!tabs.includes(t)) return;
  t.preparing = false;
  if (out) { t.setupFailed = out; renderAll(); } else startSession(t);
});
$("overlay-anyway").addEventListener("click", () => {
  const t = active;
  if (!t) return;
  // Sem cópia: a conversa abre na pasta do projeto, como antes. Com o script falho: abre na cópia.
  if (t.copyError) t.copyError = null;
  else t.setupFailed = null;
  startSession(t);
});
$("overlay-close").addEventListener("click", () => {
  if (!active) return;
  if (active.copyError || active.setupFailed) cancelCopyTab(active);
  else closeTab(active);
});

// ---- cópia da conversa à vista: o ramo e o caminho de volta (docs/COPIAS.md)
const copiasPanel = createCopias({
  onChanged: (p) => { refreshChats(p); for (const t of chatsOf(p)) refreshCopy(t); },
});
function copyBusy(t) {
  if (!t.running || t.piState === "working" || t.piState === "blocked") return "Espere o agente desta conversa terminar.";
  if (t.draft) return "Há texto digitado nesta conversa. Envie ou apague antes.";
  return "";
}
function renderCopyBar() {
  const t = active;
  const c = t?.copy;
  $("copy-bar").hidden = !c?.ramo;
  if (!c?.ramo) return closeCopyMenu();
  const s = t.copyState;
  $("copy-branch").textContent = c.ramo;
  $("copy-badge").title = `Esta conversa trabalha numa cópia do projeto, no ramo ${c.ramo}.\n${c.pasta}`;
  const bring = $("copy-bring");
  const busy = copyBusy(t);
  bring.disabled = !s || !s.aTrazer || !!busy;
  bring.textContent = s?.aTrazer ? `Trazer para o projeto (${s.aTrazer})` : "Trazer para o projeto";
  bring.title = !s ? "Lendo o estado da cópia…"
    : !s.aTrazer ? `Nada novo para trazer ao ${s.alvo}.`
    : busy || `Pede ao agente desta conversa para juntar ${s.aTrazer === 1 ? "1 commit" : `${s.aTrazer} commits`} de ${c.ramo} no ${s.alvo} da pasta do projeto.`;
  const menu = $("copy-menu");
  const up = menu.querySelector('[data-act="update"]');
  up.querySelector(".mi-name").textContent = `Atualizar com ${s?.alvo || "o projeto"}`;
  up.disabled = !s || !s.atras || !!busy;
  up.title = !s ? "" : !s.atras ? `A cópia já tem tudo do ${s.alvo}.` : busy || `Pede ao agente para juntar ${s.atras === 1 ? "1 commit novo" : `${s.atras} commits novos`} do ${s.alvo} na cópia.`;
  const pr = menu.querySelector('[data-act="pr"]');
  pr.hidden = !s?.github;
  pr.disabled = !s?.aTrazer || !!busy;
  pr.title = busy || (s?.aTrazer ? `Push de ${c.ramo} e PR para ${s.alvo}.` : "Nada novo para o PR.");
}
function copyPrompt(kind, t) {
  const c = t.copy, alvo = t.copyState?.alvo || c.base, proj = t.project.folder;
  if (kind === "bring") return `Traga o trabalho desta conversa para o projeto: faça o merge do ramo ${c.ramo} no ramo ${alvo} da pasta ${proj} (git -C "${proj}" merge --no-ff ${c.ramo}). Se houver conflito, junte primeiro ${alvo} neste ramo aqui na cópia, resolva e commite, e só então faça o merge. Se alterações não commitadas na pasta do projeto impedirem o merge, pare e me diga quais são. Não faça push.`;
  if (kind === "update") return `Atualize esta cópia com o projeto: faça git merge ${alvo} aqui, resolva os conflitos se houver e commite.`;
  return `Crie um PR deste trabalho: faça push do ramo ${c.ramo} para o origin e abra o PR para ${alvo} com gh pr create --base ${alvo}, com título e descrição do que foi feito nesta conversa.`;
}
// O pedido vai ao agente da própria conversa, como os botões de Git do Cezar.
function askCopyAgent(kind) {
  const t = active;
  if (!t?.copy || copyBusy(t)) return;
  closeCopyMenu();
  if (t.mode === "chat") {
    t.chat?.prompt(copyPrompt(kind, t));
    return focusUnit(t);
  }
  send(t, `\x1b[200~${copyPrompt(kind, t)}\x1b[201~`);
  setTimeout(() => send(t, "\r"), 120);
  t.term?.focus();
}
function closeCopyMenu() {
  if ($("copy-menu").hidden) return;
  $("copy-menu").hidden = true;
  $("copy-more").setAttribute("aria-expanded", "false");
}
$("copy-bring").addEventListener("click", () => askCopyAgent("bring"));
$("copy-more").addEventListener("click", () => {
  const menu = $("copy-menu");
  if (!menu.hidden) return closeCopyMenu();
  refreshCopy(active);
  const r = $("copy-more").getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 268))}px`;
  menu.style.top = `${r.bottom + 4}px`;
  menu.hidden = false;
  $("copy-more").setAttribute("aria-expanded", "true");
  menu.querySelector(".menu-item:not(:disabled):not([hidden])")?.focus();
});
$("copy-menu").addEventListener("click", (e) => {
  const act = e.target.closest(".menu-item")?.dataset.act;
  if (!act || e.target.closest(".menu-item").disabled) return;
  if (act === "update" || act === "pr") return askCopyAgent(act);
  closeCopyMenu();
  if (act === "folder") invoke("open_folder", { folder: active.copy.pasta }).catch(() => {});
  if (act === "panel") copiasPanel.open(active.project);
});
document.addEventListener("mousedown", (e) => {
  if (!$("copy-menu").hidden && !$("copy-menu").contains(e.target) && !$("copy-more").contains(e.target)) closeCopyMenu();
});
$("copy-menu").addEventListener("keydown", (e) => { if (e.key === "Escape") { closeCopyMenu(); $("copy-more").focus(); } });

// ------------------------------------------------------------------ painel: a tela que o agente da aba ativa testa
// O painel mostra uma fonte por vez: o navegador do Playwright ou a área de trabalho (camada do
// BgDesk) da aba ativa. Abre sozinho quando um teste visual começa; nunca fecha sozinho. Se o
// usuário o fecha, só um pedido de ajuda o reabre, até a próxima sessão da aba.
const panelEl = $("panel");
const splitter = $("splitter");
const MIN_PANEL = 320;
const MIN_TERM = 420;
let panelVisible = true;
let panelWidth = 560;

let snap = emptySnap(null);
let snapAt = Date.now();
let ps = newPanelState(); // estado do painel da aba ativa (o objeto é da aba)
const lastFrame = new Map();

function clampWidth(w) {
  const max = Math.max(MIN_PANEL, document.body.clientWidth - MIN_TERM);
  return Math.round(Math.min(Math.max(w, MIN_PANEL), max));
}
function applyPanelWidth(w) {
  document.documentElement.style.setProperty("--panel-w", `${clampWidth(w)}px`);
}

function fitActive() {
  if (active?.term && !active.el.hidden) active.fit.fit();
  if (panelVisible && usingTerminal()) active.project.shell?.fitIfVisible();
}

// Trilha e telas acompanham o chat. O shell continua pertencendo à pasta. Nenhum plano
// seleciona ferramenta; um visualizador nativo já aberto permanece na sua própria vista.
const renderTrail = createTrailView($);
function panelTool() {
  return snap.control || takeOpening ? "bgdesk" : active?.project.tool ?? "trail";
}
function usingTerminal() {
  return panelTool() === "terminal" && !!active?.project.shell;
}

// Motivo para não abrir o Terminal agora, ou "".
function terminalBlocked() {
  if (!active?.project) return "Abra um projeto para usar o Terminal";
  if (snap.control || takeOpening) return "Volte ao painel do BgDesk antes de abrir o Terminal";
  return "";
}

function focusToolInput() {
  const shell = active?.project.shell;
  if (panelVisible && usingTerminal() && shell) shell.focus();
  else focusUnit(active);
}

function shellInView(project) {
  return panelVisible && active?.project === project && usingTerminal();
}

// "Projeto Alfa › subpasta" quando o shell está dentro do projeto; senão, o caminho inteiro.
function shellPlace(project, cwd) {
  const root = project.folder.replace(/[\\/]+$/, "");
  const name = baseName(project.folder);
  if (!cwd || cwd.toLowerCase() === root.toLowerCase()) return [name, ""];
  if (cwd.toLowerCase().startsWith(`${root.toLowerCase()}\\`)) return [name, ` › ${cwd.slice(root.length + 1).replaceAll("\\", " › ")}`];
  return [cwd, ""];
}

function shellStatus(shell) {
  if (!shell) return ["", ""];
  if (shell.phase === "running" && !shell.ready) return ["Abrindo…", ""];
  if (shell.phase === "running") return shell.activity.length ? [`Rodando: ${shell.activity.join(", ")}`, "busy"] : ["Pronto", ""];
  return [({ idle: "", starting: "Abrindo…", exited: "Encerrado", failed: "Não abriu", released: "Liberado por falta de uso" })[shell.phase], ""];
}

function renderTools() {
  const project = active?.project;
  const tool = panelTool(), terminal = tool === "terminal";
  for (const name of ["trail", "bgdesk", "terminal"]) {
    const selected = name === tool, tab = $(`tool-${name}`);
    $(`tool-${name}-pane`).hidden = !selected;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  $("tool-trail").disabled = !!snap.control || takeOpening;
  $("tool-trail").title = $("tool-trail").disabled ? "Volte do visualizador para acompanhar as etapas" : "Etapas desta conversa";
  if (panelVisible && tool === "trail") renderTrail(active, snap.sources);
  const blocked = terminalBlocked();
  $("tool-terminal").disabled = !!blocked;
  $("tool-terminal").title = blocked || "Terminal na pasta do projeto";
  $("tool-add").disabled = !project;
  $("tool-terminal-wrap").hidden = !project?.shell;
  if (!$("tool-menu").hidden) renderToolMenu();
  const needsHelp = snap.sources.some((source) => source.help);
  const badge = $("tool-bgdesk-badge");
  badge.hidden = tool === "bgdesk" || !snap.sources.length;
  badge.dataset.kind = needsHelp ? "needs" : "live";
  badge.textContent = needsHelp ? "Precisa de você" : "Tela aberta";
  const shell = project?.shell;
  // Fora da aba Terminal, ela avisa o que acontece lá dentro.
  const tBadge = $("tool-terminal-badge");
  const running = shell?.phase === "running" && shell.activity.length;
  tBadge.hidden = terminal || !(running || shell?.finished);
  tBadge.dataset.kind = running ? "live" : "done";
  tBadge.textContent = running ? "Rodando" : "Terminou";
  $("shell-close").hidden = !shell;
  for (const p of projects) {
    if (!p.shell) continue;
    p.shell.el.hidden = p !== project;
    p.shell.setShown(shellInView(p));
  }
  if (!terminal) return;
  if (shellInView(project)) shell?.seen();
  const [place, rel] = shellPlace(project, shell.cwd);
  $("shell-project").textContent = place;
  if (rel) $("shell-project").append(Object.assign(document.createElement("span"), { className: "rel", textContent: rel }));
  $("shell-project").title = `Pasta atual: ${shell.cwd ?? project.folder}`;
  const [status, kind] = shellStatus(shell);
  $("shell-status").textContent = status;
  $("shell-status").title = status;
  $("shell-status").dataset.kind = kind;
  $("shell-error").hidden = !shell.problem;
  $("shell-error").textContent = shell.problem;
  $("shell-restart").hidden = !["failed", "exited", "released"].includes(shell.phase);
  $("shell-restart").title = shell.phase === "released" && shell.cwd ? `Reabrir em ${shell.cwd} (Enter)` : "Reabrir na pasta do projeto (Enter)";
}

function createShell(project) {
  project.shell = createProjectTerminal({
    project, host: $("shell-host"), fontFamily: FONT, theme, onKey: handleTermKey, openLink,
    onChange: () => { if (active?.project === project) renderTools(); },
  });
  return project.shell;
}

function openShell(project) {
  const shell = project.shell ?? createShell(project);
  renderPanel();
  queueLayout();
  if (shell.phase === "idle") shell.start();
  shell.focus();
}

// Comandos rodando agora (conferência na hora, para o aviso de fechar não usar um estado velho).
async function shellBusy(project) {
  const shell = project.shell;
  if (shell?.phase !== "running") return [];
  return shell.refreshActivity(shellInView(project));
}

// Fechar sem comando rodando é imediato (nada se perde além da saída); com comando, pergunta.
async function closeShell(project) {
  if (!project?.shell) return;
  const busy = await shellBusy(project);
  if (busy.length) {
    const ok = await invoke("confirm", {
      title: "Fechar o Terminal",
      message: `Ainda está rodando no Terminal de “${baseName(project.folder)}”: ${busy.join(", ")}.\n\nFechar o Terminal encerra esse processo.`,
      ok: "Fechar o Terminal",
      cancel: "Cancelar",
    }).catch(() => false);
    if (!ok) return focusToolInput();
  }
  if (!project.shell) return;
  const wasInView = shellInView(project);
  project.shell.dispose();
  project.shell = null;
  // Fechar um shell de fundo não tira quem está lendo de sua ferramenta.
  if (project.tool === "terminal") project.tool = project.beforeTerminal ?? "trail";
  renderPanel();
  updateWatch();
  queueLayout();
  if (wasInView) focusUnit(active);
}

// ---- menu "+" das ferramentas
function renderToolMenu() {
  $("tool-menu").querySelector('[data-tool="trail"]').disabled = $("tool-trail").disabled;
  const item = $("tool-menu").querySelector('[data-tool="terminal"]');
  const blocked = terminalBlocked();
  item.disabled = !!blocked;
  item.title = blocked || (active?.project.shell ? "Mostrar o terminal aberto" : "Abrir um PowerShell na pasta do projeto");
  item.querySelector(".mi-when").textContent = active?.project.shell ? "aberto" : "";
}
function openToolMenu() {
  const menu = $("tool-menu");
  if (!menu.hidden) return closeToolMenu(true);
  if (!active?.project) return;
  closeMenu();
  closeChatMenu();
  renderToolMenu();
  menu.hidden = false;
  const r = $("tool-add").getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${r.bottom + 4}px`;
  $("tool-add").setAttribute("aria-expanded", "true");
  menu.querySelector(".menu-item:not(:disabled)")?.focus();
}
function closeToolMenu(refocus = false) {
  if ($("tool-menu").hidden) return;
  $("tool-menu").hidden = true;
  $("tool-add").setAttribute("aria-expanded", "false");
  if (refocus) $("tool-add").focus();
}
$("tool-add").addEventListener("click", openToolMenu);
for (const item of $("tool-menu").querySelectorAll(".menu-item")) {
  item.addEventListener("mousedown", (e) => e.preventDefault());
  item.addEventListener("click", () => {
    closeToolMenu();
    selectPanelTool(item.dataset.tool);
    if (item.dataset.tool !== "terminal") $(`tool-${item.dataset.tool}`).focus();
  });
}

// A cada poucos segundos: o que roda em cada terminal e a liberação dos parados há 5 min fora de vista.
async function pollShells() {
  for (const p of projects) {
    const shell = p.shell;
    if (shell?.phase !== "running") continue;
    const busy = await shell.refreshActivity(shellInView(p));
    if (shellInView(p)) shell.seen();
    else if (!busy.length && p.shell === shell && Date.now() - shell.lastUse >= SHELL_IDLE_MS) shell.release();
  }
}
setInterval(() => void pollShells(), SHELL_POLL_MS);

function selectPanelTool(tool) {
  const project = active?.project;
  if (!project || (tool === "terminal" && terminalBlocked()) || (tool === "trail" && (snap.control || takeOpening))) return;
  if (tool === "terminal" && project.tool !== tool) project.beforeTerminal = project.tool;
  project.tool = tool;
  if (tool === "terminal") openShell(project);
  else renderPanel();
  updateWatch();
  queueLayout();
}

$("tool-trail").addEventListener("click", () => selectPanelTool("trail"));
$("trail-question").addEventListener("click", () => focusUnit(active));
$("trail-screen").addEventListener("click", () => {
  const help = snap.sources.find(s => s.help);
  if (help) { ps.selected = help.id; ps.pinned = true; }
  selectPanelTool("bgdesk");
  if (help) openControl("help");
});
$("tool-bgdesk").addEventListener("click", () => selectPanelTool("bgdesk"));
$("tool-terminal").addEventListener("click", () => selectPanelTool("terminal"));
$("panel-tools").addEventListener("keydown", (e) => {
  const choices = [...$("panel-tools").querySelectorAll('[role="tab"]:not(:disabled)')].filter(b => !b.closest("[hidden]"));
  const at = choices.indexOf(document.activeElement);
  if (at < 0) return;
  const next = e.key === "Home" ? choices[0] : e.key === "End" ? choices.at(-1) :
    e.key === "ArrowRight" ? choices[(at + 1) % choices.length] : e.key === "ArrowLeft" ? choices.at(at - 1) : null;
  if (next) {
    e.preventDefault();
    next.focus();
  }
});
$("shell-restart").addEventListener("click", () => {
  const shell = active?.project.shell;
  shell?.start({ resume: shell.phase === "released" });
  shell?.focus();
});
$("shell-close").addEventListener("click", () => closeShell(active?.project));
$("tool-terminal").addEventListener("keydown", (e) => {
  if (e.key === "Delete" && active?.project.shell) {
    e.preventDefault();
    closeShell(active.project);
  }
});
listen("shell-exit", ({ payload }) => projects.find((p) => p.id === payload.project)?.shell?.onExit(payload));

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
    else fitActive();
  });
}
let dragFitTimer = 0;
function fitDuringDrag() {
  if (!dragFitTimer) dragFitTimer = setTimeout(() => { dragFitTimer = 0; fitActive(); }, 100);
}
new ResizeObserver(queueLayout).observe($("body"));
new ResizeObserver(queueLayout).observe(termHost);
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
  if (user && !show) ps.autoBlocked = true;
  if (booted) {
    reportPanel({ persistVisible: user });
    queueLayout();
    renderTools(); // o Terminal volta à vista: redesenha e conta como uso
  }
  if (user) focusToolInput();
}
function togglePanel() {
  setPanel(!panelVisible, { user: true });
}
// Ctrl+Shift+B apertado com o foco no visualizador (gancho nativo no Rust).
listen("toggle-panel", () => togglePanel());

function autoShow(help) {
  if (panelVisible || (!help && ps.autoBlocked)) return;
  if (active) active.project.tool = "bgdesk";
  renderTools();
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
    fitActive();
    focusUnit(active);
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
  focusUnit(active);
});

// ---- textos
const KIND = { browser: "Navegador", desktop: "Área de trabalho" };
function nameOf(src) {
  // Área que o próprio projeto nomeou (ex.: "coleta"): o nome dela diz de onde vem a tela.
  if (src.area) return `${KIND.desktop} · ${src.area}`;
  if (!ps.numbers.has(src.id)) ps.numbers.set(src.id, ++ps.counters[src.kind]);
  const n = ps.numbers.get(src.id);
  const many = ps.counters[src.kind] > 1;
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
  $("addons-btn").hidden = !addonsProject();
  addonsPanel?.refresh();
  const ctl = snap.control;
  if (ctl && takeOpening) setTakeOpening(false);
  renderTools();
  const src = snap.sources.find((s) => s.id === ps.selected);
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

  // Abas de telas só quando há mais de uma.
  const stabs = $("tabs");
  stabs.hidden = snap.sources.length < 2;
  stabs.replaceChildren(
    ...(snap.sources.length < 2
      ? []
      : snap.sources.map((s) => {
          const b = document.createElement("button");
          b.className = "tab";
          b.setAttribute("role", "tab");
          b.setAttribute("aria-selected", String(s.id === ps.selected));
          b.dataset.needs = String(s.state === "needs");
          b.textContent = nameOf(s);
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", () => {
            ps.selected = s.id;
            ps.pinned = true;
            renderPanel();
            updateWatch();
            focusUnit(active);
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
    $("stage").title =
      src.kind === "browser"
        ? "Só para assistir: o navegador é do agente."
        : "Só para assistir. Para usar o mouse e o teclado nesta tela, clique em Assumir o controle.";
  } else {
    const note = !snap.session
      ? active
        ? active.released
          ? "O estúdio desta aba foi solto para liberar memória."
          : "O estúdio desta aba não está rodando."
        : "Nenhum projeto aberto."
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
  const src = snap.sources.find((s) => s.id === ps.selected);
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
  const src = snap.sources.find((s) => s.id === ps.selected);
  const needs = snap.sources.find((s) => s.state === "needs");
  let text;
  let state;
  if (ctl) {
    [text, state] = [ctl.reason === "help" ? "Pedido de ajuda aberto" : "Visualizador do BgDesk aberto", "control"];
    // Outra tela (um subagente) pedindo ajuda não fica escondida atrás do visualizador.
    if (needs && needs.id !== ctl.source) [text, state] = [`${text} · outra tela precisa de você`, "needs"];
  } else if (needs) [text, state] = ["Área de trabalho: precisa de você", "needs"];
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
  // "há 2 min" nas dicas de quem espera.
  if (tabs.some((t) => t.needsSince)) renderTabs();
}, 1000);

// Aba de fundo: só guarda o retrato e anota a tela nova (o painel abre quando a aba vier para a
// frente). Nada troca de aba sozinho (decisão do Jean).
function trackBackground(tab, s) {
  const p = tab.panel;
  const ids = new Set(s.sources.map((x) => x.id));
  for (const id of [...p.seen]) if (!ids.has(id)) p.seen.delete(id);
  for (const src of s.sources) {
    if (!p.seen.has(src.id)) {
      p.seen.add(src.id);
      p.pendingShow = src.id;
    }
  }
  if (p.pendingShow && !ids.has(p.pendingShow)) p.pendingShow = null;
}

function onSnapshot(s, replay = false) {
  const tab = tabs.find((t) => t.id === s.tab);
  // Retrato de uma sessão anterior (chegou durante a troca): ignorado.
  if (!tab || s.generation !== tab.gen) return;
  const wasBusy = busyReasons(tab).length > 0;
  tab.snap = s;
  if (tab !== active) {
    trackBackground(tab, s);
    if (wasBusy !== busyReasons(tab).length > 0 || s.sources.length) renderTabs();
    return;
  }
  snap = s;
  if (!replay) snapAt = Date.now();
  const ids = new Set(s.sources.map((x) => x.id));
  for (const id of [...ps.seen]) {
    if (!ids.has(id)) {
      ps.seen.delete(id);
      lastFrame.delete(id);
      ps.prevState.delete(id);
    }
  }
  let appeared = null;
  for (const src of s.sources) {
    if (!ps.seen.has(src.id)) {
      ps.seen.add(src.id);
      appeared = src;
    }
    // Uma área de trabalho que volta a trabalhar passa à frente, se o usuário não escolheu outra tela.
    const was = ps.prevState.get(src.id);
    if (src.kind === "desktop" && src.state === "working" && was && was !== "working" && !ps.pinned) ps.selected = src.id;
    ps.prevState.set(src.id, src.state);
  }
  // Um teste visual começou: o painel abre sozinho (se o usuário não o fechou nesta sessão).
  // A tela nova só toma a frente se o usuário não tiver escolhido outra.
  if (appeared) {
    if (!ps.pinned || !ids.has(ps.selected)) ps.selected = appeared.id;
    autoShow(false);
  }
  // Fora da ferramenta visual, o pedido fica disponível sem iniciar um visualizador oculto.
  for (const src of s.sources) {
    if (src.kind !== "desktop") continue;
    if (src.help && ps.helpSeen.get(src.id) !== src.help) {
      ps.helpSeen.set(src.id, src.help);
      ps.selected = src.id;
      autoShow(true);
      if (!s.control && panelTool() === "bgdesk") openControl("help", { focus: false });
    } else if (!src.help) ps.helpSeen.delete(src.id);
  }
  if (!ps.selected || !ids.has(ps.selected)) {
    ps.selected = s.sources[0]?.id ?? null;
    ps.pinned = false;
  }
  renderPanel();
  renderTabs();
  updateWatch();
}

listen("panel-sources", ({ payload }) => onSnapshot(payload));

// ---- quadros ao vivo
// Só se pede imagem do que está na tela: painel visível, sem o visualizador aberto.
let watchKey = "";
let frameSource = null;
function updateWatch() {
  if (!booted || dragging) return;
  const stage = $("stage");
  // Janela minimizada ou escondida: nada de quadros (o Rust também confere a janela).
  const on = panelVisible && panelTool() === "bgdesk" && !document.hidden && !snap.control && !!ps.selected && !$("panel-live").hidden;
  const dpr = devicePixelRatio || 1;
  const w = on ? Math.round(stage.clientWidth * dpr) : 0;
  const h = on ? Math.round(stage.clientHeight * dpr) : 0;
  const source = on && w > 0 && h > 0 ? ps.selected : null;
  const key = source ? `${source}|${Math.round(w / 64)}|${Math.round(h / 64)}` : "";
  if (source !== frameSource) {
    frameSource = source;
    clearFrame();
  }
  if (key === watchKey) return;
  watchKey = key;
  invoke("panel_watch", { source, width: w, height: h }).catch(() => {});
}

document.addEventListener("visibilitychange", () => {
  updateWatch();
  // De volta à vista: o ciclo do painel roda já (com a janela oculta ele espera 60 s).
  if (!document.hidden) {
    invoke("panel_wake").catch(() => {});
    if (active) active.unseen = false;
    renderTabs();
  }
});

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
  $("addons-btn").hidden = !addonsProject();
  addonsPanel?.refresh();
  clearTimeout(takeTimer);
  $("take-btn").disabled = on;
  $("help-open").disabled = on;
  $("full-btn").disabled = on;
  $("take-btn").textContent = on ? "Abrindo…" : "Assumir o controle";
  if (on) takeTimer = setTimeout(() => setTakeOpening(false), 20000);
  renderTools();
}
function openControl(reason, { focus = true } = {}) {
  const src = snap.sources.find((s) => s.id === ps.selected);
  if (panelTool() !== "bgdesk" || takeOpening || (reason !== "full" && src?.kind !== "desktop")) return;
  setTakeOpening(true);
  invoke("panel_control", { source: reason === "full" ? null : src.id, reason }).catch((e) => {
    setTakeOpening(false);
    showPanelError(e);
  });
  if (focus) focusUnit(active);
}
$("take-btn").addEventListener("click", () => openControl("control"));
$("help-open").addEventListener("click", () => openControl("help"));
$("full-btn").addEventListener("click", () => openControl("full"));
$("control-close").addEventListener("click", () => {
  invoke("panel_control_close").catch(() => {});
  focusUnit(active);
});
for (const b of document.querySelectorAll("#panel button")) b.addEventListener("mousedown", (e) => e.preventDefault());

// ------------------------------------------------------------------ barra e atalhos
// Botões da barra não pegam o foco: o teclado continua no terminal.
for (const b of document.querySelectorAll(".bar-btn")) b.addEventListener("mousedown", (e) => e.preventDefault());
function addonsProject() {
  return active && !active.missing && !snap.control && !takeOpening ? active.project : null;
}

function addonSessionInfo(project) {
  return addonFeedback(project, tabs, active, { available: addonsProject() === project, busy: active && busyReasons(active).length > 0 });
}

// Menus e extensões também podem preencher o editor; copiar um comando nunca submete texto ao Pi.
async function copyPiCommand(tab, command) {
  // No chat, /reload reabre o agente na mesma conversa; o resto só existe no terminal.
  if (tab?.mode === "chat") {
    if (command === "/reload") {
      await startSession(tab, { resume: true });
      if (tab.error) throw new Error(tab.error);
      return true;
    }
    tab.chat?.note(`${command} só existe no terminal.`, "info", { label: "Abrir no terminal", act: () => switchMode(tab, "terminal") });
    return true;
  }
  try { await navigator.clipboard.writeText(command); }
  catch { throw new Error(`Não foi possível copiar. Digite ${command} no prompt vazio do Pi.`); }
  if (active === tab) tab.term?.focus();
  return true;
}
addonsPanel = createAddons({
  getProject: addonsProject,
  sessionInfo: addonSessionInfo,
  onCatalog: (project, data) => recordAddonCatalog(project, tabs, data),
  async reload(project) {
    const info = addonSessionInfo(project);
    if (!info.canReload) return false;
    const tab = active;
    if (info.manualReload) return copyPiCommand(tab, "/reload");
    await startSession(tab, { resume: true });
    if (tab.error) throw new Error(tab.error);
    return true;
  },
  fresh(project) {
    if (addonsProject() !== project) return false;
    if (active.terminalUsed || !active.addonAck) active.addonKeep = true; // a varredura não solta um possível rascunho ao sair
    newChat(project, { fresh: true });
    return true;
  },
  async inspectMcp(project) {
    const info = addonSessionInfo(project);
    if (!info.canInspect) return false;
    return copyPiCommand(active, "/mcp");
  },
});

$("panel-btn").addEventListener("click", () => togglePanel());
$("new-tab").addEventListener("click", () => openMenu());
$("chat-btn").addEventListener("click", () => openChatMenu());
$("attention").addEventListener("click", () => jumpToWaiting());
$("new-chat").addEventListener("click", () => newChat());
$("mode-btn").addEventListener("click", () => active && switchMode(active, active.mode === "chat" ? "terminal" : "chat"));
$("welcome-btn").addEventListener("click", chooseFolder);
window.addEventListener("keydown", (e) => {
  if (addonsPanel?.isOpen()) return;
  // Fora do terminal (menu, tela inicial, painel): os mesmos atalhos. A tecla que veio de um
  // terminal já foi tratada nele (e a aba ativa pode já ser outra: não trata de novo).
  if (e.target instanceof Element && e.target.closest(".term-pane")) return;
  const action = tabShortcut(e);
  if (action) {
    e.preventDefault();
    runShortcut(action);
  }
});

// O atlas de glifos do WebGL guarda cada combinação de glifo, cor, fundo e estilo em canvases na
// memória do renderer, e só cresce (páginas de 512 px que se juntam até o limite da GPU). Passando
// de ~32 MB, ele é limpo e refeito sob demanda com o que está na tela (DECISOES.md, RAM).
const ATLAS_LIMIT = 2048 * 2048 * 2;
function watchAtlas(term, webgl) {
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

// Ponte só para os testes (estado das abas e relógio de soltura); o uso normal não depende dela.
globalThis.__TEST_BRIDGE__ = {
  snapshot: () => ({
    active: active?.id ?? null,
    projects: projects.map((p) => ({ id: p.id, folder: p.folder, current: p.current?.id ?? null, chats: chatsOf(p).map((t) => t.id), listed: p.list?.length ?? null, signal: projectSignal(p)[0] })),
    tabs: tabs.map((t) => ({
      id: t.id,
      project: t.project.id,
      chat: chatName(t),
      folder: t.folder,
      sessionId: t.sessionId,
      running: t.running,
      released: t.released,
      exited: t.exited,
      crashed: t.crashed,
      piState: t.piState,
      draft: t.draft,
      empty: isEmptyChat(t),
      copy: t.copy?.ramo ?? null,
      signal: tabSignal(t)[0],
      needs: t.needsSince ? needsText(t) : null,
      busy: busyReasons(t),
      sources: t.snap.sources.map((s) => s.id),
      extra: t.snap.extra,
      hasTerm: !!t.term,
      webgl: !!t.webgl,
      mode: t.mode,
      chat: t.chat?.snapshot() ?? null,
    })),
    metrics,
    panelVisible,
  }),
  setIdleMs: (ms) => (IDLE_MS = ms),
  setShellIdleMs: (ms) => (SHELL_IDLE_MS = ms),
  shells: () => projects.map((p) => ({ folder: p.folder, phase: p.shell?.phase ?? null, cwd: p.shell?.cwd ?? null, activity: p.shell?.activity ?? [], finished: !!p.shell?.finished })),
  sweep: () => sweep(),
  // Texto na tela do terminal de uma aba (só leitura).
  text: (id) => {
    const tab = tabs.find((t) => t.id === id);
    if (tab?.mode === "chat") return tab.chat?.text() ?? null;
    const b = tab?.term?.buffer.active;
    if (!b) return null;
    const out = [];
    for (let i = 0; i < b.length; i++) out.push(b.getLine(i)?.translateToString(true) ?? "");
    return out.join("\n");
  },
};

// ------------------------------------------------------------------ início
async function boot() {
  await document.fonts.load(`16px ${FONT}`).catch(() => {});
  const info = await invoke("init");
  piVersion = info.piVersion ?? null;
  appVersion = info.appVersion ?? null;
  $("welcome-version").textContent = appVersion ? `versão ${appVersion}` : "";
  panelWidth = info.panelWidth;
  setPanel(info.panelVisible);
  applyPanelWidth(panelWidth);
  booted = true;
  queueLayout();
  // As abas voltam todas, na mesma ordem (decisão de produto 2). Só a ativa liga o estúdio; as
  // outras voltam soltas e ligam ao serem abertas, na mesma conversa (--session <id>).
  for (const t of info.tabs) {
    if (projects.some((p) => sameFolder(p.folder, t.folder))) continue;
    const project = makeProject(t.folder);
    const tab = makeTab(project, t.sessionId);
    project.current = tab;
    tab.released = t.folderOk;
    tab.missing = !t.folderOk;
    projects.push(project);
    tabs.push(tab);
  }
  fillRecents($("menu").querySelector(".recent-list"));
  if (projects.length) activate(projects[Math.min(info.activeTab, projects.length - 1)].current);
  else showWelcome();
  invoke("panel_state").then((list) => list.forEach((s) => onSnapshot(s)), () => {});
}
boot();
