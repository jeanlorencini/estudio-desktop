// App do celular do Estúdio (docs/CELULAR.md). Conversa com o hub do Desktop por um WebSocket na
// mesma origem; o token do aparelho fica no localStorage e vai na primeira mensagem.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const TOKEN = "estudio-token";

const st = {
  ws: null,
  conectado: false,
  tentativas: 0,
  projetos: [],
  recentes: [],
  estados: {}, // tab → último estado do pi
  tab: null, // conversa à vista
  itens: [], // transcrição da conversa à vista
  pendentes: [], // mensagens enviadas que o pi ainda não mostrou
  carregada: false, // a transcrição já chegou (vazia ou não)
  sessao: null, // id da sessão do pi da conversa à vista
  desligada: false,
  abertas: new Set(), // ferramentas expandidas
  respostas: new Map(), // pergunta → (id da questão → {index}|{text})
  pedido: null,
};

// ---------- avisos

function toast(texto, tipo = "") {
  const t = $("toast");
  t.textContent = texto;
  t.dataset.tipo = tipo;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), tipo === "erro" ? 5000 : 2600);
}

function aviso(titulo, texto, botao, acao) {
  $("tela-inicio").hidden = true;
  $("tela-conversa").hidden = true;
  $("tela-aviso").hidden = false;
  $("aviso-titulo").textContent = titulo;
  $("aviso-texto").textContent = texto;
  const b = $("aviso-botao");
  b.hidden = !botao;
  b.textContent = botao ?? "";
  b.onclick = acao ?? null;
}

function mostrar(tela) {
  if (tela !== "conversa" && voz?.ativa) voz.parar(true);
  $("tela-aviso").hidden = true;
  $("tela-inicio").hidden = tela !== "inicio";
  $("tela-conversa").hidden = tela !== "conversa";
}

function marcaConexao(estado, texto) {
  for (const el of document.querySelectorAll(".conexao")) {
    el.dataset.estado = estado;
    el.querySelector("span").textContent = texto;
  }
}

// ---------- pareamento e conexão

// O Chrome do Android manda "K" no lugar do modelo; o modelo real vem da userAgentData.
async function nomeAparelho() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (!/Android/.test(ua)) return "Navegador";
  const modelo = await navigator.userAgentData?.getHighEntropyValues?.(["model"]).then((d) => d.model).catch(() => "");
  const doUa = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\sBuild|\))/)?.[1]?.trim();
  const m = [modelo, doUa].find((x) => x && x.length > 1 && x !== "K");
  return m ? `Android (${m})` : "Android";
}

async function parear(codigo) {
  const nome = await nomeAparelho();
  try {
    const r = await fetch("/api/parear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codigo, nome }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.token) throw new Error(j.erro || "Não deu para parear.");
    localStorage.setItem(TOKEN, j.token);
    toast("Celular pareado.");
    return true;
  } catch (e) {
    aviso("Não deu para parear", e.message === "Failed to fetch" ? "O Estúdio do PC não respondeu. Confira se ele está aberto." : e.message);
    return false;
  }
}

function semToken() {
  aviso(
    "Pareie este celular",
    "No Estúdio do PC, clique em Celular, depois em Parear um celular, e aponte a câmera para o QR.",
  );
}

function conectar() {
  const token = localStorage.getItem(TOKEN);
  if (!token) return semToken();
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  st.ws = ws;
  let negado = false;
  ws.onopen = () => ws.send(JSON.stringify({ t: "ola", token }));
  ws.onmessage = (ev) => {
    let m;
    try {
      m = JSON.parse(ev.data);
    } catch {
      return;
    }
    if (m.t === "negado") negado = true;
    recebe(m);
  };
  ws.onclose = () => {
    if (st.ws !== ws) return;
    st.ws = null;
    st.conectado = false;
    if (negado) return;
    st.tentativas++;
    marcaConexao("caiu", st.tentativas > 2 ? "PC fora do ar" : "Reconectando…");
    if (st.tentativas > 2 && !st.projetos.length) {
      const dns = /Android/.test(navigator.userAgent) ? " No Android, o DNS privado precisa estar em Automático (Configurações › Conexões › Mais configurações de conexão › DNS privado)." : "";
      aviso("O Estúdio do PC não responde", `Confira se o PC está ligado, com o Estúdio aberto e o Tailscale conectado.${dns} O app tenta de novo sozinho.`, "Tentar agora", () => {
        st.tentativas = 0;
        conectar();
      });
    }
    clearTimeout(conectar.timer);
    conectar.timer = setTimeout(conectar, Math.min(1000 * 2 ** Math.min(st.tentativas, 4), 15000));
  };
}

function manda(m) {
  if (st.ws?.readyState === WebSocket.OPEN) {
    st.ws.send(JSON.stringify(m));
    return true;
  }
  toast("Sem conexão com o PC agora.", "erro");
  return false;
}

// Volta ao app depois de um tempo em segundo plano: reconecta na hora, sem esperar o próximo intervalo.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (!st.ws && localStorage.getItem(TOKEN)) {
    clearTimeout(conectar.timer);
    st.tentativas = 0;
    conectar();
  }
});

