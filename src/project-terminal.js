import { invoke, Channel } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";

// O xterm fica montado enquanto o projeto existir: ocultar a ferramenta não descarta a saída.
// Fases: idle → starting → running → exited | failed | released (liberado por falta de uso).
export function createProjectTerminal({ project, host, fontFamily, theme, onChange, onKey, openLink }) {
  const el = document.createElement("div");
  el.className = "term-pane";
  el.hidden = true;
  host.appendChild(el);
  const term = new Terminal({
    fontFamily, theme, fontSize: 14, cursorStyle: "bar", cursorInactiveStyle: "outline",
    cursorBlink: !matchMedia("(prefers-reduced-motion: reduce)").matches,
    scrollback: 5000, allowProposedApi: true, scrollOnEraseInDisplay: true,
    windowsPty: { backend: "conpty", buildNumber: 26100 },
    linkHandler: {
      activate: (e, uri) => openLink(e, uri),
      hover: (_e, uri) => (el.title = `${uri}\nCtrl+clique para abrir`),
      leave: () => (el.title = ""),
    },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";
  term.loadAddon(new WebLinksAddon((e, uri) => openLink(e, uri), {
    hover: (_e, uri) => (el.title = `${uri}\nCtrl+clique para abrir`),
    leave: () => (el.title = ""),
  }));
  term.open(el);
  const keyTarget = { term };
  term.attachCustomKeyEventHandler((e) => onKey(keyTarget, e));

  let phase = "idle";
  let problem = "";
  let generation = 0;
  let disposed = false;
  let launch;
  let pending = "";
  let sending = false;
  let resizeTimer = 0;
  let cwd = null; // pasta atual informada pelo prompt (OSC 9;9)
  let activity = []; // comandos rodando dentro do shell
  let finished = false; // um comando terminou enquanto o terminal estava fora de vista
  let lastUse = Date.now();
  // O PowerShell descarta o que chega antes do primeiro prompt (perfil carregando): a digitação
  // espera o primeiro aviso de pasta, ou no máximo READY_MS, para não perder as primeiras letras.
  let ready = false;
  let readyTimer = 0;
  // O texto digitado durante a abertura vai uma tecla por vez, como se fosse digitado agora:
  // de uma vez só, o PSReadLine recém-aberto perdia um caractere no meio.
  let drip = false;
  const READY_MS = 8000;
  const PROMPT_SETTLE_MS = 300;
  const current = (gen) => !disposed && gen === generation;
  function markReady() {
    if (ready) return;
    ready = true;
    clearTimeout(readyTimer);
    if (pending && !sending) void flush();
    onChange();
  }

  // O prompt avisa a pasta atual como no Windows Terminal: ESC ] 9 ; 9 ; "C:\pasta" ESC \
  term.parser.registerOscHandler(9, (data) => {
    if (!data.startsWith("9;")) return false;
    const path = data.slice(2).replace(/^"(.*)"$/, "$1");
    // O aviso sai junto com o prompt, mas o PSReadLine (e os módulos do perfil) ainda termina
    // de iniciar por uns instantes e descarta uma tecla nesse meio: só depois disso a digitação vai.
    if (!ready) {
      const gen = generation;
      setTimeout(() => { if (current(gen)) markReady(); }, PROMPT_SETTLE_MS);
    }
    if (path && path !== cwd) {
      cwd = path;
      onChange();
    }
    return true;
  });

  // Botão direito como no Windows Terminal: copia a seleção ou cola.
  el.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (term.hasSelection()) {
      navigator.clipboard.writeText(term.getSelection()).catch(() => {});
      term.clearSelection();
    } else {
      invoke("clipboard_text").then((text) => term.paste(text)).catch(() => {});
    }
    term.focus();
  });

  async function flush() {
    const gen = generation;
    sending = true;
    try {
      while (pending && ready && current(gen) && phase === "running") {
        let data = pending;
        if (drip) {
          data = String.fromCodePoint(pending.codePointAt(0));
          pending = pending.slice(data.length);
          if (!pending) drip = false;
        } else pending = "";
        await invoke("shell_write", { project: project.id, generation: gen, data });
        if (drip) await new Promise((r) => setTimeout(r, 12));
      }
    } catch {
      if (current(gen) && phase === "running") {
        pending = "";
        problem = "Não consegui enviar o texto ao terminal.";
        onChange();
      }
    } finally {
      sending = false;
      if (pending && ready && !disposed && phase === "running") void flush();
    }
  }
  // Respostas do xterm às consultas do ConPTY (posição do cursor, atributos) vêm pelo mesmo
  // onData da digitação, mas não podem esperar o prompt: vão na hora, inteiras.
  let replies = "";
  function sendReplies() {
    if (!replies || phase !== "running") return;
    const data = replies;
    replies = "";
    invoke("shell_write", { project: project.id, generation, data }).catch(() => {});
  }
  term.onData((data) => {
    if (disposed) return;
    if (phase === "released" || phase === "exited" || phase === "failed") {
      lastUse = Date.now();
      if (data === "\r") start({ resume: phase === "released" });
      return;
    }
    if (phase !== "running" && phase !== "starting") return;
    // Avisos de foco (pedidos pelo ConPTY com ESC[?1004h): o PowerShell os lê como teclas, mostra
    // "[O" no prompt e o ESC engole a letra seguinte. O shell não usa foco; ficam fora.
    data = data.replace(/\x1b\[[IO]/g, "");
    if (!data) return;
    if (!ready && data.startsWith("\x1b")) {
      replies += data;
      sendReplies();
      return;
    }
    lastUse = Date.now();
    if (!ready) drip = true;
    pending += data;
    if (ready && phase === "running" && !sending) void flush();
  });

  function queueResize() {
    clearTimeout(resizeTimer);
    const gen = generation;
    if (phase !== "running") return;
    resizeTimer = setTimeout(() => {
      if (current(gen) && phase === "running") {
        invoke("shell_resize", { project: project.id, generation: gen, cols: term.cols, rows: term.rows }).catch(() => {});
      }
    }, 80);
  }
  term.onResize(queueResize);

  function fitIfVisible() {
    if (!disposed && el.clientWidth && el.clientHeight) fit.fit();
  }

  // O que foi escrito com o terminal escondido (o aviso de liberação, a saída de um build) só
  // aparece depois de redesenhar: ao voltar à vista, ajusta o tamanho e redesenha tudo.
  let shown = false;
  function setShown(value) {
    if (value === shown || disposed) return;
    shown = value;
    if (!shown) return;
    requestAnimationFrame(() => {
      if (disposed || !shown) return;
      fitIfVisible();
      term.refresh(0, term.rows - 1);
    });
  }

  function note(text) {
    term.write(`\r\n\x1b[2m${text}\x1b[0m\r\n`);
  }

  // resume: volta da liberação na última pasta, mantendo a saída anterior na tela.
  function start({ resume = false } = {}) {
    if (disposed || phase === "starting" || phase === "running") return;
    const gen = ++generation;
    const folder = resume && cwd ? cwd : project.folder;
    phase = "starting";
    problem = "";
    pending = "";
    ready = false;
    drip = false;
    replies = "";
    clearTimeout(readyTimer);
    activity = [];
    finished = false;
    lastUse = Date.now();
    if (resume) note("— Reaberto —");
    else {
      cwd = null;
      term.reset();
    }
    fitIfVisible();
    const channel = new Channel();
    channel.onmessage = (buf) => {
      if (!current(gen)) return;
      lastUse = Date.now();
      term.write(new Uint8Array(buf));
    };
    launch = invoke("shell_start", {
      project: project.id, folder, generation: gen,
      cols: term.cols, rows: term.rows, onData: channel,
    }).then(() => {
      if (!current(gen) || phase !== "starting") return;
      phase = "running";
      sendReplies();
      readyTimer = setTimeout(() => { if (current(gen)) markReady(); }, READY_MS);
      if (ready && pending && !sending) void flush();
      fitIfVisible();
      queueResize();
      onChange();
    }).catch((error) => {
      if (!current(gen)) return;
      // A pasta da última sessão sumiu: abre na raiz do projeto em vez de falhar.
      if (resume && folder !== project.folder) {
        phase = "released";
        cwd = null;
        return start({ resume: true });
      }
      phase = "failed";
      problem = String(error);
      onChange();
    });
    onChange();
  }

  // Encerra o processo e guarda a saída: Enter reabre na mesma pasta.
  function release() {
    if (phase !== "running") return;
    generation++; // a saída e o aviso de fim desta sessão são descartados
    phase = "released";
    activity = [];
    pending = "";
    invoke("shell_close", { project: project.id }).catch(() => {});
    note(`— Terminal fechado após 5 minutos sem uso, para liberar memória. Enter reabre${cwd ? ` em ${cwd}` : ""}. —`);
    onChange();
  }

  async function refreshActivity(inView) {
    if (phase !== "running") return activity;
    const gen = generation;
    const names = await invoke("shell_activity", { project: project.id }).catch(() => activity);
    if (!current(gen) || phase !== "running") return activity;
    if (activity.length && !names.length && !inView) finished = true;
    if (names.length) lastUse = Date.now();
    const changed = names.join("\n") !== activity.join("\n");
    activity = names;
    if (changed || finished) onChange();
    return activity;
  }

  return {
    el, start, release, refreshActivity, fitIfVisible, setShown,
    focus: () => { if (!disposed) term.focus(); },
    seen() {
      lastUse = Date.now();
      if (finished) {
        finished = false;
        onChange();
      }
    },
    get phase() { return phase; },
    get problem() { return problem; },
    get open() { return phase === "starting" || phase === "running"; },
    get ready() { return ready; },
    get cwd() { return cwd; },
    get activity() { return activity; },
    get finished() { return finished; },
    get lastUse() { return lastUse; },
    onExit(event) {
      if (!current(event.generation)) return;
      phase = "exited";
      pending = "";
      activity = [];
      problem = event.code ? `O terminal saiu com código ${event.code}.` : "";
      note("— Terminal encerrado. Enter abre outro na pasta do projeto. —");
      onChange();
    },
    dispose() {
      disposed = true;
      clearTimeout(resizeTimer);
      clearTimeout(readyTimer);
      term.dispose();
      el.remove();
      // Se foi fechado durante a abertura, espere a resposta antes de pedir o encerramento.
      Promise.resolve(launch).then(() => invoke("shell_close", { project: project.id })).catch(() => {});
    },
  };
}
