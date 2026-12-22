//! Cópias das conversas (docs/COPIAS.md): um `git worktree` por conversa, no desenho do Cezar 0.22
//! (open-mercato/cezar, MIT). A cópia fica em `<projeto>\.estudio\copias\<id>`, num ramo `estudio/<id>`.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::io::Read;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const HOUR_MS: u64 = 3_600_000;
/// Uma cópia sem conversa aberta só é recolhida 24 h depois da última atividade (Cezar: grace 24 h).
const GRACE_MS: u64 = 24 * HOUR_MS;
/// Parada há 7 dias, a pasta é recolhida (Cezar: worktreeIdleDays 7).
const IDLE_MS: u64 = 7 * 24 * HOUR_MS;
/// Ficam as 10 cópias mais recentes de cada projeto (Cezar: worktreeRetention 10).
const RETENTION: usize = 10;
const SCRIPT_TIMEOUT: Duration = Duration::from_secs(30 * 60);
const FETCH_TIMEOUT: Duration = Duration::from_secs(15);
const GIT_TIMEOUT: Duration = Duration::from_secs(60);
const ADD_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// Janela em que um turno gravado por fora do Desktop conta como em andamento (a mesma do aviso de outra sessão).
const ACTIVE_MS: u64 = 10 * 60_000;
const TAIL: usize = 1800;

/// Mesmos textos do Cezar (`server/init-git.ts`).
const DEFAULT_GITIGNORE: &str = "node_modules/\n.env\n.env.*\n!.env.example\n.DS_Store\n*.log\n";
const LOCAL_EXCLUDES: &str = "\n# estudio: segredos e dependências instaladas fora do primeiro commit\nnode_modules/\n.env\n.env.*\n!.env.example\n";

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Ajustes {
    /// A cópia automática na segunda conversa está desligada neste projeto.
    pub sem_automatica: bool,
    pub depois_de_criar: String,
    pub antes_de_remover: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Copia {
    pub id: String,
    pub projeto: String,
    /// Raiz do worktree.
    pub raiz: String,
    /// Onde a conversa trabalha: a raiz, ou a subpasta equivalente à do projeto no repositório.
    pub pasta: String,
    pub ramo: String,
    /// Ramo (ou commit, com HEAD solto) de onde a cópia saiu.
    pub base: String,
    pub base_sha: String,
    pub criada_ms: u64,
    pub usada_ms: u64,
    #[serde(default)]
    pub problema: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Dados {
    projetos: BTreeMap<String, Ajustes>,
    copias: Vec<Copia>,
}

pub struct Copias {
    path: Option<PathBuf>,
    gravar: Mutex<()>,
    /// Pasta de trabalho de cada aba com o estúdio vivo: uma cópia aberta nunca é recolhida.
    abertas: Mutex<HashMap<String, String>>,
}

/// Resultado de criar ou preparar uma cópia: o script "depois de criar" pode ter falhado.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Pronta {
    pub copia: Copia,
    /// Arquivos alterados e não commitados na pasta do projeto, que não foram para a cópia.
    pub de_fora: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub script_falhou: Option<String>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Estado {
    pub ramo: String,
    /// Ramo aberto na pasta do projeto, para onde o trabalho volta.
    pub alvo: String,
    pub a_trazer: u32,
    pub atras: u32,
    pub pendentes: u32,
    pub conflito: bool,
    pub github: bool,
    pub existe: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    #[serde(flatten)]
    pub copia: Copia,
    pub existe: bool,
    pub aberta: bool,
    pub atividade_ms: u64,
    pub a_trazer: u32,
    pub pendentes: u32,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub git: bool,
    pub ramo: Option<String>,
    pub ajustes: Ajustes,
    pub copias: Vec<Item>,
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn key(p: &str) -> String {
    p.trim_end_matches(['\\', '/']).replace('/', "\\").to_lowercase()
}

fn win(p: &str) -> String {
    p.replace('/', "\\")
}

// ---- processos

struct Saida {
    ok: bool,
    out: String,
    err: String,
}

fn tail(s: &str) -> String {
    let t = s.trim();
    if t.len() <= TAIL {
        return t.to_string();
    }
    let mut i = t.len() - TAIL;
    while !t.is_char_boundary(i) {
        i += 1;
    }
    format!("…{}", &t[i..])
}

fn executar(mut cmd: Command, timeout: Duration) -> Result<Saida, String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).creation_flags(CREATE_NO_WINDOW);
    let mut child = cmd.spawn().map_err(|_| "Não encontrei o Git neste computador. Instale o Git para Windows.".to_string())?;
    let mut out = child.stdout.take().unwrap();
    let mut err = child.stderr.take().unwrap();
    let ro = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = out.read_to_end(&mut b);
        b
    });
    let re = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = err.read_to_end(&mut b);
        b
    });
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(40)),
            _ => {
                // A árvore inteira: um script do projeto pode ter aberto filhos.
                let _ = Command::new("taskkill").args(["/PID", &child.id().to_string(), "/T", "/F"]).creation_flags(CREATE_NO_WINDOW).output();
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let out = String::from_utf8_lossy(&ro.join().unwrap_or_default()).into_owned();
    let mut err = String::from_utf8_lossy(&re.join().unwrap_or_default()).into_owned();
    if status.is_none() {
        err.push_str(&format!("\nInterrompido depois de {} s.", timeout.as_secs()));
    }
    Ok(Saida { ok: status.is_some_and(|s| s.success()), out, err })
}