// ---------- mensagens do hub

function recebe(m) {
  switch (m.t) {
    case "pronto":
      st.conectado = true;
      st.tentativas = 0;
      st.projetos = m.projetos || [];
      st.estados = m.estados || {};
      st.recentes = m.recentes || [];
      marcaConexao("ok", "Conectado");
      if (st.tab) reencontrar();
      if (st.tab) {
        mostrar("conversa");
        manda({ t: "entrar", tab: st.tab });
      } else mostrar("inicio");
      renderInicio();
      return;
    case "abas":
      st.projetos = m.projetos || [];
      renderInicio();
      if (st.tab) renderTopo();
      return;
    case "recentes":
      st.recentes = m.recentes || [];
      renderInicio();
      return;
    case "conversas":
      return folhaConversas(m.pasta, m.lista || []);
    case "aberta":
      if (m.pedido !== st.pedido) return;
      st.pedido = null;
      fecharFolha();
      if (m.erro || !m.tab) return toast(m.erro || "Não deu para abrir.", "erro");
      return abrirConversa(m.tab);
    case "conversa":
      return doPi(m.tab, m.msg || {});
    case "erro":
      return toast(m.texto, "erro");
    case "negado":
      if (m.motivo === "revogado") {
        localStorage.removeItem(TOKEN);
        aviso("Este celular foi removido", "Ele não está mais pareado com o Estúdio do PC. Para usar de novo, pareie pelo QR.");
      } else aviso("Acesso desligado no PC", "No Estúdio do PC, abra Celular e ligue o acesso. O app conecta sozinho depois.", "Tentar de novo", () => conectar());
      return;
  }
}

function doPi(tab, msg) {
  if (msg.t === "estado") {
    st.estados[tab] = msg;
    if (tab === st.tab) {
      if (msg.sessionId) st.sessao = msg.sessionId;
      st.desligada = false;
      renderTopo();
      renderFaixa();
      renderDigitando();
    }
    renderInicio();
    return;
  }
  if (msg.t === "desligada" && tab !== st.tab) {
    delete st.estados[tab];
    renderInicio();
    return;
  }
  if (tab !== st.tab) return;
  switch (msg.t) {
    case "transcricao":
      st.desligada = false;
      st.carregada = true;
      st.itens = msg.itens || [];
      limpaPendentes();
      renderMensagens(true);
      renderFaixa();
      return;
    case "item": {
      const i = st.itens.findIndex((x) => x.id === msg.item.id);
      if (i >= 0) st.itens[i] = msg.item;
      else st.itens.push(msg.item);
      if (msg.item.tipo === "usuario") limpaPendentes();
      atualizaItem(msg.item, i < 0);
      return;
    }
    case "desligada":
      st.desligada = true;
      delete st.estados[tab];
      renderTopo();
      renderFaixa();
      renderDigitando();
      return;
    case "erro":
      return toast(msg.texto, "erro");
  }
}

