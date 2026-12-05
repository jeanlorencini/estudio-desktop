//! Processos da sessão do estúdio: a árvore abaixo do cmd.exe que o app abriu, a linha de
//! comando de um processo e a chave da camada do BgDesk de cada `bgdesk.exe mcp`.
//! Tudo é só leitura: nada aqui escreve em outro processo nem o encerra.

use std::collections::HashMap;
use windows::Wdk::System::Threading::{NtQueryInformationProcess, ProcessCommandLineInformation};
use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, UNICODE_STRING};
use windows::Win32::System::Diagnostics::Debug::ReadProcessMemory;
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Memory::{
    VirtualQueryEx, MEMORY_BASIC_INFORMATION, MEM_COMMIT, MEM_PRIVATE, PAGE_GUARD, PAGE_NOACCESS,
};
use windows::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
};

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

fn open(pid: u32, access: windows::Win32::System::Threading::PROCESS_ACCESS_RIGHTS) -> Option<Handle> {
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

/// Hora de criação (FILETIME em u64); distingue um PID reaproveitado.
pub fn creation_time(pid: u32) -> Option<u64> {
    let h = open(pid, PROCESS_QUERY_LIMITED_INFORMATION)?;
    let (mut c, mut e, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
    unsafe { GetProcessTimes(h.0, &mut c, &mut e, &mut k, &mut u).ok()? };
    Some(((c.dwHighDateTime as u64) << 32) | c.dwLowDateTime as u64)
}

/// Descendentes de `root` (que precisa ter a hora de criação `root_ctime`). Um filho só conta se
/// nasceu depois do pai: assim um PID reaproveitado por outro programa não entra na árvore.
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
    let mut buf = vec![0u8; 64 * 1024];
    let mut len = 0u32;
    let status = unsafe {
        NtQueryInformationProcess(h.0, ProcessCommandLineInformation, buf.as_mut_ptr().cast(), buf.len() as u32, &mut len)
    };
    if status.is_err() {
        return None;
    }
    // O resultado começa com um UNICODE_STRING que aponta para dentro do próprio buffer.
    let us = unsafe { &*(buf.as_ptr() as *const UNICODE_STRING) };
    let chars = us.Length as usize / 2;
    let start = us.Buffer.0 as usize;
    let base = buf.as_ptr() as usize;
    if start < base || start + chars * 2 > base + buf.len() {
        return None;
    }
    let slice = unsafe { std::slice::from_raw_parts(us.Buffer.0, chars) };
    Some(String::from_utf16_lossy(slice))
}

/// Valor de uma opção `--nome=valor` (com ou sem aspas) numa linha de comando.
pub fn arg_value(cmdline: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=");
    let at = cmdline.find(&needle)? + needle.len();
    let rest = &cmdline[at..];
    if let Some(quoted) = rest.strip_prefix('"') {
        quoted.split('"').next().map(str::to_string)
    } else {
        rest.split_whitespace().next().map(|s| s.trim_end_matches('"').to_string())
    }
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
    loop {
        let mut mbi = MEMORY_BASIC_INFORMATION::default();
        let n = unsafe {
            VirtualQueryEx(h.0, Some(addr as *const _), &mut mbi, std::mem::size_of::<MEMORY_BASIC_INFORMATION>())
        };
        if n == 0 {
            break;
        }
        let base = mbi.BaseAddress as usize;
        let size = mbi.RegionSize;
        if mbi.State == MEM_COMMIT
            && mbi.Type == MEM_PRIVATE
            && (mbi.Protect.0 & (PAGE_GUARD.0 | PAGE_NOACCESS.0)) == 0
            && total < LIMIT
        {
            let mut off = 0usize;
            while off < size {
                // Lê com 64 bytes de sobra para não perder uma chave que cruze o fim do pedaço.
                let want = (size - off).min(CHUNK + 64);
                let mut got = 0usize;
                let ok = unsafe {
                    ReadProcessMemory(h.0, (base + off) as *const _, buf.as_mut_ptr().cast(), want, Some(&mut got)).is_ok()
                };
                if ok && got > 0 {
                    total += got;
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
    found
}

fn find_keys(data: &[u8], found: &mut Vec<String>) {
    const PREFIX: [u8; 12] = [b'a', 0, b'g', 0, b'e', 0, b'n', 0, b't', 0, b'-', 0];
    let mut i = 0;
    while i + PREFIX.len() + 16 <= data.len() {
        if data[i] == b'a' && data[i..i + 12] == PREFIX {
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
            let next = data.get(i + 28..i + 30);
            let ends = match next {
                Some([c, 0]) => !(c.is_ascii_hexdigit()),
                _ => true,
            };
            if ok && ends && !found.contains(&key) {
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
        data.extend(utf16(" agent-56a5afc1"));
        let mut found = Vec::new();
        find_keys(&data, &mut found);
        assert_eq!(found, vec!["agent-56a5afc1".to_string(), "agent-bfb078ac".to_string()]);
    }

    #[test]
    fn reads_arg_values() {
        let cmd = r#""C:\chrome.exe" --user-data-dir="C:\Temp\pw 1" --remote-debugging-port=0 --x"#;
        assert_eq!(arg_value(cmd, "--user-data-dir").as_deref(), Some(r"C:\Temp\pw 1"));
        assert_eq!(arg_value(cmd, "--remote-debugging-port").as_deref(), Some("0"));
        assert_eq!(arg_value("a --user-data-dir=C:\\p b", "--user-data-dir").as_deref(), Some("C:\\p"));
    }

    #[test]
    fn current_process_is_found() {
        let me = std::process::id();
        assert!(snapshot().iter().any(|p| p.pid == me));
        assert!(creation_time(me).is_some());
        assert!(command_line(me).is_some());
    }
}