fn git_exe() -> PathBuf {
    let bases = [std::env::var_os("ProgramFiles"), std::env::var_os("LOCALAPPDATA").map(|p| Path::new(&p).join("Programs").into_os_string())];
    for b in bases.into_iter().flatten() {
        let p = Path::new(&b).join("Git").join("cmd").join("git.exe");
        if p.is_file() {
            return p;
        }
    }
    PathBuf::from("git")
}

fn bash_exe() -> Option<PathBuf> {
    let git = git_exe();
    let from_git = git.parent().and_then(|p| p.parent()).map(|g| g.join("bin").join("bash.exe"));
    from_git.filter(|p| p.is_file())
}

fn git_em(cwd: &Path, args: &[&str], timeout: Duration) -> Result<Saida, String> {
    let mut cmd = Command::new(git_exe());
    cmd.arg("-C").arg(cwd).args(args).current_dir(cwd);
    // Nunca um repositório herdado nem uma pergunta de credencial sem tela.
    for v in ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"] {
        cmd.env_remove(v);
    }
    cmd.env("GIT_TERMINAL_PROMPT", "0").env("GCM_INTERACTIVE", "never");
    executar(cmd, timeout)
}

fn git(cwd: &Path, args: &[&str]) -> Result<Saida, String> {
    git_em(cwd, args, GIT_TIMEOUT)
}

fn linha(s: &Saida) -> String {
    s.out.trim().to_string()
}

fn erro(s: &Saida) -> String {
    let e = s.err.trim();
    let e = if e.is_empty() { s.out.trim() } else { e };
    e.lines().find(|l| !l.trim().is_empty()).unwrap_or("").to_string()
}

fn contar(s: &Saida) -> u32 {
    if s.ok { s.out.lines().filter(|l| !l.trim().is_empty()).count() as u32 } else { 0 }
}

// ---- disco

fn espaco(p: &Path) -> Option<(u64, u64)> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let mut free = 0u64;
    let mut total = 0u64;
    let dir = HSTRING::from(p.as_os_str());
    unsafe { GetDiskFreeSpaceExW(&dir, Some(&mut free), Some(&mut total), None) }.ok()?;
    Some((free, total))
}

/// Cezar (`disk-space.ts`): abaixo de 1 GB livre, ou de 2% do disco quando é menor, a cópia não nasce.
fn piso(total: u64) -> u64 {
    (1u64 << 30).min(total / 50)
}

fn gb(b: u64) -> String {
    format!("{:.1} GB", b as f64 / (1u64 << 30) as f64).replace('.', ",")
}

// ---- repositório do projeto

struct Repo {
    /// A pasta do projeto dentro do repositório (vazia quando o projeto é a raiz).
    rel: PathBuf,
}

fn repo(project: &Path) -> Option<Repo> {
    let s = git(project, &["rev-parse", "--show-toplevel"]).ok().filter(|s| s.ok)?;
    let top = PathBuf::from(win(&linha(&s)));
    let ps = win(project.to_string_lossy().trim_end_matches(['\\', '/']));
    let (pk, tk) = (key(&ps), key(&top.to_string_lossy()));
    let rel = if pk == tk {
        PathBuf::new()
    } else if pk.starts_with(&format!("{tk}\\")) && ps.is_char_boundary(tk.len() + 1) {
        PathBuf::from(&ps[tk.len() + 1..]) // o nome real da subpasta; a comparação é em minúsculas
    } else {
        return None;
    };
    Some(Repo { rel })
}

fn ramo_atual(project: &Path) -> Option<String> {
    git(project, &["symbolic-ref", "--quiet", "--short", "HEAD"]).ok().filter(|s| s.ok).map(|s| linha(&s)).filter(|s| !s.is_empty())
}

fn sha(cwd: &Path, rev: &str) -> Option<String> {
    git(cwd, &["rev-parse", "--verify", "--quiet", &format!("{rev}^{{commit}}")]).ok().filter(|s| s.ok).map(|s| linha(&s))
}