// ---------- início

const SINAL_TEXTO = {
  needs: "espera você",
  visual: "teste visual aberto",
  working: "trabalhando",
  done: "terminou",
  idle: "pronta",
  released: "solta no PC",
  exited: "terminou",
  crashed: "caiu",
  missing: "sem pasta",
};

function sinalDe(c) {
  const e = st.estados[c.tab];
  if (e?.pergunta || e?.esperaPc) return "needs";
  if (e?.trabalhando) return "working";
  return c.sinal || "idle";
}

function renderInicio() {
  const corpo = $("inicio-corpo");
  if (!st.conectado && !st.projetos.length) return;
  const abertas = new Set(st.projetos.map((p) => p.pasta.toLowerCase()));
  const projetos = st.projetos
    .map(
      (p) => `<article class="projeto">
        <div class="projeto-topo"><b>${esc(p.nome)}</b>
          <button class="mais" data-nova="${esc(p.pasta)}">+ Nova</button>
          <button class="mais" data-mais="${esc(p.pasta)}" aria-label="Outras conversas de ${esc(p.nome)}">Outras</button></div>
        ${p.conversas
          .map((c) => {
            const s = sinalDe(c);
            return `<button class="linha" data-tab="${esc(c.tab)}"><i class="sinal" data-sinal="${s}"></i>
              <span class="nome"><span>${esc(c.titulo)}</span><small>${esc(SINAL_TEXTO[s] ?? "")}${c.noPc ? " · à vista no PC" : ""}</small></span><span class="seta">›</span></button>`;
          })
          .join("")}
      </article>`,
    )
    .join("");
  const recentes = st.recentes
    .filter((r) => !abertas.has(String(r.folder).toLowerCase()))
    .map(
      (r) => `<button class="linha" data-recente="${esc(r.folder)}"><i class="sinal"></i>
        <span class="nome"><span>${esc(nomePasta(r.folder))}</span><small>${esc(r.title || r.folder)}</small></span><span class="seta">›</span></button>`,
    )
    .join("");
  corpo.innerHTML = `
    <h2 class="secao">Abertos no PC</h2>
    ${projetos || `<p class="vazio">Nenhum projeto aberto no Estúdio do PC.</p>`}
    ${recentes ? `<h2 class="secao">Recentes</h2><div class="recentes">${recentes}</div>` : ""}
    ${dicaInstalar()}`;
}

function nomePasta(p) {
  return String(p).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
}

$("inicio-corpo").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab) return abrirConversa(b.dataset.tab);
  if (b.dataset.nova) return pedir("nova", b.dataset.nova);
  if (b.dataset.mais) return abrirFolha(b.dataset.mais);
  if (b.dataset.recente) return abrirFolha(b.dataset.recente);
});

function pedir(tipo, pasta, extra = {}) {
  st.pedido = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  if (manda({ t: "abrir", pedido: st.pedido, tipo, pasta, ...extra })) toast(tipo === "nova" ? "Abrindo uma conversa nova no PC…" : "Abrindo no PC…");
}

// ---------- folha: conversas de um projeto

function abrirFolha(pasta) {
  $("folha-titulo").textContent = nomePasta(pasta);
  $("folha-itens").innerHTML = `
    <button class="linha destaque" data-acao="nova" data-pasta="${esc(pasta)}"><span class="nome"><span>+ Nova conversa</span></span></button>
    <p class="vazio">Lendo as conversas…</p>`;
  $("folha").hidden = false;
  history.pushState({ folha: true }, "");
  manda({ t: "conversas", pasta });
}

