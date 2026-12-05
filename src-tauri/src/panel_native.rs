//! Ganchos nativos do WebView2 no painel, sem injetar nada na página do BgDesk:
//! - Ctrl+Shift+B com o foco no visualizador (evento AcceleratorKeyPressed do controller);
//! - memória baixa enquanto o painel está escondido (MemoryUsageTargetLevel).

use tauri::Webview;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Environment12, ICoreWebView2_17, ICoreWebView2_19, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
};
use webview2_com::{AcceleratorKeyPressedEventHandler, SourceChangedEventHandler};
use windows::core::Interface;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_MENU, VK_SHIFT};

const VK_B: u32 = 0x42;

fn down(vk: u16) -> bool {
    (unsafe { GetKeyState(vk as i32) } as u16 & 0x8000) != 0
}

/// Chama `on_toggle` quando Ctrl+Shift+B é apertado com o foco no painel.
pub fn install_toggle_shortcut(wv: &Webview, on_toggle: impl Fn() + Send + Sync + 'static) {
    let _ = wv.with_webview(move |pw| {
        let controller = pw.controller();
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = Default::default();
            let mut key = 0u32;
            unsafe {
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut key)?;
            }
            if kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                && key == VK_B
                && down(VK_CONTROL.0)
                && down(VK_SHIFT.0)
                && !down(VK_MENU.0)
            {
                unsafe { args.SetHandled(true)? };
                on_toggle();
            }
            Ok(())
        }));
        let mut token = 0i64;
        unsafe {
            let _ = controller.add_AcceleratorKeyPressed(&handler, &mut token);
        }
    });
}

/// A cada troca de endereço (inclusive só da âncora, como o "voltar" do visualizador),
/// `redirect` recebe o endereço novo e pode devolver outro para onde navegar.
pub fn on_source_changed(wv: &Webview, redirect: impl Fn(String) -> Option<String> + Send + Sync + 'static) {
    let _ = wv.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else { return };
        let handler = SourceChangedEventHandler::create(Box::new(move |sender, _| {
            let Some(sender) = sender else { return Ok(()) };
            let mut raw = windows::core::PWSTR::null();
            sender.Source(&mut raw)?;
            let source = webview2_com::CoTaskMemPWSTR::from(raw).to_string();
            if let Some(target) = redirect(source) {
                let target = windows::core::HSTRING::from(target);
                let _ = sender.Navigate(&target);
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = core.add_SourceChanged(&handler, &mut token);
    });
}

/// O runtime do WebView2 tem memória compartilhada com a página (SharedBuffer, desde 1.0.1661)?
pub fn shared_buffer_supported(wv: &Webview) -> bool {
    let (tx, rx) = std::sync::mpsc::channel();
    let _ = wv.with_webview(move |pw| unsafe {
        let ok = pw.environment().cast::<ICoreWebView2Environment12>().is_ok()
            && pw.controller().CoreWebView2().ok().map(|c| c.cast::<ICoreWebView2_17>().is_ok()).unwrap_or(false);
        let _ = tx.send(ok);
    });
    rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap_or(false)
}

/// Entrega bytes à página por memória compartilhada (sem passar pela busca HTTP do IPC, cuja
/// memória no WebView2 crescia a cada entrega). A página recebe `sharedbufferreceived`, copia e
/// libera. As entregas chegam na ordem em que foram feitas (uma fila só, na thread principal).
pub fn post_shared(wv: &Webview, header_json: String, data: std::sync::Arc<Vec<u8>>) {
    let _ = wv.with_webview(move |pw| unsafe {
        let Ok(env) = pw.environment().cast::<ICoreWebView2Environment12>() else { return };
        let Ok(core) = pw.controller().CoreWebView2() else { return };
        let Ok(core17) = core.cast::<ICoreWebView2_17>() else { return };
        let Ok(buf) = env.CreateSharedBuffer(data.len() as u64) else { return };
        let mut ptr: *mut u8 = std::ptr::null_mut();
        if buf.Buffer(&mut ptr).is_ok() && !ptr.is_null() {
            std::ptr::copy_nonoverlapping(data.as_ptr(), ptr, data.len());
            let json = windows::core::HSTRING::from(header_json);
            let _ = core17.PostSharedBufferToScript(&buf, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, &json);
        }
        // A página tem o seu mapeamento; o nosso lado fecha já.
        let _ = buf.Close();
    });
}

/// Painel escondido: o WebView2 pode devolver memória; visível: volta ao normal.
pub fn set_low_memory(wv: &Webview, low: bool) {
    let _ = wv.with_webview(move |pw| unsafe {
        if let Ok(core) = pw.controller().CoreWebView2() {
            if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                let level = if low {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                } else {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                };
                let _ = core19.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}
