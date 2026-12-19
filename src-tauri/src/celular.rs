//! Hub do celular (docs/CELULAR.md): HTTP e WebSocket só em 127.0.0.1. O Tailscale Serve é a única porta
//! de fora. Serve o app (PWA) e liga os celulares pareados às conversas abertas: cada pi conecta pela
//! extensão `celular.ts` com o token da aba, e cada celular com o token do aparelho.

use std::collections::HashMap;
use std::io::{Cursor, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tungstenite::{Message, WebSocket};

use crate::config::{same_folder, Aparelho};
use crate::{AppState, UI};

pub const PORTA_PREFERIDA: u16 = 47650;
const VALIDADE_PAREAMENTO: Duration = Duration::from_secs(10 * 60);
const MAX_MENSAGEM: usize = 256 * 1024;
/// Na fila de um celular: manda esta última mensagem e fecha a conexão.
const FECHAR: &str = "\u{0}fechar";

struct Agente {
    geracao: u64,
    saida: mpsc::Sender<String>,
}

struct Celular {
    aparelho: String,
    saida: mpsc::Sender<String>,
    conversa: Option<String>,
}

#[derive(Default)]
struct Estado {
    /// token do pi → (aba, geração). Um token só vale para a aba e a geração dele.
    tokens: HashMap<String, (String, u64)>,
    agentes: HashMap<String, Agente>,
    /// Último `estado` de cada conversa (trabalhando, pergunta aberta...).
    estados: HashMap<String, Value>,
    celulares: HashMap<u64, Celular>,
    proximo: u64,
    /// Retrato dos projetos e conversas, enviado pela interface.
    abas: Value,
    pareamento: Option<(String, Instant)>,
    pedidos: HashMap<String, u64>,
}

pub struct Hub {
    pub porta: u16,
    estado: Mutex<Estado>,
}

pub fn agora_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn aleatorio(bytes: usize) -> String {
    let mut b = vec![0u8; bytes];
    if getrandom::fill(&mut b).is_err() {
        return String::new();
    }
    crate::pty::hex(&b)
}

pub fn resumo(token: &str) -> String {
    crate::pty::hex(&Sha256::digest(token.as_bytes()))
}

/// Comparação sem atalho: o tempo não revela quantos caracteres batem.
fn iguais(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Só o próprio PC (127.0.0.1/localhost na porta do hub) e o nome do Tailscale (*.ts.net) chegam aqui:
/// um site aberto no navegador do PC não consegue usar o hub por DNS rebinding.
pub fn host_permitido(host: &str, porta: u16) -> bool {
    let host = host.trim().to_ascii_lowercase();
    let (nome, p) = match host.rsplit_once(':') {
        Some((n, p)) if !n.ends_with(']') || n.starts_with('[') => (n.to_string(), Some(p.to_string())),
        _ => (host.clone(), None),
    };
    if nome == "127.0.0.1" || nome == "localhost" {
        return p.as_deref() == Some(&porta.to_string());
    }
    nome.ends_with(".ts.net") && nome.len() > 7 && nome.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

impl Hub {
    pub fn iniciar<R: Runtime>(app: AppHandle<R>) -> Option<Arc<Hub>> {
        let escuta = (0..10)
            .map(|i| PORTA_PREFERIDA + i)
            .chain(std::iter::once(0))
            .find_map(|p| TcpListener::bind(("127.0.0.1", p)).ok())?;
        let porta = escuta.local_addr().ok()?.port();
        let hub = Arc::new(Hub { porta, estado: Mutex::new(Estado { abas: json!([]), ..Default::default() }) });
        let h = hub.clone();
        std::thread::spawn(move || {
            for conexao in escuta.incoming().flatten() {
                let (h, app) = (h.clone(), app.clone());
                std::thread::spawn(move || {
                    let _ = h.atender(&app, conexao);
                });
            }
        });
        Some(hub)
    }

    pub fn url_agente(&self) -> String {
        format!("ws://127.0.0.1:{}/agente", self.porta)
    }

    /// Token novo para a geração `geracao` da aba; o da geração anterior deixa de valer.
    pub fn registrar_aba(&self, aba: &str, geracao: u64) -> String {
        let token = aleatorio(24);
        let mut e = self.estado.lock().unwrap();
        e.tokens.retain(|_, (t, _)| t != aba);
        e.tokens.insert(token.clone(), (aba.to_string(), geracao));
        token
    }

    pub fn fechar_aba(&self, aba: &str) {
        let mut e = self.estado.lock().unwrap();
        e.tokens.retain(|_, (t, _)| t != aba);
        e.agentes.remove(aba);
        e.estados.remove(aba);
    }

    pub fn atualizar_abas(&self, abas: Value) {
        let mut e = self.estado.lock().unwrap();
        e.abas = abas;
        let msg = json!({ "t": "abas", "projetos": e.abas }).to_string();
        for c in e.celulares.values() {
            let _ = c.saida.send(msg.clone());
        }
    }

    pub fn conversa_aberta(&self, pedido: &str, aba: Option<&str>, erro: Option<&str>) {
        let mut e = self.estado.lock().unwrap();
        if let Some(id) = e.pedidos.remove(pedido) {
            if let Some(c) = e.celulares.get(&id) {
                let _ = c.saida.send(json!({ "t": "aberta", "pedido": pedido, "tab": aba, "erro": erro }).to_string());
            }
        }
    }

    /// Código de uso único para o QR. Vale 10 minutos; gerar outro invalida o anterior.
    pub fn novo_pareamento(&self) -> String {
        let codigo = aleatorio(16);
        self.estado.lock().unwrap().pareamento = Some((codigo.clone(), Instant::now() + VALIDADE_PAREAMENTO));
        codigo
    }

    pub fn cancelar_pareamento(&self) {
        self.estado.lock().unwrap().pareamento = None;
    }

    fn consumir_pareamento(&self, codigo: &str) -> bool {
        let mut e = self.estado.lock().unwrap();
        match &e.pareamento {
            Some((c, ate)) if Instant::now() < *ate && iguais(c, codigo) => {
                e.pareamento = None;
                true
            }
            _ => false,
        }
    }

    /// Desconecta os celulares de um aparelho revogado ou de todos, quando o acesso é desligado.
    pub fn desconectar(&self, aparelho: Option<&str>, motivo: &str) {
        let mut e = self.estado.lock().unwrap();
        let msg = format!("{FECHAR}{}", json!({ "t": "negado", "motivo": motivo }));
        e.celulares.retain(|_, c| {
            if aparelho.is_none_or(|a| a == c.aparelho) {
                let _ = c.saida.send(msg.clone());
                false
            } else {
                true
            }
        });
    }

    // ---- conexões

    fn atender<R: Runtime>(&self, app: &AppHandle<R>, mut s: TcpStream) -> std::io::Result<()> {
        s.set_read_timeout(Some(Duration::from_secs(10)))?;
        let mut cabeca = Vec::with_capacity(1024);
        let mut buf = [0u8; 2048];
        let fim = loop {
            let n = s.read(&mut buf)?;
            if n == 0 {
                return Ok(());
            }
            cabeca.extend_from_slice(&buf[..n]);
            if let Some(i) = cabeca.windows(4).position(|w| w == b"\r\n\r\n") {
                break i + 4;
            }
            if cabeca.len() > 16 * 1024 {
                return responder(&mut s, 431, "text/plain", b"");
            }
        };
        let texto = String::from_utf8_lossy(&cabeca[..fim]).to_string();
        let mut linhas = texto.split("\r\n");
        let primeira: Vec<&str> = linhas.next().unwrap_or("").split(' ').collect();
        let (metodo, alvo) = (primeira.first().copied().unwrap_or(""), primeira.get(1).copied().unwrap_or("/"));
        let cab: HashMap<String, String> = linhas
            .filter_map(|l| l.split_once(':'))
            .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string()))
            .collect();
        if !cab.get("host").is_some_and(|h| host_permitido(h, self.porta)) {
            return responder(&mut s, 421, "text/plain", b"Host recusado");
        }
        let (caminho, consulta) = alvo.split_once('?').unwrap_or((alvo, ""));
        let upgrade = cab.get("upgrade").is_some_and(|u| u.eq_ignore_ascii_case("websocket"));
        let resto = cabeca[fim..].to_vec();

        match (metodo, caminho, upgrade) {
            ("GET", "/agente", true) => {
                let token = consulta.split('&').find_map(|p| p.strip_prefix("token=")).unwrap_or("");
                let aba = self.estado.lock().unwrap().tokens.get(token).cloned();
                match aba {
                    Some((aba, geracao)) => self.agente(aceitar(s, cabeca)?, aba, geracao),
                    None => responder(&mut s, 403, "text/plain", b""),
                }
            }
            ("GET", "/ws", true) => {
                // Mesma origem: outro site não abre o socket com o token guardado no navegador.
                let host = cab.get("host").cloned().unwrap_or_default();
                if cab.get("origin").is_some_and(|o| !o.ends_with(&format!("://{host}"))) {
                    return responder(&mut s, 403, "text/plain", b"");
                }
                self.celular(app, aceitar(s, cabeca)?)
            }
            ("POST", "/api/parear", false) => {
                let tamanho: usize = cab.get("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
                if tamanho > 4096 {
                    return responder(&mut s, 413, "text/plain", b"");
                }
                let mut corpo = resto;
                while corpo.len() < tamanho {
                    let n = s.read(&mut buf)?;
                    if n == 0 {
                        break;
                    }
                    corpo.extend_from_slice(&buf[..n]);
                }
                let (status, r) = self.parear(app, &corpo);
                responder(&mut s, status, "application/json", r.to_string().as_bytes())
            }
            ("GET", _, false) => estatico(app, &mut s, caminho),
            _ => responder(&mut s, 405, "text/plain", b""),
        }
    }

    fn parear<R: Runtime>(&self, app: &AppHandle<R>, corpo: &[u8]) -> (u16, Value) {
        let pedido: Value = serde_json::from_slice(corpo).unwrap_or(Value::Null);
        let codigo = pedido["codigo"].as_str().unwrap_or("");
        let state = app.state::<AppState>();
        if !state.config.lock().unwrap().data.celular.ligado {
            return (403, json!({ "erro": "O acesso pelo celular está desligado no Estúdio do PC." }));
        }
        if codigo.is_empty() || !self.consumir_pareamento(codigo) {
            return (403, json!({ "erro": "Este código já foi usado ou expirou. Gere um QR novo no Estúdio do PC." }));
        }
        let nome: String = pedido["nome"].as_str().unwrap_or("Celular").chars().filter(|c| !c.is_control()).take(60).collect();
        let token = aleatorio(32);
        let id = aleatorio(6);
        {
            let mut cfg = state.config.lock().unwrap();
            cfg.data.celular.aparelhos.push(Aparelho { id: id.clone(), nome, resumo: resumo(&token), criado_ms: agora_ms(), visto_ms: agora_ms() });
            cfg.save();
        }
        let _ = app.emit_to(tauri::EventTarget::webview(UI), "celular-mudou", ());
        (200, json!({ "token": token, "aparelho": id }))
    }

    fn agente(&self, mut ws: WebSocket<Repete>, aba: String, geracao: u64) -> std::io::Result<()> {
        let (tx, rx) = mpsc::channel();
        self.estado.lock().unwrap().agentes.insert(aba.clone(), Agente { geracao, saida: tx });
        laco(&mut ws, &rx, |texto| {
            let msg: Value = match serde_json::from_str(texto) {
                Ok(v) => v,
                Err(_) => return true,
            };
            let mut e = self.estado.lock().unwrap();
            // Uma geração nova da aba substituiu esta conexão.
            if e.agentes.get(&aba).is_none_or(|a| a.geracao != geracao) {
                return false;
            }
            if msg["t"] == "estado" {
                e.estados.insert(aba.clone(), msg.clone());
            }
            let fora = json!({ "t": "conversa", "tab": aba, "msg": msg }).to_string();
            for c in e.celulares.values() {
                // O estado vai a todos (a lista mostra "espera você"); o resto só a quem está na conversa.
                if msg["t"] == "estado" || c.conversa.as_deref() == Some(aba.as_str()) {
                    let _ = c.saida.send(fora.clone());
                }
            }
            true
        });
        let mut e = self.estado.lock().unwrap();
        if e.agentes.get(&aba).is_some_and(|a| a.geracao == geracao) {
            e.agentes.remove(&aba);
            e.estados.remove(&aba);
            // O pi saiu (/quit, queda ou aba solta): quem está na conversa vê na hora e pode retomá-la.
            let fora = json!({ "t": "conversa", "tab": aba, "msg": { "t": "desligada" } }).to_string();
            for c in e.celulares.values() {
                let _ = c.saida.send(fora.clone());
            }
        }
        Ok(())
    }

    fn celular<R: Runtime>(&self, app: &AppHandle<R>, mut ws: WebSocket<Repete>) -> std::io::Result<()> {
        // A primeira mensagem traz o token do aparelho (fora da URL, que pode ir para logs).
        let inicio = Instant::now();
        let aparelho = loop {
            if inicio.elapsed() > Duration::from_secs(10) {
                return Ok(());
            }
            match ws.read() {
                Ok(Message::Text(t)) => {
                    let v: Value = serde_json::from_str(t.as_str()).unwrap_or(Value::Null);
                    let token = v["token"].as_str().unwrap_or("");
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap();
                    if !cfg.data.celular.ligado {
                        let _ = ws.send(Message::text(json!({ "t": "negado", "motivo": "desligado" }).to_string()));
                        return Ok(());
                    }
                    let r = resumo(token);
                    let Some(a) = cfg.data.celular.aparelhos.iter_mut().find(|a| !token.is_empty() && iguais(&a.resumo, &r)) else {
                        let _ = ws.send(Message::text(json!({ "t": "negado", "motivo": "revogado" }).to_string()));
                        return Ok(());
                    };
                    a.visto_ms = agora_ms();
                    let id = a.id.clone();
                    cfg.save();
                    break id;
                }
                Ok(Message::Close(_)) => return Ok(()),
                Ok(_) => {}
                Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
                Err(_) => return Ok(()),
            }
        };
        let (tx, rx) = mpsc::channel();
        let id = {
            let mut e = self.estado.lock().unwrap();
            e.proximo += 1;
            let id = e.proximo;
            let _ = tx.send(json!({ "t": "pronto", "projetos": e.abas, "estados": e.estados, "recentes": recentes(app) }).to_string());
            e.celulares.insert(id, Celular { aparelho, saida: tx.clone(), conversa: None });
            id
        };
        laco(&mut ws, &rx, |texto| {
            let v: Value = serde_json::from_str(texto).unwrap_or(Value::Null);
            self.do_celular(app, id, &tx, v);
            true
        });
        {
            let mut e = self.estado.lock().unwrap();
            e.celulares.remove(&id);
            e.pedidos.retain(|_, c| *c != id);
        }
        self.avisar_olhando(app);
        Ok(())
    }

    /// As conversas abertas em algum celular: a interface não as solta para liberar memória.
    fn avisar_olhando<R: Runtime>(&self, app: &AppHandle<R>) {
        let mut abas: Vec<String> = self.estado.lock().unwrap().celulares.values().filter_map(|c| c.conversa.clone()).collect();
        abas.sort();
        abas.dedup();
        let _ = app.emit_to(tauri::EventTarget::webview(UI), "celular-olhando", abas);
    }

    fn do_celular<R: Runtime>(&self, app: &AppHandle<R>, id: u64, tx: &mpsc::Sender<String>, v: Value) {
        let responde = |m: Value| {
            let _ = tx.send(m.to_string());
        };
        let aba = v["tab"].as_str().unwrap_or("").to_string();
        match v["t"].as_str().unwrap_or("") {
            "entrar" => {
                let mut e = self.estado.lock().unwrap();
                if let Some(c) = e.celulares.get_mut(&id) {
                    c.conversa = Some(aba.clone()).filter(|a| !a.is_empty());
                }
                match e.agentes.get(&aba) {
                    Some(a) => {
                        let _ = a.saida.send(json!({ "t": "retrato" }).to_string());
                    }
                    None => responde(json!({ "t": "conversa", "tab": aba, "msg": { "t": "desligada" } })),
                }
                drop(e);
                self.avisar_olhando(app);
            }
            "sair" => {
                if let Some(c) = self.estado.lock().unwrap().celulares.get_mut(&id) {
                    c.conversa = None;
                }
                self.avisar_olhando(app);
            }
            "enviar" | "parar" | "responder" => {
                let e = self.estado.lock().unwrap();
                let mut para = v.clone();
                if let Some(o) = para.as_object_mut() {
                    o.remove("tab");
                }
                match e.agentes.get(&aba) {
                    Some(a) => {
                        let _ = a.saida.send(para.to_string());
                    }
                    None => responde(json!({ "t": "erro", "texto": "Esta conversa não está aberta no PC agora. Toque em Retomar." })),
                }
            }
            "recentes" => responde(json!({ "t": "recentes", "recentes": recentes(app) })),
            "conversas" => {
                let pasta = v["pasta"].as_str().unwrap_or("");
                if !pasta_conhecida(app, &self.estado.lock().unwrap().abas, pasta) {
                    return responde(json!({ "t": "erro", "texto": "Projeto desconhecido." }));
                }
                responde(json!({ "t": "conversas", "pasta": pasta, "lista": crate::recentes::chats(pasta, 40) }));
            }
            "abrir" => {
                let pedido = v["pedido"].as_str().unwrap_or("").chars().take(64).collect::<String>();
                let pasta = v["pasta"].as_str().unwrap_or("");
                let tipo = v["tipo"].as_str().unwrap_or("");
                let sessao = v["sessionId"].as_str().filter(|s| crate::pty::valid_session_id(s));
                let mut e = self.estado.lock().unwrap();
                if pedido.is_empty() || !["projeto", "nova", "conversa", "retomar"].contains(&tipo) || !pasta_conhecida(app, &e.abas, pasta) {
                    return responde(json!({ "t": "aberta", "pedido": pedido, "erro": "Não deu para abrir esse projeto." }));
                }
                e.pedidos.insert(pedido.clone(), id);
                let _ = app.emit_to(
                    tauri::EventTarget::webview(UI),
                    "celular-acao",
                    json!({ "pedido": pedido, "tipo": tipo, "pasta": pasta, "sessionId": sessao, "tab": aba }),
                );
            }
            _ => {}
        }
    }
}

/// Uma pasta que o celular pode abrir: um projeto aberto ou um recente. Nunca uma pasta qualquer.
fn pasta_conhecida<R: Runtime>(app: &AppHandle<R>, abas: &Value, pasta: &str) -> bool {
    if pasta.is_empty() {
        return false;
    }
    let aberta = abas.as_array().is_some_and(|l| l.iter().any(|p| p["pasta"].as_str().is_some_and(|f| same_folder(f, pasta))));
    aberta || app.state::<AppState>().config.lock().unwrap().data.recent.iter().any(|r| same_folder(&r.folder, pasta))
}

fn recentes<R: Runtime>(app: &AppHandle<R>) -> Vec<crate::recentes::RecentInfo> {
    let pastas: Vec<String> = app.state::<AppState>().config.lock().unwrap().data.recent.iter().map(|r| r.folder.clone()).collect();
    pastas.iter().map(|f| crate::recentes::info(f)).collect()
}

/// Envia as mensagens da fila e lê as do outro lado. O read com prazo curto deixa as duas coisas
/// numa thread só; um ping a cada 20 s mantém o caminho do Tailscale e do celular aberto.
fn laco(ws: &mut WebSocket<Repete>, rx: &mpsc::Receiver<String>, mut ao_receber: impl FnMut(&str) -> bool) {
    let _ = ws.get_ref().tcp.set_read_timeout(Some(Duration::from_millis(40)));
    let mut ping = Instant::now();
    loop {
        loop {
            match rx.try_recv() {
                Ok(s) => {
                    let (fechar, s) = match s.strip_prefix(FECHAR) {
                        Some(resto) => (true, resto.to_string()),
                        None => (false, s),
                    };
                    if ws.send(Message::text(s)).is_err() || fechar {
                        let _ = ws.close(None);
                        let _ = ws.flush();
                        return;
                    }
                }
                Err(mpsc::TryRecvError::Empty) => break,
                Err(mpsc::TryRecvError::Disconnected) => return,
            }
        }
        if ping.elapsed() > Duration::from_secs(20) {
            ping = Instant::now();
            if ws.send(Message::Ping(Default::default())).is_err() {
                return;
            }
        }
        match ws.read() {
            Ok(Message::Text(t)) => {
                if t.len() <= MAX_MENSAGEM && !ao_receber(t.as_str()) {
                    return;
                }
            }
            Ok(Message::Close(_)) => return,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(_) => return,
        }
    }
}

/// O cabeçalho já lido volta para o tungstenite antes do resto da conexão.
pub struct Repete {
    antes: Cursor<Vec<u8>>,
    tcp: TcpStream,
}

impl Read for Repete {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = self.antes.read(buf)?;
        if n > 0 {
            return Ok(n);
        }
        self.tcp.read(buf)
    }
}

impl Write for Repete {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.tcp.write(buf)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.tcp.flush()
    }
}