function folhaConversas(pasta, lista) {
  if ($("folha").hidden) return;
  const p = st.projetos.find((x) => x.pasta.toLowerCase() === pasta.toLowerCase());
  const abertas = new Map((p?.conversas ?? []).filter((c) => c.sessionId).map((c) => [c.sessionId, c]));
  const linhas = lista
    .map((c) => {
      const aberta = abertas.get(c.id);
      return `<button class="linha" data-acao="${aberta ? "aberta" : "conversa"}" data-pasta="${esc(pasta)}" data-session="${esc(c.id)}" ${aberta ? `data-tab="${esc(aberta.tab)}"` : ""}>
        <i class="sinal" data-sinal="${aberta ? sinalDe(aberta) : ""}"></i>
        <span class="nome"><span>${esc(c.title || "Sem mensagens ainda")}</span><small>${esc(quando(c.lastMs))}${aberta ? " · aberta" : ""}</small></span><span class="seta">›</span></button>`;
    })
    .join("");
  $("folha-itens").innerHTML = `
    <button class="linha destaque" data-acao="nova" data-pasta="${esc(pasta)}"><span class="nome"><span>+ Nova conversa</span></span></button>
    ${linhas || `<p class="vazio">Nenhuma conversa salva ainda.</p>`}`;
}

function quando(ms) {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 3600) return `há ${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return new Date(ms).toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
}

function fecharFolha() {
  if ($("folha").hidden) return;
  $("folha").hidden = true;
  if (history.state?.folha) history.back();
}

$("folha").addEventListener("click", (e) => {
  if (e.target.closest("[data-fechar]")) return fecharFolha();
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.acao === "nova") return pedir("nova", b.dataset.pasta);
  if (b.dataset.acao === "aberta") {
    fecharFolha();
    return abrirConversa(b.dataset.tab);
  }
  if (b.dataset.acao === "conversa") return pedir("conversa", b.dataset.pasta, { sessionId: b.dataset.session });
});

// ---------- conversa

// Os ids das abas recomeçam quando o Estúdio do PC reinicia: a conversa é achada de novo pela sessão.
function reencontrar() {
  const todas = st.projetos.flatMap((p) => p.conversas);
  const sessao = st.sessao;
  const achada = sessao ? todas.find((c) => c.sessionId === sessao) : todas.find((c) => c.tab === st.tab);
  if (achada) {
    if (achada.tab !== st.tab) {
      st.tab = achada.tab;
      if (history.state?.conversa) history.replaceState({ conversa: achada.tab }, "");
    }
    return;
  }
  st.tab = null;
  st.itens = [];
  if (history.state?.conversa) history.replaceState(null, "");
  toast("Essa conversa não está mais aberta no PC. Ela continua em Outras.");
}

function conversaAtual() {
  for (const p of st.projetos) {
    const c = p.conversas.find((x) => x.tab === st.tab);
    if (c) return { p, c };
  }
  return null;
}

function abrirConversa(tab) {
  const nova = st.tab !== tab;
  st.tab = tab;
  if (nova) {
    st.itens = [];
    st.pendentes = [];
    st.abertas.clear();
    st.desligada = false;
    st.carregada = false;
    st.sessao = st.projetos.flatMap((p) => p.conversas).find((c) => c.tab === tab)?.sessionId ?? null;
  }
  mostrar("conversa");
  if (!history.state?.conversa) history.pushState({ conversa: tab }, "");
  renderTopo();
  renderMensagens(true);
  renderFaixa();
  manda({ t: "entrar", tab });
}

function voltar() {
  if (history.state?.conversa) return history.back();
  fecharConversa();
}

function fecharConversa() {
  if (!st.tab) return;
  manda({ t: "sair" });
  st.tab = null;
  st.itens = [];
  mostrar("inicio");
  renderInicio();
}

window.addEventListener("popstate", () => {
  if (!$("folha").hidden) {
    $("folha").hidden = true;
    return;
  }
  if (st.tab && !history.state?.conversa) fecharConversa();
});
$("voltar").addEventListener("click", voltar);

function renderTopo() {
  const a = conversaAtual();
  const e = st.estados[st.tab];
  $("conversa-titulo").textContent = a?.c.titulo ?? "Conversa";
  const sub = $("conversa-sub");
  let sinal = a ? sinalDe(a.c) : "idle";
  if (st.desligada) sinal = "released";
  sub.dataset.sinal = sinal;
  const estado = st.desligada ? "fechada no PC" : e?.pergunta || e?.esperaPc ? "espera você" : e?.trabalhando ? "trabalhando" : "pronta";
  sub.textContent = `${a?.p.nome ?? ""} · ${estado}`;
  const trab = !!e?.trabalhando && !st.desligada;
  $("parar").hidden = !trab;
  if (!voz?.ativa) $("texto").placeholder = trab ? "Orientar o agente" : "Mensagem";
}

// Markdown simples: blocos de código, código, negrito, itálico, títulos, listas e links.
function md(texto) {
  const partes = String(texto).split(/```[^\n]*\n?/);
  return partes
    .map((parte, i) => {
      if (i % 2) return `<pre><code>${esc(parte.replace(/\n$/, ""))}</code></pre>`;
      return parte
        .split(/\n{2,}/)
        .map((bloco) => {
          const linhas = bloco.split("\n");
          if (linhas.every((l) => /^\s*[-*] /.test(l) || !l.trim()))
            return `<ul>${linhas.filter((l) => l.trim()).map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ""))}</li>`).join("")}</ul>`;
          if (linhas.every((l) => /^\s*\d+[.)] /.test(l) || !l.trim()))
            return `<ol>${linhas.filter((l) => l.trim()).map((l) => `<li>${inline(l.replace(/^\s*\d+[.)] /, ""))}</li>`).join("")}</ol>`;
          if (/^#{1,6} /.test(bloco)) return `<h3>${inline(bloco.replace(/^#{1,6} /, ""))}</h3>`;
          return bloco.trim() ? `<p>${linhas.map(inline).join("<br>")}</p>` : "";
        })
        .join("");
    })
    .join("");
}

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

