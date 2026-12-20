// Painel "Cópias das conversas" de um projeto (docs/COPIAS.md). Marcação fixa: nomes e caminhos entram como texto.
import { invoke } from "@tauri-apps/api/core";

const $ = (id) => document.getElementById(`copias-${id}`);
const leaf = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const problem = (err) => err?.message || String(err || "Não foi possível concluir a operação.");

const content = `
  <header class="copias-head">
    <div><p class="copias-eyebrow">Configurações do projeto</p><h2 id="copias-title">Cópias das conversas</h2></div>
    <button id="copias-close" class="copias-icon-btn" type="button" aria-label="Fechar cópias das conversas" title="Fechar (Esc)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8"/></svg></button>
  </header>
  <div class="copias-project"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5h5l2 2h8v8.75h-15z"/></svg>
    <span>Projeto:</span> <strong id="copias-project"></strong><span id="copias-path"></span></div>
  <div id="copias-scroll">
    <section id="copias-nogit" hidden>
      <p>Este projeto não tem Git. Sem Git, todas as conversas trabalham na pasta do projeto, e o Estúdio só avisa quando outra está ativa.</p>
      <div class="copias-actions"><button id="copias-init" class="primary" type="button" aria-describedby="copias-init-hint">Iniciar Git aqui</button></div>
      <p id="copias-init-hint" class="copias-note">Cria o repositório no ramo main, deixa node_modules e os .env de fora, cria um .gitignore se não houver e faz o primeiro commit com os arquivos atuais. Nada sai do computador.</p>
    </section>
    <section id="copias-git" hidden>
      <label class="copias-check"><input id="copias-auto" type="checkbox"> Abrir em cópia quando outra conversa do projeto já estiver aberta</label>
      <p class="copias-note">Também dá para pedir uma cópia em Conversas › Nova conversa em cópia. Cada cópia sai do último commit do ramo <strong id="copias-branch"></strong>, num ramo próprio; o que não foi commitado na pasta do projeto não vai junto.</p>
      <h3>Cópias</h3>
      <ul id="copias-list" aria-label="Cópias deste projeto"></ul>
      <p id="copias-empty" class="copias-note" hidden>Nenhuma cópia ainda.</p>
      <details id="copias-scripts"><summary>Scripts do projeto</summary>
        <div class="copias-scripts-body">
          <p class="copias-note">Rodam no Git Bash, na pasta da cópia, com até 30 min. Use para instalar dependências, como <code>npm ci</code>. Variáveis: <code>{{ root_path }}</code> (pasta do projeto), <code>{{ worktree_path }}</code> (cópia) e <code>{{ worktree_id }}</code>. Os .env já são copiados sozinhos. Os scripts ficam no Estúdio, não no repositório.</p>
          <label for="copias-after">Depois de criar uma cópia</label>
          <textarea id="copias-after" rows="3" spellcheck="false" placeholder="npm ci"></textarea>
          <label for="copias-before">Antes de remover uma cópia</label>
          <textarea id="copias-before" rows="2" spellcheck="false"></textarea>
          <div class="copias-actions"><button id="copias-save" class="secondary" type="button">Salvar scripts</button></div>
        </div></details>
      <p class="copias-note copias-foot">Limpeza: uma cópia sem conversa aberta há 24 h tem a pasta recolhida depois de 7 dias parada ou se passar das 10 mais recentes. O ramo fica e a pasta volta quando a conversa é retomada. Nada é recolhido com trabalho não commitado ou um .env diferente do projeto.</p>
    </section>
  </div>
  <p id="copias-status" class="copias-feedback" role="status"></p><p id="copias-error" class="copias-feedback" role="alert"></p>`;

