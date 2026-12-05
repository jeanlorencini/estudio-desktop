//! Processos da sessão do estúdio: a árvore abaixo do cmd.exe que o app abriu, os argumentos de
//! um processo e a chave da camada do BgDesk de cada `bgdesk.exe mcp`.
//! Só leitura, com uma exceção: `terminate`, que encerra um processo da árvore de uma aba que
//! sobrou depois de fechar o terminal dela, conferido pelo PID e pela hora de criação.

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf, Prefix};
use windows::core::PCWSTR;
use windows::Wdk::System::Threading::{NtQueryInformationProcess, ProcessCommandLineInformation};
use windows::Win32::Foundation::{CloseHandle, LocalFree, FILETIME, HANDLE, HLOCAL, STATUS_INFO_LENGTH_MISMATCH, UNICODE_STRING};
use windows::Win32::System::Diagnostics::Debug::ReadProcessMemory;
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Memory::{
    VirtualQueryEx, MEMORY_BASIC_INFORMATION, MEM_COMMIT, MEM_PRIVATE, PAGE_GUARD, PAGE_NOACCESS,
};
use windows::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, TerminateProcess, PROCESS_ACCESS_RIGHTS, PROCESS_QUERY_INFORMATION,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, PROCESS_VM_READ,
};
use windows::Win32::UI::Shell::CommandLineToArgvW;

#[derive(Clone, Debug)]
pub struct Proc {
    pub pid: u32,
    pub ppid: u32,
    /// Nome do executável em minúsculas (ex.: "bgdesk.exe").
    pub name: String,
}

struct Handle(HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

fn open(pid: u32, access: PROCESS_ACCESS_RIGHTS) -> Option<Handle> {
    unsafe { OpenProcess(access, false, pid).ok().map(Handle) }
}

/// Todos os processos da máquina (pid, pai, nome).
pub fn snapshot() -> Vec<Proc> {
    let mut out = Vec::new();
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
        let snap = Handle(snap);
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        if Process32FirstW(snap.0, &mut e).is_ok() {
            loop {
                let len = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
                out.push(Proc {
                    pid: e.th32ProcessID,
                    ppid: e.th32ParentProcessID,
                    name: String::from_utf16_lossy(&e.szExeFile[..len]).to_lowercase(),
                });
                if Process32NextW(snap.0, &mut e).is_err() {
                    break;
                }
            }
        }
    }
    out
}