function htmlItem(it) {
  switch (it.tipo) {
    case "usuario":
      return `<div class="msg usuario" data-id="${esc(it.id)}">${esc(it.texto)}</div>`;
    case "assistente":
      return `<div class="msg assistente" data-id="${esc(it.id)}">${md(it.texto)}${it.erro ? `<span class="erro">${esc(it.erro)}</span>` : ""}</div>`;
    case "ferramenta": {
      const aberta = st.abertas.has(it.id);
      return `<div class="msg ferramenta" data-id="${esc(it.id)}" data-status="${esc(it.status)}">
        <button aria-expanded="${aberta}" ${it.saida ? "" : "disabled"}><i class="st"></i><span class="nome-f">${esc(it.nome)}</span><span class="resumo">${esc(it.resumo)}</span></button>
        ${aberta && it.saida ? `<pre>${esc(it.saida)}</pre>` : ""}</div>`;
    }
    case "aviso":
      return `<div class="msg aviso" data-id="${esc(it.id)}">${esc(it.texto)}</div>`;
  }
  return "";
}

const perto = () => {
  const m = $("mensagens");
  return m.scrollHeight - m.scrollTop - m.clientHeight < 120;
};

function rolarFim() {
  const m = $("mensagens");
  m.scrollTop = m.scrollHeight;
  $("descer").hidden = true;
}

function renderMensagens(fim) {
  const m = $("mensagens");
  if (!st.itens.length && !st.pendentes.length) {
    const vazio = st.carregada ? "Conversa nova. Escreva a primeira mensagem." : st.conectado ? "Carregando a conversa…" : "";
    m.innerHTML = st.desligada ? "" : `<p class="vazio">${vazio}</p>`;
  } else {
    m.innerHTML = st.itens.map(htmlItem).join("") + htmlPendentes();
  }
  renderDigitando();
  if (fim) rolarFim();
}