/// Ramo de onde a cópia sai (Cezar `resolveBaseRef`): o remoto, buscado antes, só quando o local está atrás dele.
fn base(project: &Path) -> Result<(String, String), String> {
    let Some(branch) = ramo_atual(project) else {
        let s = sha(project, "HEAD").ok_or("O projeto ainda não tem nenhum commit. Faça o primeiro commit antes de abrir uma cópia.")?;
        return Ok((s.clone(), s));
    };
    let local = sha(project, &branch).ok_or("O ramo aberto no projeto ainda não tem nenhum commit. Faça o primeiro commit antes de abrir uma cópia.")?;
    let up = git(project, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", &format!("{branch}@{{upstream}}")])
        .ok()
        .filter(|s| s.ok)
        .map(|s| linha(&s));
    if let Some((remote, rb)) = up.as_deref().and_then(|u| u.split_once('/')) {
        let _ = git_em(project, &["fetch", "--quiet", "--no-tags", remote, rb], FETCH_TIMEOUT);
        if let Some(r) = up.as_deref().and_then(|u| sha(project, u)) {
            if r != local && git(project, &["merge-base", "--is-ancestor", &local, &r]).is_ok_and(|s| s.ok) {
                return Ok((branch, r));
            }
        }
    }
    Ok((branch, local))
}

fn novo_id() -> String {
    let mut b = [0u8; 4];
    let _ = getrandom::fill(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn ramo_existe(project: &Path, ramo: &str) -> bool {
    [format!("refs/heads/{ramo}"), format!("refs/remotes/origin/{ramo}")]
        .iter()
        .any(|r| git(project, &["show-ref", "--verify", "--quiet", r]).is_ok_and(|s| s.ok))
}

/// Os `.env` e `.env.*` da pasta do projeto que a cópia ainda não tem.
fn copiar_env(project: &Path, pasta: &Path) {
    let Ok(entries) = std::fs::read_dir(project) else { return };
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let is_env = name == ".env" || name.starts_with(".env.");
        if is_env && e.file_type().is_ok_and(|t| t.is_file()) && !pasta.join(&name).exists() {
            let _ = std::fs::copy(e.path(), pasta.join(&name));
        }
    }
}

fn env_diferente(project: &Path, pasta: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(pasta) else { return false };
    entries.flatten().any(|e| {
        let name = e.file_name().to_string_lossy().into_owned();
        (name == ".env" || name.starts_with(".env.")) && e.file_type().is_ok_and(|t| t.is_file()) && {
            let mine = std::fs::read(e.path()).ok();
            let theirs = std::fs::read(project.join(&name)).ok();
            // Um .env que só existe na cópia também é trabalho dela.
            mine != theirs && (theirs.is_some() || mine.is_some_and(|m| !m.is_empty()))
        }
    })
}

/// Aspas simples do bash, como o Cezar faz com as variáveis.
fn aspas(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

fn rodar_script(script: &str, c: &Copia) -> Result<(), String> {
    if script.trim().is_empty() {
        return Ok(());
    }
    let bash = bash_exe().ok_or("O script do projeto precisa do Git Bash, que não encontrei. Instale o Git para Windows.")?;
    let fwd = |p: &str| aspas(&p.replace('\\', "/"));
    let texto = script
        .replace("{{ root_path }}", &fwd(&c.projeto))
        .replace("{{root_path}}", &fwd(&c.projeto))
        .replace("{{ worktree_path }}", &fwd(&c.pasta))
        .replace("{{worktree_path}}", &fwd(&c.pasta))
        .replace("{{ worktree_id }}", &aspas(&c.id))
        .replace("{{worktree_id}}", &aspas(&c.id));
    let mut cmd = Command::new(bash);
    cmd.arg("-c").arg(texto).current_dir(&c.pasta);
    cmd.env("ESTUDIO_COPIA_PASTA", &c.pasta).env("ESTUDIO_PROJETO", &c.projeto);
    let s = executar(cmd, SCRIPT_TIMEOUT)?;
    if s.ok {
        Ok(())
    } else {
        let both = format!("{}\n{}", s.out.trim(), s.err.trim());
        Err(tail(&both))
    }
}

/// O ramo da cópia volta ao worktree: pasta recolhida, ou removida à mão.
fn materializar(c: &Copia) -> Result<(), String> {
    let project = Path::new(&c.projeto);
    let _ = git(project, &["worktree", "prune"]);
    if !ramo_existe(project, &c.ramo) {
        return Err(format!("O ramo {} desta cópia foi apagado. A conversa não pode voltar à cópia.", c.ramo));
    }
    disco(project)?;
    let s = git_em(project, &["worktree", "add", &c.raiz, &c.ramo], ADD_TIMEOUT)?;
    if !s.ok {
        return Err(format!("Não consegui recriar a cópia: {}", erro(&s)));
    }
    Ok(())
}

fn disco(project: &Path) -> Result<(), String> {
    if let Some((free, total)) = espaco(project) {
        if free < piso(total) {
            return Err(format!(
                "Há só {} livres neste disco. Libere espaço ou recolha cópias antigas em Cópias das conversas.",
                gb(free)
            ));
        }
    }
    Ok(())
}

fn ignorar_pasta(project: &Path) {
    let dir = project.join(".estudio");
    let _ = std::fs::create_dir_all(dir.join("copias"));
    let gi = dir.join(".gitignore");
    if !gi.exists() {
        let _ = std::fs::write(gi, "# Cópias das conversas do Estúdio Desktop (docs/COPIAS.md)\n*\n");
    }
    // O índice do CodeGraph do perfil nasce em cada pasta onde o Pi abre: o commit automático não o leva
    // para o ramo. Vale só neste clone (info/exclude, comum aos worktrees), nunca num arquivo do projeto.
    let common = git(project, &["rev-parse", "--path-format=absolute", "--git-common-dir"]).ok().filter(|s| s.ok).map(|s| PathBuf::from(win(&linha(&s))));
    if let Some(exclude) = common.map(|c| c.join("info").join("exclude")) {
        let old = std::fs::read_to_string(&exclude).unwrap_or_default();
        if !old.lines().any(|l| l.trim() == ".codegraph/") {
            let _ = std::fs::create_dir_all(exclude.parent().unwrap_or(project));
            let sep = if old.is_empty() || old.ends_with('\n') { "" } else { "\n" };
            let _ = std::fs::write(&exclude, format!("{old}{sep}# estudio: índice local do CodeGraph\n.codegraph/\n"));
        }
    }
}

fn newest_ms(dir: &Path) -> u64 {
    std::fs::read_dir(dir)
        .map(|it| {
            it.flatten()
                .filter_map(|e| e.metadata().ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .max()
                .unwrap_or(0)
        })
        .unwrap_or(0)
}

/// Última atividade: o registro e a conversa mais recente gravada na cópia.
fn atividade(c: &Copia) -> u64 {
    let sessions = crate::recentes::sessions_dir(&c.pasta).map(|d| newest_ms(&d)).unwrap_or(0);
    c.usada_ms.max(sessions)
}

impl Copias {
    pub fn new(dir: Option<PathBuf>) -> Self {
        Self { path: dir.map(|d| d.join("copias.json")), gravar: Mutex::new(()), abertas: Mutex::new(HashMap::new()) }
    }

    fn ler(&self) -> Dados {
        self.path
            .as_ref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    fn salvar(&self, d: &Dados) -> Result<(), String> {
        let Some(path) = &self.path else { return Ok(()) };
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let json = serde_json::to_string_pretty(d).map_err(|_| "Não consegui gravar as cópias.")?;
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, json).and_then(|_| std::fs::rename(&tmp, path)).map_err(|_| "Não consegui gravar as cópias.".to_string())
    }

    /// Lê, muda e grava sob a trava (a varredura e a interface podem gravar ao mesmo tempo).
    fn mudar<T>(&self, f: impl FnOnce(&mut Dados) -> T) -> Result<T, String> {
        let _g = self.gravar.lock().unwrap_or_else(|e| e.into_inner());
        let mut d = self.ler();
        let v = f(&mut d);
        self.salvar(&d)?;
        Ok(v)
    }

    pub fn ajustes(&self, project: &str) -> Ajustes {
        self.ler().projetos.get(&key(project)).cloned().unwrap_or_default()
    }

    pub fn salvar_ajustes(&self, project: &str, a: Ajustes) -> Result<(), String> {
        if a.depois_de_criar.len() > 32 * 1024 || a.antes_de_remover.len() > 32 * 1024 {
            return Err("O script passa de 32 KB.".into());
        }
        self.mudar(|d| {
            if a == Ajustes::default() {
                d.projetos.remove(&key(project));
            } else {
                d.projetos.insert(key(project), a);
            }
        })
    }

    pub fn da_pasta(&self, pasta: &str) -> Option<Copia> {
        let k = key(pasta);
        self.ler().copias.into_iter().find(|c| key(&c.pasta) == k)
    }

    pub fn do_projeto(&self, project: &str) -> Vec<Copia> {
        let k = key(project);
        self.ler().copias.into_iter().filter(|c| key(&c.projeto) == k).collect()
    }

    pub fn abrir(&self, tab: &str, pasta: &str) {
        self.abertas.lock().unwrap_or_else(|e| e.into_inner()).insert(tab.to_string(), key(pasta));
        let k = key(pasta);
        let _ = self.mudar(|d| {
            if let Some(c) = d.copias.iter_mut().find(|c| key(&c.pasta) == k) {
                c.usada_ms = now_ms();
            }
        });
    }

    pub fn fechar(&self, tab: &str) {
        let pasta = self.abertas.lock().unwrap_or_else(|e| e.into_inner()).remove(tab);
        if let Some(k) = pasta {
            let _ = self.mudar(|d| {
                if let Some(c) = d.copias.iter_mut().find(|c| key(&c.pasta) == k) {
                    c.usada_ms = now_ms();
                }
            });
        }
    }

    fn aberta(&self, c: &Copia) -> bool {
        let k = key(&c.pasta);
        self.abertas.lock().unwrap_or_else(|e| e.into_inner()).values().any(|p| *p == k)
    }

    /// Primeira mensagem: precisa de cópia? Projeto com Git, cópia automática ligada e outra conversa
    /// trabalhando na pasta do projeto: no Desktop (`viva`) ou fora dele, num turno gravado há menos de
    /// 10 min. `proprias` são as conversas que o Desktop já julgou pelo estado.
    pub fn precisa(&self, project: &str, viva: bool, proprias: &[String]) -> bool {
        if self.ajustes(project).sem_automatica || repo(Path::new(project)).is_none() {
            return false;
        }
        viva || crate::recentes::em_andamento(project, ACTIVE_MS, proprias)
    }

    pub fn criar(&self, project: &str) -> Result<Pronta, String> {
        let p = Path::new(project);
        if !p.is_dir() {
            return Err("A pasta do projeto não está disponível.".into());
        }
        let r = repo(p).ok_or("Este projeto não tem Git. Inicie o Git em Cópias das conversas para separar as conversas.")?;
        disco(p)?;
        let (base, base_sha) = base(p)?;
        let mut id = novo_id();
        for _ in 0..8 {
            if !ramo_existe(p, &format!("estudio/{id}")) && !p.join(".estudio").join("copias").join(&id).exists() {
                break;
            }
            id = novo_id();
        }
        let ramo = format!("estudio/{id}");
        ignorar_pasta(p);
        let raiz = p.join(".estudio").join("copias").join(&id);
        let s = git_em(p, &["worktree", "add", "--no-track", "-b", &ramo, &raiz.to_string_lossy(), &base_sha], ADD_TIMEOUT)?;
        if !s.ok {
            return Err(format!("Não consegui criar a cópia: {}", erro(&s)));
        }
        let pasta = if r.rel.as_os_str().is_empty() { raiz.clone() } else { raiz.join(&r.rel) };
        let now = now_ms();
        let c = Copia {
            id,
            projeto: project.to_string(),
            raiz: raiz.to_string_lossy().into_owned(),
            pasta: pasta.to_string_lossy().into_owned(),
            ramo,
            base,
            base_sha,
            criada_ms: now,
            usada_ms: now,
            problema: None,
        };
        self.mudar(|d| d.copias.push(c.clone()))?;
        copiar_env(p, &pasta);
        let de_fora = git(p, &["status", "--porcelain", "--", "."]).map(|s| contar(&s)).unwrap_or(0);
        let script_falhou = rodar_script(&self.ajustes(project).depois_de_criar, &c).err();
        Ok(Pronta { copia: c, de_fora, script_falhou })
    }

    /// Antes de abrir uma conversa na cópia: recria a pasta recolhida (e roda o script de novo).
    pub fn preparar(&self, pasta: &str) -> Result<Pronta, String> {
        let c = self.da_pasta(pasta).ok_or("Esta cópia não está mais registrada.")?;
        if Path::new(&c.pasta).is_dir() {
            return Ok(Pronta { copia: c, de_fora: 0, script_falhou: None });
        }
        materializar(&c)?;
        copiar_env(Path::new(&c.projeto), Path::new(&c.pasta));
        let script_falhou = rodar_script(&self.ajustes(&c.projeto).depois_de_criar, &c).err();
        Ok(Pronta { copia: c, de_fora: 0, script_falhou })
    }

    pub fn repetir_script(&self, pasta: &str) -> Result<Option<String>, String> {
        let c = self.da_pasta(pasta).ok_or("Esta cópia não está mais registrada.")?;
        Ok(rodar_script(&self.ajustes(&c.projeto).depois_de_criar, &c).err())
    }

    /// Cópia de uma conversa já gravada: procura o id nas pastas de conversas das cópias do projeto.
    pub fn da_conversa(&self, project: &str, session: &str) -> Option<Copia> {
        self.do_projeto(project).into_iter().find(|c| crate::recentes::session_file(&c.pasta, session).is_some())
    }

    pub fn estado(&self, pasta: &str) -> Result<Estado, String> {
        let c = self.da_pasta(pasta).ok_or("Esta cópia não está mais registrada.")?;
        let project = Path::new(&c.projeto);
        let alvo = ramo_atual(project).unwrap_or_else(|| c.base.clone());
        let n = |a: &str, b: &str| git(project, &["rev-list", "--count", &format!("{a}..{b}")]).ok().filter(|s| s.ok).and_then(|s| linha(&s).parse().ok()).unwrap_or(0);
        let existe = Path::new(&c.pasta).is_dir();
        let (pendentes, conflito) = if existe {
            let w = Path::new(&c.pasta);
            let p = git(w, &["status", "--porcelain"]).map(|s| contar(&s)).unwrap_or(0);
            let u = git(w, &["diff", "--name-only", "--diff-filter=U"]).map(|s| contar(&s) > 0).unwrap_or(false);
            (p, u)
        } else {
            (0, false)
        };
        let github = git(project, &["remote", "get-url", "origin"]).is_ok_and(|s| s.ok && linha(&s).to_lowercase().contains("github.com"));
        Ok(Estado { a_trazer: n(&alvo, &c.ramo), atras: n(&c.ramo, &alvo), ramo: c.ramo, alvo, pendentes, conflito, github, existe })
    }

    pub fn info(&self, project: &str) -> Info {
        let p = Path::new(project);
        let git_ok = repo(p).is_some();
        let alvo = if git_ok { ramo_atual(p) } else { None };
        let mut copias: Vec<Item> = self
            .do_projeto(project)
            .into_iter()
            .map(|c| {
                let existe = Path::new(&c.pasta).is_dir();
                let target = alvo.clone().unwrap_or_else(|| c.base.clone());
                let a_trazer = git(p, &["rev-list", "--count", &format!("{target}..{}", c.ramo)])
                    .ok()
                    .filter(|s| s.ok)
                    .and_then(|s| linha(&s).parse().ok())
                    .unwrap_or(0);
                let pendentes = if existe { git(Path::new(&c.pasta), &["status", "--porcelain"]).map(|s| contar(&s)).unwrap_or(0) } else { 0 };
                Item { existe, aberta: self.aberta(&c), atividade_ms: atividade(&c), a_trazer, pendentes, copia: c }
            })
            .collect();
        copias.sort_by_key(|c| std::cmp::Reverse(c.atividade_ms));
        Info { git: git_ok, ramo: alvo, ajustes: self.ajustes(project), copias }
    }

    /// Por que a pasta desta cópia não pode ser recolhida agora (Cezar `worktreeRemovalVerdict`).
    fn impede(&self, c: &Copia) -> Option<String> {
        if self.aberta(c) {
            return Some("A conversa desta cópia está aberta.".into());
        }
        let w = Path::new(&c.pasta);
        match git(w, &["status", "--porcelain"]) {
            Ok(s) if s.ok && contar(&s) > 0 => return Some(format!("Há {} arquivos não commitados na cópia.", contar(&s))),
            Ok(s) if s.ok => {}
            _ => return Some("Não consegui ler o estado da cópia.".into()),
        }
        if env_diferente(Path::new(&c.projeto), w) {
            return Some("A cópia tem um .env diferente do projeto.".into());
        }
        None
    }

    fn marcar(&self, c: &Copia, problema: Option<String>) {
        let id = c.id.clone();
        let _ = self.mudar(|d| {
            if let Some(x) = d.copias.iter_mut().find(|x| x.id == id) {
                x.problema = problema;
            }
        });
    }

    fn tirar_pasta(&self, c: &Copia, forcar: bool) -> Result<(), String> {
        let project = Path::new(&c.projeto);
        if Path::new(&c.raiz).is_dir() {
            if let Err(out) = rodar_script(&self.ajustes(&c.projeto).antes_de_remover, c) {
                if !forcar {
                    let msg = format!("O script antes de remover falhou: {out}");
                    self.marcar(c, Some(msg.clone()));
                    return Err(msg);
                }
            }
            let s = git_em(project, &["worktree", "remove", "--force", &c.raiz], ADD_TIMEOUT)?;
            if !s.ok && Path::new(&c.raiz).is_dir() {
                let _ = std::fs::remove_dir_all(&c.raiz);
            }
            if Path::new(&c.raiz).is_dir() {
                let msg = "Um arquivo da cópia está em uso por outro programa. Feche-o e tente de novo.".to_string();
                self.marcar(c, Some(msg.clone()));
                return Err(msg);
            }
        }
        let _ = git(project, &["worktree", "prune"]);
        self.marcar(c, None);
        Ok(())
    }

    /// Recolher: só a pasta sai; o ramo fica e a pasta volta ao retomar a conversa.
    pub fn recolher(&self, pasta: &str, forcar: bool) -> Result<(), String> {
        let c = self.da_pasta(pasta).ok_or("Esta cópia não está mais registrada.")?;
        if self.aberta(&c) {
            return Err("Feche a conversa desta cópia antes.".into());
        }
        if !forcar {
            if let Some(m) = self.impede(&c) {
                return Err(m);
            }
        }
        self.tirar_pasta(&c, forcar)
    }

    /// Apagar: pasta e ramo. A conversa sai da lista do projeto.
    pub fn apagar(&self, pasta: &str, forcar: bool) -> Result<(), String> {
        let c = self.da_pasta(pasta).ok_or("Esta cópia não está mais registrada.")?;
        if self.aberta(&c) {
            return Err("Feche a conversa desta cópia antes.".into());
        }
        self.tirar_pasta(&c, forcar)?;
        let _ = git(Path::new(&c.projeto), &["branch", "-D", &c.ramo]);
        let id = c.id.clone();
        self.mudar(|d| d.copias.retain(|x| x.id != id))
    }

    /// Cópia que nunca foi usada: sem conversa gravada, sem commit próprio, sem nada solto na pasta e
    /// fechada há mais de 1 h (o script "depois de criar" roda por até 30 min).
    fn sem_uso(&self, c: &Copia, now: u64) -> bool {
        if now.saturating_sub(c.usada_ms) < HOUR_MS || self.aberta(c) || !crate::recentes::sem_conversa(&c.pasta) {
            return false;
        }
        let proprios = git(Path::new(&c.projeto), &["rev-list", "--count", &format!("{}..{}", c.base_sha, c.ramo)]);
        proprios.is_ok_and(|s| s.ok && linha(&s) == "0") && (!Path::new(&c.raiz).is_dir() || self.impede(c).is_none())
    }

    /// Varredura (ao abrir e a cada 15 min): apaga as cópias que nunca foram usadas e recolhe as pastas
    /// paradas das outras, nunca o ramo.
    pub fn varrer(&self) {
        let now = now_ms();
        for c in self.ler().copias {
            if self.sem_uso(&c, now) {
                let _ = self.apagar(&c.pasta, false);
            }
        }
        let mut por_projeto: BTreeMap<String, Vec<(u64, Copia)>> = BTreeMap::new();
        for c in self.ler().copias {
            if Path::new(&c.raiz).is_dir() {
                por_projeto.entry(key(&c.projeto)).or_default().push((atividade(&c), c));
            }
        }
        for (_, mut list) in por_projeto {
            list.sort_by_key(|x| std::cmp::Reverse(x.0));
            for (i, (act, c)) in list.iter().enumerate() {
                let parada = now.saturating_sub(*act);
                if parada < GRACE_MS || (parada < IDLE_MS && i < RETENTION) || self.impede(c).is_some() {
                    continue;
                }
                let _ = self.tirar_pasta(c, false);
            }
        }
    }
}

/// "Iniciar Git aqui" (Cezar `server/init-git.ts`): commit inicial com tudo, sem remoto nem push.
pub fn iniciar_git(project: &str) -> Result<(), String> {
    let p = Path::new(project);
    if !p.is_dir() {
        return Err("A pasta do projeto não está disponível.".into());
    }
    let canon = key(&std::fs::canonicalize(p).map(|c| c.to_string_lossy().trim_start_matches(r"\\?\").to_string()).unwrap_or_else(|_| project.to_string()));
    if p.parent().is_none() || canon.len() <= 3 {
        return Err("O Estúdio não transforma um disco inteiro num repositório. Escolha a pasta de um projeto.".into());
    }
    if let Some(home) = std::env::var_os("USERPROFILE") {
        let h = key(&home.to_string_lossy());
        if canon == h || h.starts_with(&format!("{canon}\\")) {
            return Err("O Estúdio não transforma a sua pasta pessoal num repositório. Escolha a pasta de um projeto.".into());
        }
    }
    if p.join(".git").exists() || repo(p).is_some() {
        return Err("Este projeto já tem Git.".into());
    }
    let init = git(p, &["init", "-b", "main"])?;
    if !init.ok {
        return Err(format!("O git init falhou: {}", erro(&init)));
    }
    let undo = |m: String| -> Result<(), String> {
        let _ = std::fs::remove_dir_all(p.join(".git"));
        Err(m)
    };
    let exclude = p.join(".git").join("info").join("exclude");
    let _ = std::fs::create_dir_all(exclude.parent().unwrap());
    let old = std::fs::read_to_string(&exclude).unwrap_or_default();
    if std::fs::write(&exclude, format!("{old}{LOCAL_EXCLUDES}")).is_err() {
        return undo("Não consegui gravar o .git/info/exclude.".into());
    }
    let gi = p.join(".gitignore");
    let wrote = !gi.exists() && std::fs::write(&gi, DEFAULT_GITIGNORE).is_ok();
    let add = git_em(p, &["add", "-A"], ADD_TIMEOUT)?;
    if !add.ok {
        if wrote {
            let _ = std::fs::remove_file(&gi);
        }
        return undo(format!("O git add falhou: {}", erro(&add)));
    }
    let commit = git_em(p, &["commit", "--allow-empty", "--no-verify", "-m", "Initial commit"], ADD_TIMEOUT)?;
    if !commit.ok {
        if wrote {
            let _ = std::fs::remove_file(&gi);
        }
        let e = format!("{}{}", commit.err, commit.out);
        if e.contains("Please tell me who you are") || e.contains("Author identity unknown") || e.contains("empty ident name") {
            return undo("O Git precisa do seu nome e e-mail antes do primeiro commit. Rode no terminal: git config --global user.name \"Seu Nome\" e git config --global user.email voce@exemplo.com, e tente de novo.".into());
        }
        return undo(format!("O commit inicial falhou: {}", erro(&commit)));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Tudo numa pasta só do %TEMP%; as rodadas anteriores (mais de 1 h) saem na próxima.
    fn tmp(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join("estudio-copias-testes");
        static LIMPA: std::sync::Once = std::sync::Once::new();
        LIMPA.call_once(|| {
            for e in std::fs::read_dir(&root).into_iter().flatten().flatten() {
                let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d > Duration::from_secs(3600));
                if old {
                    let _ = std::fs::remove_dir_all(e.path());
                }
            }
        });
        let d = root.join(format!("{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn sh(dir: &Path, args: &[&str]) {
        let s = git(dir, args).unwrap();
        assert!(s.ok, "git {args:?}: {}", s.err);
    }

    fn projeto(name: &str) -> PathBuf {
        let d = tmp(name);
        std::fs::write(d.join("a.txt"), "um\n").unwrap();
        std::fs::write(d.join(".env"), "SEGREDO=1\n").unwrap();
        iniciar_git(&d.to_string_lossy()).unwrap();
        sh(&d, &["config", "user.name", "Teste"]);
        sh(&d, &["config", "user.email", "t@t"]);
        d
    }

    #[test]
    fn iniciar_git_ignora_env_e_faz_commit() {
        let d = projeto("init");
        let tracked = linha(&git(&d, &["ls-files"]).unwrap());
        assert!(tracked.contains("a.txt") && tracked.contains(".gitignore") && !tracked.contains(".env"), "{tracked}");
        assert!(iniciar_git(&d.to_string_lossy()).is_err());
    }

    #[test]
    fn cria_do_ultimo_commit_copia_env_e_recolhe_sem_perder_o_ramo() {
        let d = projeto("ciclo");
        std::fs::write(d.join("a.txt"), "alterado sem commit\n").unwrap();
        let store = Copias::new(Some(tmp("ciclo-store")));
        store
            .salvar_ajustes(&d.to_string_lossy(), Ajustes { depois_de_criar: "echo ok > criado.txt".into(), ..Default::default() })
            .unwrap();
        let pronta = store.criar(&d.to_string_lossy()).unwrap();
        let c = pronta.copia.clone();
        assert_eq!(pronta.de_fora, 1);
        assert!(pronta.script_falhou.is_none(), "{:?}", pronta.script_falhou);
        let w = Path::new(&c.pasta);
        assert_eq!(std::fs::read_to_string(w.join("a.txt")).unwrap().replace("\r\n", "\n"), "um\n");
        assert_eq!(std::fs::read_to_string(w.join(".env")).unwrap(), "SEGREDO=1\n");
        assert!(w.join("criado.txt").is_file());
        // A pasta do projeto não vê a cópia.
        std::fs::create_dir_all(w.join(".codegraph")).unwrap();
        std::fs::write(w.join(".codegraph").join("i.db"), "x").unwrap();
        assert_eq!(linha(&git(w, &["status", "--porcelain"]).unwrap()), "?? criado.txt", "o índice do CodeGraph fica fora do Git");
        let st = linha(&git(&d, &["status", "--porcelain"]).unwrap());
        assert_eq!(st, "M a.txt");
        // Trabalho commitado no ramo da cópia, e a pasta recolhida volta igual.
        std::fs::remove_file(w.join("criado.txt")).unwrap();
        std::fs::write(w.join("b.txt"), "novo\n").unwrap();
        sh(w, &["add", "-A"]);
        sh(w, &["commit", "-m", "trabalho"]);
        let e = store.estado(&c.pasta).unwrap();
        assert_eq!((e.a_trazer, e.atras, e.pendentes, e.alvo.as_str()), (1, 0, 0, "main"));
        store.abrir("t1", &c.pasta);
        assert!(store.recolher(&c.pasta, false).is_err(), "aberta não recolhe");
        store.fechar("t1");
        store.recolher(&c.pasta, false).unwrap();
        assert!(!w.exists());
        store.preparar(&c.pasta).unwrap();
        assert!(w.join("b.txt").is_file());
        store.apagar(&c.pasta, false).unwrap();
        assert!(!ramo_existe(&d, &c.ramo));
        assert!(store.do_projeto(&d.to_string_lossy()).is_empty());
    }

    #[test]
    fn nao_recolhe_com_trabalho_nao_commitado_nem_env_diferente() {
        let d = projeto("veredito");
        let store = Copias::new(Some(tmp("veredito-store")));
        let c = store.criar(&d.to_string_lossy()).unwrap().copia;
        let w = Path::new(&c.pasta);
        std::fs::write(w.join(".env"), "SEGREDO=2\n").unwrap();
        assert!(store.recolher(&c.pasta, false).unwrap_err().contains(".env"));
        std::fs::write(w.join(".env"), "SEGREDO=1\n").unwrap();
        std::fs::write(w.join("solto.txt"), "x").unwrap();
        assert!(store.recolher(&c.pasta, false).unwrap_err().contains("não commitados"));
        store.apagar(&c.pasta, true).unwrap();
    }

    #[test]
    fn subpasta_do_repositorio_trabalha_na_subpasta_da_copia() {
        let d = tmp("sub");
        std::fs::create_dir_all(d.join("lab")).unwrap();
        std::fs::write(d.join("lab").join("x.txt"), "x").unwrap();
        iniciar_git(&d.to_string_lossy()).unwrap();
        let lab = d.join("lab");
        let store = Copias::new(Some(tmp("sub-store")));
        let c = store.criar(&lab.to_string_lossy()).unwrap().copia;
        assert!(Path::new(&c.pasta).join("x.txt").is_file());
        assert!(c.pasta.to_lowercase().starts_with(&lab.to_string_lossy().to_lowercase()));
        store.apagar(&c.pasta, true).unwrap();
    }

    #[test]
    fn script_que_falha_devolve_a_saida() {
        let d = projeto("falha");
        let store = Copias::new(Some(tmp("falha-store")));
        store.salvar_ajustes(&d.to_string_lossy(), Ajustes { depois_de_criar: "echo quebrou >&2; exit 3".into(), ..Default::default() }).unwrap();
        let p = store.criar(&d.to_string_lossy()).unwrap();
        assert!(p.script_falhou.as_deref().unwrap_or("").contains("quebrou"));
        store.apagar(&p.copia.pasta, true).unwrap();
    }

    #[test]
    fn varredura_apaga_so_a_copia_que_nunca_foi_usada() {
        let d = projeto("semuso");
        let store = Copias::new(Some(tmp("semuso-store")));
        let p = d.to_string_lossy().into_owned();
        let nova = |antiga: bool| {
            let c = store.criar(&p).unwrap().copia;
            if antiga {
                store.mudar(|d| d.copias.iter_mut().filter(|x| x.id == c.id).for_each(|x| x.usada_ms -= 2 * HOUR_MS)).unwrap();
            }
            c
        };
        let (vazia, recente, aberta, commit, solto) = (nova(true), nova(false), nova(true), nova(true), nova(true));
        store.abrir("t1", &aberta.pasta);
        std::fs::write(Path::new(&commit.pasta).join("b.txt"), "x").unwrap();
        sh(Path::new(&commit.pasta), &["add", "-A"]);
        sh(Path::new(&commit.pasta), &["commit", "-m", "trabalho"]);
        std::fs::write(Path::new(&solto.pasta).join("c.txt"), "x").unwrap();
        store.varrer();
        let ficaram: Vec<String> = store.do_projeto(&p).into_iter().map(|c| c.id).collect();
        assert!(!ficaram.contains(&vazia.id) && !ramo_existe(&d, &vazia.ramo) && !Path::new(&vazia.pasta).exists());
        for c in [&recente, &aberta, &commit, &solto] {
            assert!(ficaram.contains(&c.id) && Path::new(&c.pasta).is_dir());
        }
    }

    #[test]
    fn sem_git_nao_precisa_de_copia() {
        let d = tmp("semgit");
        let store = Copias::new(Some(tmp("semgit-store")));
        assert!(!store.precisa(&d.to_string_lossy(), true, &[]));
        assert!(store.criar(&d.to_string_lossy()).is_err());
    }

    #[test]
    fn piso_de_disco_do_cezar() {
        assert_eq!(piso(10 << 30), (10u64 << 30) / 50);
        assert_eq!(piso(500 << 30), 1 << 30);
    }
}