fn handle_ctime(h: &Handle) -> Option<u64> {
    let (mut c, mut e, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
    unsafe { GetProcessTimes(h.0, &mut c, &mut e, &mut k, &mut u).ok()? };
    Some(((c.dwHighDateTime as u64) << 32) | c.dwLowDateTime as u64)
}

/// Hora de criação (FILETIME em u64); distingue um PID reaproveitado.
pub fn creation_time(pid: u32) -> Option<u64> {
    handle_ctime(&open(pid, PROCESS_QUERY_LIMITED_INFORMATION)?)
}

/// Encerra o processo `pid` só se ele ainda for o mesmo (hora de criação `ctime`), conferido no
/// mesmo handle usado para encerrar: um PID reaproveitado por outro programa nunca é tocado.
pub fn terminate(pid: u32, ctime: u64) -> bool {
    let Some(h) = open(pid, PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION) else { return false };
    if handle_ctime(&h) != Some(ctime) {
        return false;
    }
    unsafe { TerminateProcess(h.0, 1).is_ok() }
}

/// O host do BgDesk (e o que roda nas camadas dele) pode nascer dentro da árvore de uma aba, quando
/// o `bgdesk.exe mcp` dela liga o BgDesk. Ele é de todas as sessões: nunca conta como da aba.
pub const BGDESK_HOST: &str = "bgdeskw.exe";

/// Descendentes de `root` (que precisa ter a hora de criação `root_ctime`). Um filho só conta se
/// nasceu depois do pai: assim um PID reaproveitado por outro programa não entra na árvore.
/// A subárvore do host do BgDesk fica de fora.
pub fn descendants(procs: &[Proc], root: u32, root_ctime: u64) -> Vec<(Proc, u64)> {
    if creation_time(root) != Some(root_ctime) {
        return Vec::new();
    }
    let mut by_parent: HashMap<u32, Vec<&Proc>> = HashMap::new();
    for p in procs {
        if p.pid != p.ppid {
            by_parent.entry(p.ppid).or_default().push(p);
        }
    }
    let mut out = Vec::new();
    let mut stack = vec![(root, root_ctime)];
    while let Some((pid, ctime)) = stack.pop() {
        for child in by_parent.get(&pid).map(Vec::as_slice).unwrap_or(&[]) {
            if child.name == BGDESK_HOST {
                continue;
            }
            if let Some(c) = creation_time(child.pid) {
                if c >= ctime && out.len() < 512 {
                    out.push(((*child).clone(), c));
                    stack.push((child.pid, c));
                }
            }
        }
    }
    out
}

/// Linha de comando de um processo do mesmo usuário.
pub fn command_line(pid: u32) -> Option<String> {
    let h = open(pid, PROCESS_QUERY_LIMITED_INFORMATION)?;
    // u64: o UNICODE_STRING do começo do resultado precisa de alinhamento de 8 bytes.
    let mut buf = vec![0u64; 4096];
    for _ in 0..2 {
        let bytes = (buf.len() * 8) as u32;
        let mut len = 0u32;
        let status =
            unsafe { NtQueryInformationProcess(h.0, ProcessCommandLineInformation, buf.as_mut_ptr().cast(), bytes, &mut len) };
        if status == STATUS_INFO_LENGTH_MISMATCH && len > bytes {
            buf = vec![0u64; (len as usize).div_ceil(8) + 1];
            continue;
        }
        if status.is_err() {
            return None;
        }
        // O UNICODE_STRING aponta para dentro do próprio buffer: confere os limites antes de ler.
        let us = unsafe { &*(buf.as_ptr() as *const UNICODE_STRING) };
        let chars = us.Length as usize / 2;
        let start = us.Buffer.0 as usize;
        let base = buf.as_ptr() as usize;
        if start < base || !start.is_multiple_of(2) || start + chars * 2 > base + buf.len() * 8 {
            return None;
        }
        let slice = unsafe { std::slice::from_raw_parts(us.Buffer.0, chars) };
        return Some(String::from_utf16_lossy(slice));
    }
    None
}

/// Argumentos de uma linha de comando, pelas regras do próprio Windows (aspas incluídas).
pub fn argv(cmdline: &str) -> Vec<String> {
    let wide: Vec<u16> = cmdline.encode_utf16().chain(std::iter::once(0)).collect();
    let mut n = 0i32;
    let mut out = Vec::new();
    unsafe {
        let list = CommandLineToArgvW(PCWSTR(wide.as_ptr()), &mut n);
        if list.is_null() {
            return out;
        }
        for i in 0..n.max(0) as usize {
            let p = *list.add(i);
            out.push(String::from_utf16_lossy(p.as_wide()));
        }
        let _ = LocalFree(Some(HLOCAL(list as _)));
    }
    out
}

/// Valor de uma opção `--nome=valor` (argumento inteiro, não um pedaço de outro).
pub fn arg_value(args: &[String], name: &str) -> Option<String> {
    let prefix = format!("{name}=");
    args.iter().find_map(|a| a.strip_prefix(&prefix).map(str::to_string))
}

/// Caminho absoluto numa unidade local (C:\...). Recusa caminhos de rede (\\host\..., \\?\UNC\...).
pub fn local_absolute(p: &Path) -> bool {
    match p.components().next() {
        Some(Component::Prefix(pre)) => matches!(pre.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) && p.is_absolute(),
        _ => false,
    }
}

/// O processo é o `bgdesk.exe mcp` instalado (`exe`), e não outro programa com o mesmo nome
/// nem um comando da linha de comando (que usa a camada fixa `main`).
pub fn is_bgdesk_mcp(args: &[String], exe: &Path) -> bool {
    let same_exe = args
        .first()
        .map(|a| PathBuf::from(a).to_string_lossy().eq_ignore_ascii_case(&exe.to_string_lossy()))
        .unwrap_or(false);
    same_exe && args.len() == 2 && args[1] == "mcp"
}

/// Procura `agent-` seguido de 8 hexadecimais (UTF-16) na memória privada do processo.
/// É a chave da camada que cada `bgdesk.exe mcp` sorteia ao iniciar (ver DECISOES.md).
pub fn scan_agent_keys(pid: u32) -> Vec<String> {
    let Some(h) = open(pid, PROCESS_QUERY_INFORMATION | PROCESS_VM_READ) else { return Vec::new() };
    const CHUNK: usize = 1 << 20;
    const LIMIT: usize = 512 << 20;
    let mut found: Vec<String> = Vec::new();
    let mut buf = vec![0u8; CHUNK + 64];
    let mut addr = 0usize;
    let mut total = 0usize;
    while total < LIMIT {
        let mut mbi = MEMORY_BASIC_INFORMATION::default();
        let n = unsafe {
            VirtualQueryEx(h.0, Some(addr as *const _), &mut mbi, std::mem::size_of::<MEMORY_BASIC_INFORMATION>())
        };
        if n == 0 {
            break;
        }
        let base = mbi.BaseAddress as usize;
        let size = mbi.RegionSize;
        if mbi.State == MEM_COMMIT && mbi.Type == MEM_PRIVATE && (mbi.Protect.0 & (PAGE_GUARD.0 | PAGE_NOACCESS.0)) == 0 {
            let mut off = 0usize;
            while off < size && total < LIMIT {
                // Lê com 64 bytes de sobra para não perder uma chave que cruze o fim do pedaço.
                let want = (size - off).min(CHUNK + 64);
                let mut got = 0usize;
                let ok = unsafe {
                    ReadProcessMemory(h.0, (base + off) as *const _, buf.as_mut_ptr().cast(), want, Some(&mut got)).is_ok()
                };
                if ok && got > 0 {
                    total += got.min(CHUNK);
                    find_keys(&buf[..got], &mut found);
                }
                off += CHUNK;
            }
        }
        match base.checked_add(size) {
            Some(next) if next > addr => addr = next,
            _ => break,
        }
    }
    // O pedaço lido é só um buffer de trabalho: não guarda nada além das chaves.
    buf.fill(0);
    found
}

fn find_keys(data: &[u8], found: &mut Vec<String>) {
    const PREFIX: [u8; 12] = [b'a', 0, b'g', 0, b'e', 0, b'n', 0, b't', 0, b'-', 0];
    let mut i = 0;
    while i + PREFIX.len() + 16 <= data.len() {
        if data[i] != b'a' || data[i..i + 12] != PREFIX {
            i += 1;
            continue;
        }
        let hex = &data[i + 12..i + 28];
        let mut key = String::from("agent-");
        let mut ok = true;
        for pair in hex.chunks(2) {
            let c = pair[0];
            if pair[1] != 0 || !(c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) {
                ok = false;
                break;
            }
            key.push(c as char);
        }
        // A chave termina ali (o próximo caractere não pode ser hexadecimal).
        let ends = match data.get(i + 28..i + 30) {
            Some([c, 0]) => !c.is_ascii_hexdigit(),
            _ => true,
        };
        if ok && ends {
            if !found.contains(&key) {
                found.push(key);
            }
            i += 28;
        } else {
            i += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utf16(s: &str) -> Vec<u8> {
        s.encode_utf16().flat_map(|c| c.to_le_bytes()).collect()
    }

    #[test]
    fn finds_layer_keys() {
        let mut data = utf16("xx agent-56a5afc1 yy agent-ZZZZZZZZ agent-0123456789 agent-bfb078ac");
        data.extend(utf16(" agent-56a5afc1 agent-agent-1234abcd"));
        let mut found = Vec::new();
        find_keys(&data, &mut found);
        assert_eq!(found, vec!["agent-56a5afc1", "agent-bfb078ac", "agent-1234abcd"]);
    }

    #[test]
    fn reads_args() {
        let a = argv(r#""C:\Program Files\Google\chrome.exe" "--user-data-dir=C:\Users\João Silva\pw 1" --remote-debugging-port=0 --url=http://x/?--user-data-dir=evil"#);
        assert_eq!(arg_value(&a, "--user-data-dir").as_deref(), Some(r"C:\Users\João Silva\pw 1"));
        assert_eq!(arg_value(&a, "--remote-debugging-port").as_deref(), Some("0"));
        assert!(arg_value(&a, "--type").is_none());
    }

    #[test]
    fn only_local_paths() {
        assert!(local_absolute(Path::new(r"C:\Temp\pw")));
        assert!(!local_absolute(Path::new(r"\\host\share\pw")));
        assert!(!local_absolute(Path::new(r"\\?\UNC\host\share")));
        assert!(!local_absolute(Path::new(r"pw\rel")));
    }

    #[test]
    fn bgdesk_mcp_only() {
        let exe = Path::new(r"C:\Users\x\AppData\Local\Programs\BgDesk\bgdesk.exe");
        assert!(is_bgdesk_mcp(&argv(r"C:\Users\x\AppData\Local\Programs\BgDesk\bgdesk.exe mcp"), exe));
        assert!(!is_bgdesk_mcp(&argv(r"C:\Users\x\AppData\Local\Programs\BgDesk\bgdesk.exe call windows"), exe));
        assert!(!is_bgdesk_mcp(&argv(r"C:\Temp\bgdesk.exe mcp"), exe));
    }

    #[test]
    fn current_process_is_found() {
        let me = std::process::id();
        assert!(snapshot().iter().any(|p| p.pid == me));
        assert!(creation_time(me).is_some());
        assert!(command_line(me).map(|c| !argv(&c).is_empty()).unwrap_or(false));
    }
}