function atualizaItem(it, novo) {
  const m = $("mensagens");
  const estavaPerto = perto();
  const antigo = m.querySelector(`[data-id="${CSS.escape(it.id)}"]`);
  const tmp = document.createElement("div");
  tmp.innerHTML = htmlItem(it);
  const el = tmp.firstElementChild;
  if (!el) return;
  if (antigo) antigo.replaceWith(el);
  else {
    m.querySelector(".vazio")?.remove();
    const antes = m.querySelector(".pendente, .digitando");
    m.insertBefore(el, antes);
  }
  if (it.tipo === "usuario") {
    m.querySelectorAll(".pendente").forEach((p) => p.remove());
    m.insertAdjacentHTML("beforeend", htmlPendentes());
  }
  renderDigitando();
  if (estavaPerto || it.tipo === "usuario") rolarFim();
  else if (novo) $("descer").hidden = false;
}

function htmlPendentes() {
  return st.pendentes
    .map((p) => `<div class="msg usuario pendente">${esc(p.texto)}<span class="fila">${p.fila ? "na fila, entra depois da etapa atual" : "enviando…"}</span></div>`)
    .join("");
}

function limpaPendentes() {
  const usados = new Set();
  const vistos = st.itens.filter((i) => i.tipo === "usuario").slice(-10).map((i) => i.texto.trim());
  st.pendentes = st.pendentes.filter((p) => {
    const k = vistos.findIndex((v, idx) => v.startsWith(p.texto.trim()) && !usados.has(idx));
    if (k >= 0) {
      usados.add(k);
      return false;
    }
    return true;
  });
}

function renderDigitando() {
  const m = $("mensagens");
  m.querySelector(".digitando")?.remove();
  const e = st.estados[st.tab];
  if (e?.trabalhando && !st.desligada && !e.pergunta) m.insertAdjacentHTML("beforeend", '<div class="digitando" aria-label="O agente está trabalhando"><i></i><i></i><i></i></div>');
}

$("mensagens").addEventListener("click", (e) => {
  const b = e.target.closest(".ferramenta > button");
  if (!b) return;
  const id = b.parentElement.dataset.id;
  if (st.abertas.has(id)) st.abertas.delete(id);
  else st.abertas.add(id);
  const it = st.itens.find((i) => i.id === id);
  if (it) atualizaItem(it, false);
});
$("mensagens").addEventListener("scroll", () => {
  if (perto()) $("descer").hidden = true;
});
$("descer").addEventListener("click", rolarFim);

// ---------- faixa: pergunta, conversa solta, espera no PC

function renderFaixa() {
  const f = $("faixa");
  const e = st.estados[st.tab];
  if (st.desligada) {
    const a = conversaAtual();
    f.innerHTML = `<p>${a ? "O agente desta conversa está fechado no PC. A conversa continua salva." : "Esta conversa não está aberta no PC."}</p>
      ${a ? `<div class="acoes"><button class="primario" data-acao="retomar">Retomar a conversa</button></div>` : ""}`;
    f.hidden = false;
    return;
  }
  if (e?.pergunta) {
    f.innerHTML = htmlPergunta(e.pergunta);
    f.hidden = false;
    return;
  }
  if (e?.esperaPc) {
    f.innerHTML = `<p>No PC, o agente espera você: ${esc(e.esperaPc)}. Responda por lá.</p>`;
    f.hidden = false;
    return;
  }
  f.hidden = true;
  f.innerHTML = "";
}

function htmlPergunta(p) {
  const resp = st.respostas.get(p.id) ?? new Map();
  st.respostas.set(p.id, resp);
  const qs = p.questions || [];
  const completas = qs.every((q) => resp.has(q.id));
  return `<div data-pergunta="${esc(p.id)}">
    ${qs
      .map((q) => {
        const r = resp.get(q.id);
        return `<div class="pergunta"><h4>${esc(q.prompt)}</h4><div class="opcoes">
          ${(q.options || [])
            .map((o, i) => `<button class="opcao" aria-pressed="${r?.index === i + 1}" data-q="${esc(q.id)}" data-i="${i + 1}"><span>${esc(o.label)}</span>${o.description ? `<small>${esc(o.description)}</small>` : ""}</button>`)
            .join("")}
          ${q.allowOther ? `<textarea class="outra" rows="1" data-q="${esc(q.id)}" placeholder="Outra resposta">${esc(r?.text ?? "")}</textarea>` : ""}
        </div></div>`;
      })
      .join("")}
    <div class="acoes" style="margin-top:12px"><button class="primario" data-acao="responder" ${completas ? "" : "disabled"}>${qs.length > 1 ? "Enviar respostas" : "Responder"}</button></div>
  </div>`;
}