fn aceitar(tcp: TcpStream, cabeca: Vec<u8>) -> std::io::Result<WebSocket<Repete>> {
    let config = tungstenite::protocol::WebSocketConfig::default().max_message_size(Some(MAX_MENSAGEM)).max_frame_size(Some(MAX_MENSAGEM));
    tungstenite::accept_with_config(Repete { antes: Cursor::new(cabeca), tcp }, Some(config))
        .map_err(|e| std::io::Error::other(e.to_string()))
}

fn responder(s: &mut TcpStream, status: u16, tipo: &str, corpo: &[u8]) -> std::io::Result<()> {
    let texto = match status {
        200 => "OK",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        413 => "Payload Too Large",
        421 => "Misdirected Request",
        _ => "Error",
    };
    let cache = if tipo.contains("html") || tipo.contains("json") { "no-store" } else { "no-cache" };
    write!(
        s,
        "HTTP/1.1 {status} {texto}\r\nContent-Type: {tipo}\r\nContent-Length: {}\r\nCache-Control: {cache}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n",
        corpo.len()
    )?;
    s.write_all(corpo)?;
    s.flush()
}

/// O app do celular: `celular/` do build do Vite e os arquivos dele em `assets/`. Nada da interface do PC.
fn estatico<R: Runtime>(app: &AppHandle<R>, s: &mut TcpStream, caminho: &str) -> std::io::Result<()> {
    if caminho.contains("..") || caminho.contains('\\') {
        return responder(s, 404, "text/plain", b"");
    }
    let arquivo = match caminho {
        "/" | "/index.html" => "celular/index.html".to_string(),
        c if c.starts_with("/assets/") => c[1..].to_string(),
        c => format!("celular{c}"),
    };
    let tipo = match arquivo.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "webmanifest" => "application/manifest+json",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    };
    match ler_estatico(app, &arquivo) {
        Some(bytes) => responder(s, 200, tipo, &bytes),
        None => responder(s, 404, "text/plain", b""),
    }
}

