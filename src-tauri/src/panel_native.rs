//! Ganchos nativos do WebView2 no painel, sem injetar nada na página do BgDesk:
//! - Ctrl+Shift+B com o foco no visualizador (evento AcceleratorKeyPressed do controller);
//! - memória baixa enquanto o painel está escondido (MemoryUsageTargetLevel).

use tauri::Webview;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_19, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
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