$("faixa").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.acao === "retomar") {
    const a = conversaAtual();
    if (a) pedir("retomar", a.p.pasta, { tab: st.tab });
    return;
  }
  const caixa = b.closest("[data-pergunta]");
  if (!caixa) return;
  const id = caixa.dataset.pergunta;
  const resp = st.respostas.get(id);
  if (b.dataset.q) {
    resp.set(b.dataset.q, { index: Number(b.dataset.i) });
    renderFaixa();
    return;
  }
  if (b.dataset.acao === "responder") {
    const answers = [...resp].map(([qid, r]) => ({ id: qid, ...r }));
    if (manda({ t: "responder", tab: st.tab, id, answers })) {
      b.disabled = true;
      b.textContent = "Enviando…";
    }
  }
});
$("faixa").addEventListener("input", (e) => {
  const t = e.target.closest("textarea.outra");
  if (!t) return;
  const caixa = t.closest("[data-pergunta]");
  const resp = st.respostas.get(caixa.dataset.pergunta);
  const v = t.value.trim();
  if (v) resp.set(t.dataset.q, { text: v });
  else resp.delete(t.dataset.q);
  for (const o of caixa.querySelectorAll(`.opcao[data-q="${CSS.escape(t.dataset.q)}"]`)) o.setAttribute("aria-pressed", "false");
  const qs = [...caixa.querySelectorAll(".pergunta")].length;
  caixa.querySelector('[data-acao="responder"]').disabled = resp.size < qs;
  autoAltura(t);
});

// ---------- compor