export function createCopias({ onChanged = () => {} } = {}) {
  const dialog = document.getElementById("copias-dialog");
  dialog.innerHTML = content;
  let project = null, info = null, titles = new Map(), busy = false;

  const note = (msg = "", error = false) => { $("status").textContent = error ? "" : msg; $("error").textContent = error ? msg : ""; };
  $("close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  async function run(label, fn) {
    if (busy) return;
    busy = true; dialog.setAttribute("aria-busy", "true"); note(label);
    try { const msg = await fn(); note(msg ?? ""); }
    catch (err) { note(problem(err), true); }
    finally { busy = false; dialog.removeAttribute("aria-busy"); }
    await load(false);
    onChanged(project);
  }

  async function ask(title, message, ok) {
    return invoke("confirm", { title, message, ok, cancel: "Cancelar" }).catch(() => false);
  }

  function row(c) {
    const li = document.createElement("li");
    li.className = "copias-item";
    const head = document.createElement("div"); head.className = "copias-item-head";
    const name = document.createElement("strong"); name.textContent = titles.get(c.pasta) || "Sem mensagens ainda";
    const state = document.createElement("span"); state.className = "copias-state";
    state.dataset.state = c.aberta ? "open" : c.existe ? "disk" : "gone";
    state.textContent = c.aberta ? "conversa aberta" : c.existe ? "na pasta" : "recolhida, o ramo fica";
    head.append(name, state);
    const meta = document.createElement("p"); meta.className = "copias-meta";
    const parts = [c.ramo];
    parts.push(c.aTrazer ? plural(c.aTrazer, "commit a trazer", "commits a trazer") : "nada a trazer");
    if (c.pendentes) parts.push(plural(c.pendentes, "arquivo não commitado", "arquivos não commitados"));
    if (c.atividadeMs) parts.push(`usada ${new Date(c.atividadeMs).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`);
    meta.textContent = parts.join(" · ");
    li.append(head, meta);
    if (c.problema) { const p = document.createElement("p"); p.className = "copias-problem"; p.textContent = c.problema; li.append(p); }
    const acts = document.createElement("div"); acts.className = "copias-actions";
    const button = (text, fn, disabled = false, title = "") => {
      const b = document.createElement("button"); b.type = "button"; b.className = "secondary"; b.textContent = text;
      b.disabled = disabled; if (title) b.title = title; b.addEventListener("click", fn); acts.append(b);
    };
    if (c.existe) button("Abrir pasta", () => invoke("open_folder", { folder: c.pasta }).catch((e) => note(problem(e), true)));
    if (c.existe) button("Recolher", () => run("Recolhendo a pasta…", async () => {
      try { await invoke("copia_remover", { cwd: c.pasta, apagar: false, forcar: false }); }
      catch (err) {
        const msg = problem(err);
        if (!/script/.test(msg) || !(await ask("Recolher assim mesmo?", `${msg}\n\nRecolher a pasta mesmo assim? O ramo ${c.ramo} fica.`, "Recolher"))) throw err;
        await invoke("copia_remover", { cwd: c.pasta, apagar: false, forcar: true });
      }
      return "Pasta recolhida. O ramo continua e a pasta volta ao retomar a conversa.";
    }), c.aberta, c.aberta ? "Feche a conversa desta cópia antes." : "Apaga só a pasta; o ramo fica.");
    button("Apagar", async () => {
      const lost = c.aTrazer ? `\n\n${plural(c.aTrazer, "commit ainda não foi trazido", "commits ainda não foram trazidos")} para o projeto e ${c.aTrazer === 1 ? "se perde" : "se perdem"}.` : "";
      if (!(await ask("Apagar esta cópia?", `Apaga a pasta e o ramo ${c.ramo}. A conversa sai da lista do projeto.${lost}`, "Apagar"))) return;
      run("Apagando a cópia…", async () => { await invoke("copia_remover", { cwd: c.pasta, apagar: true, forcar: !!c.problema }); return "Cópia apagada."; });
    }, c.aberta, c.aberta ? "Feche a conversa desta cópia antes." : "");
    li.append(acts);
    return li;
  }

  function render() {
    $("project").textContent = leaf(project.folder);
    $("path").textContent = project.folder;
    $("nogit").hidden = info.git;
    $("git").hidden = !info.git;
    if (!info.git) return;
    $("auto").checked = !info.ajustes.semAutomatica;
    $("branch").textContent = info.ramo || "aberto no projeto";
    $("list").replaceChildren(...info.copias.map(row));
    $("empty").hidden = info.copias.length > 0;
  }

  async function load(fresh) {
    if (!project) return;
    const folder = project.folder;
    const [i, chats] = await Promise.all([
      invoke("copia_info", { folder }),
      invoke("chat_list", { folder }).catch(() => []),
    ]).catch((err) => { note(problem(err), true); return [null, []]; });
    if (!i || project?.folder !== folder) return;
    info = i;
    titles = new Map();
    for (const c of chats) if (c.folder && c.title && !titles.has(c.folder)) titles.set(c.folder, c.title);
    if (fresh) { $("after").value = i.ajustes.depoisDeCriar; $("before").value = i.ajustes.antesDeRemover; }
    render();
  }

  const save = (patch, msg) => run("Salvando…", async () => {
    const ajustes = { ...info.ajustes, ...patch };
    await invoke("copia_ajustes", { folder: project.folder, ajustes });
    return msg;
  });
  $("auto").addEventListener("change", (e) => save({ semAutomatica: !e.target.checked },
    e.target.checked ? "A segunda conversa aberta ao mesmo tempo nasce numa cópia." : "As conversas novas abrem na pasta do projeto, a não ser que você peça uma cópia."));
  $("save").addEventListener("click", () => save({ depoisDeCriar: $("after").value, antesDeRemover: $("before").value }, "Scripts salvos. Valem para as próximas cópias."));
  $("init").addEventListener("click", () => run("Iniciando o Git…", async () => {
    await invoke("copia_git_init", { folder: project.folder });
    return "Git iniciado com o primeiro commit. As próximas conversas podem ganhar cópia.";
  }));

  return {
    async open(p) {
      project = p; info = null; note("");
      $("scroll").scrollTop = 0;
      if (!dialog.open) dialog.showModal();
      $("close").focus();
      await load(true);
    },
    get isOpen() { return dialog.open; },
  };
}