fn ler_estatico<R: Runtime>(app: &AppHandle<R>, arquivo: &str) -> Option<Vec<u8>> {
    // Em depuração, o build do Vite no disco (npm run web:build) vale primeiro: o app muda sem recompilar.
    if cfg!(debug_assertions) {
        let p = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("dist").join(arquivo);
        if let Ok(b) = std::fs::read(p) {
            return Some(b);
        }
    }
    app.asset_resolver().get(arquivo.to_string()).map(|a| a.bytes)
}

// ---- Tailscale

pub struct Tailscale {
    pub instalado: bool,
    pub conectado: bool,
    pub nome: Option<String>,
}

fn tailscale_exe() -> Option<PathBuf> {
    let padrao = std::env::var_os("ProgramFiles").map(|p| PathBuf::from(p).join("Tailscale").join("tailscale.exe"));
    if let Some(p) = padrao.filter(|p| p.is_file()) {
        return Some(p);
    }
    std::env::var_os("PATH")?.to_str()?.split(';').map(|d| PathBuf::from(d).join("tailscale.exe")).find(|p| p.is_file())
}

fn tailscale(args: &[&str], prazo: Duration) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    let exe = tailscale_exe().ok_or("O Tailscale não está instalado neste PC.")?;
    let mut filho = std::process::Command::new(exe)
        .args(args)
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let (mut out, mut err) = (filho.stdout.take().unwrap(), filho.stderr.take().unwrap());
    let t_out = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = out.read_to_string(&mut s);
        s
    });
    let t_err = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = err.read_to_string(&mut s);
        s
    });
    let fim = Instant::now() + prazo;
    let status = loop {
        if let Some(st) = filho.try_wait().map_err(|e| e.to_string())? {
            break Some(st);
        }
        if Instant::now() > fim {
            // O `serve` espera o HTTPS ser ativado na tailnet: o link para ativar já saiu na saída.
            let _ = filho.kill();
            break None;
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let texto = format!("{}{}", t_out.join().unwrap_or_default(), t_err.join().unwrap_or_default());
    match status {
        Some(st) if st.success() => Ok(texto),
        _ => Err(texto.trim().to_string()),
    }
}

pub fn tailscale_estado() -> Tailscale {
    if tailscale_exe().is_none() {
        return Tailscale { instalado: false, conectado: false, nome: None };
    }
    let v: Value = tailscale(&["status", "--json"], Duration::from_secs(5)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null);
    let conectado = v["BackendState"] == "Running";
    let nome = v["Self"]["DNSName"].as_str().map(|s| s.trim_end_matches('.').to_string()).filter(|s| s.ends_with(".ts.net"));
    Tailscale { instalado: true, conectado, nome }
}

/// Liga o Tailscale Serve (HTTPS 443 da tailnet → hub). O link para ativar o HTTPS, quando falta, volta no erro.
pub fn tailscale_servir(porta: u16, ligar: bool) -> Result<(), String> {
    let alvo = format!("http://127.0.0.1:{porta}");
    let args: Vec<&str> = if ligar { vec!["serve", "--bg", "--yes", &alvo] } else { vec!["serve", "--https=443", "off"] };
    tailscale(&args, Duration::from_secs(15)).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host() {
        assert!(host_permitido("127.0.0.1:47650", 47650));
        assert!(host_permitido("localhost:47650", 47650));
        assert!(host_permitido("meu-pc.tail1234.ts.net", 47650));
        assert!(!host_permitido("127.0.0.1:1420", 47650));
        assert!(!host_permitido("127.0.0.1", 47650));
        assert!(!host_permitido("evil.com", 47650));
        assert!(!host_permitido("evil.com:47650", 47650));
        assert!(!host_permitido(".ts.net", 47650));
        assert!(!host_permitido("x.ts.net.evil.com", 47650));
        assert!(!host_permitido("a b.ts.net", 47650));
    }

    #[test]
    fn comparacao() {
        assert!(iguais("abc", "abc"));
        assert!(!iguais("abc", "abd"));
        assert!(!iguais("abc", "ab"));
        assert_eq!(resumo("x").len(), 64);
        assert_eq!(aleatorio(16).len(), 32);
    }
}