const texto = $("texto");
function autoAltura(el) {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight + 2}px`;
}
function campoMudou() {
  autoAltura(texto);
  $("enviar").disabled = !texto.value.trim();
}
texto.addEventListener("input", () => {
  // Digitar enquanto ouve encerra o ditado e mantém o que já foi escrito.
  if (voz.ativa) voz.parar(true);
  campoMudou();
});
// No celular, Enter quebra a linha; o botão envia. Com teclado físico, Ctrl/Cmd+Enter envia.
texto.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    $("compor").requestSubmit();
  }
});
$("compor").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = texto.value.trim();
  if (voz.ativa) voz.parar(true);
  if (!t || !st.tab) return;
  if (st.desligada) return toast("Retome a conversa antes de mandar mensagem.", "erro");
  if (!manda({ t: "enviar", tab: st.tab, texto: t })) return;
  st.pendentes.push({ texto: t, fila: !!st.estados[st.tab]?.trabalhando });
  texto.value = "";
  autoAltura(texto);
  $("enviar").disabled = true;
  renderMensagens(true);
});
$("parar").addEventListener("click", () => {
  if (manda({ t: "parar", tab: st.tab })) toast("Pedido de parada enviado.");
});

// ---------- ditado por voz

// Uma frase por toque (continuous = false): no Chrome do Android, o modo contínuo e os resultados
// parciais duplicam texto (crbug 40272768, 40683967). Cada evento traz a frase inteira até ali,
// então o campo mostra "texto de antes + frase atual", sem somar resultados.
// `var`: mostrar() e renderConversa() podem rodar antes desta linha.
var voz = (() => {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const botao = $("falar");
  const erros = {
    "not-allowed": "O microfone está bloqueado. Toque no cadeado ao lado do endereço (ou em Permissões do app) e libere o microfone.",
    "service-not-allowed": "O microfone está bloqueado. Toque no cadeado ao lado do endereço (ou em Permissões do app) e libere o microfone.",
    "audio-capture": "Não encontrei o microfone do celular.",
    network: "Sem internet para reconhecer a voz. Tente de novo ou use o teclado.",
    "no-speech": "Não ouvi nada. Toque no microfone e fale de novo.",
  };
  const v = { ativa: false, parar() {} };
  if (!Rec || !window.isSecureContext) return v;
  botao.hidden = false;
  let rec = null, base = "", frase = "", erro = null, placeholder = "";

  const juntar = () => {
    if (!frase) return base;
    let f = frase.trim();
    if (!base.trim() || /[.!?]\s*$/.test(base)) f = f.charAt(0).toLocaleUpperCase("pt-BR") + f.slice(1);
    return base + (base && !/\s$/.test(base) ? " " : "") + f;
  };
  const marcar = (ligada) => {
    v.ativa = ligada;
    botao.setAttribute("aria-pressed", String(ligada));
    botao.setAttribute("aria-label", ligada ? "Parar de ouvir" : "Falar");
    if (ligada) {
      placeholder = texto.placeholder;
      texto.placeholder = "Ouvindo… fale agora";
    } else if (placeholder) texto.placeholder = placeholder;
  };

  v.parar = (manter) => {
    if (!rec) return;
    const r = rec;
    rec = null;
    if (manter) texto.value = juntar();
    r.onresult = r.onerror = r.onend = null;
    r.abort();
    marcar(false);
    campoMudou();
  };

  botao.addEventListener("click", () => {
    if (rec) {
      // Tocar de novo encerra e entrega o que já foi ouvido.
      rec.stop();
      return;
    }
    base = texto.value;
    frase = "";
    erro = null;
    rec = new Rec();
    rec.lang = "pt-BR";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      frase = e.results[e.results.length - 1][0].transcript;
      texto.value = juntar();
      campoMudou();
    };
    rec.onerror = (e) => (erro = e.error);
    rec.onend = () => {
      const ouviu = !!frase.trim();
      texto.value = juntar();
      rec = null;
      marcar(false);
      campoMudou();
      if (erro && erro !== "aborted") toast(erros[erro] || "Não deu para ouvir agora. Tente de novo.", "erro");
      else if (!ouviu) toast(erros["no-speech"], "erro");
    };
    try {
      rec.start();
    } catch {
      rec = null;
      return toast("Não deu para ligar o microfone agora. Tente de novo.", "erro");
    }
    marcar(true);
    navigator.vibrate?.(20);
  });
  return v;
})();

// ---------- instalar

let pedidoInstalar = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  pedidoInstalar = e;
  $("instalar").hidden = false;
});
$("instalar").addEventListener("click", async () => {
  if (!pedidoInstalar) return;
  pedidoInstalar.prompt();
  await pedidoInstalar.userChoice.catch(() => {});
  pedidoInstalar = null;
  $("instalar").hidden = true;
});
window.addEventListener("appinstalled", () => ($("instalar").hidden = true));

function dicaInstalar() {
  const instalado = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (instalado || !/iPhone|iPad/.test(navigator.userAgent)) return "";
  return `<p class="dica">Para usar como app: toque em Compartilhar e depois em Adicionar à Tela de Início.</p>`;
}

// ---------- início

if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => {});

// O QR traz #parear=<código>. Com o app já aberto, o link novo só muda o hash (hashchange).
async function lerPareamento() {
  const codigo = new URLSearchParams(location.hash.slice(1)).get("parear");
  if (!codigo) return false;
  history.replaceState(null, "", "/");
  if (!(await parear(codigo))) return true;
  const velho = st.ws;
  st.ws = null;
  velho?.close();
  st.tentativas = 0;
  conectar();
  return true;
}
window.addEventListener("hashchange", lerPareamento);
(async () => {
  if (!(await lerPareamento())) conectar();
})();

// Ponte de teste (docs/CELULAR.md): só leitura do estado, para os testes pelo Playwright.
globalThis.__TEST_BRIDGE__ = { snapshot: () => ({ conectado: st.conectado, tab: st.tab, itens: st.itens.length, pendentes: st.pendentes.length, estado: st.estados[st.tab] ?? null }) };
