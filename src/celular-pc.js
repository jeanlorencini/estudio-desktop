// Celular (docs/CELULAR.md): a janela do PC para ligar o acesso, parear por QR e remover aparelhos,
// e a ponte entre o hub e as abas (retrato das conversas, pedidos do celular).
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function ha(ms) {
  if (!ms) return "nunca";
  const s = (Date.now() - ms) / 1000;
  if (s < 90) return "agora";
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} dias`;
}

export function initCelular({ retrato, acao, olhando }) {
  const dialog = $("celular-dialog");
  const btn = $("celular-btn");
  let status = null;
  let aviso = null;
  let qr = null;
  let qrTimer = null;
  let ocupado = false;

  // ---- retrato das abas: no máximo um envio a cada 150 ms, e só quando mudou
  let ultimo = "";
  let agendado = null;
  function agendar() {
    agendado ??= setTimeout(() => {
      agendado = null;
      const abas = retrato();
      const chave = JSON.stringify(abas);
      if (chave === ultimo) return;
      ultimo = chave;
      invoke("celular_abas", { abas }).catch(() => {});
    }, 150);
  }

  listen("celular-acao", async ({ payload }) => {
    let tab = null;
    let erro = null;
    try {
      tab = await acao(payload);
      if (!tab) erro = "Não deu para abrir essa conversa.";
    } catch (e) {
      erro = String(e?.message ?? e);
    }
    invoke("celular_aberta", { pedido: payload.pedido, tab, erro }).catch(() => {});
  });
  listen("celular-olhando", ({ payload }) => olhando(new Set(payload)));
  listen("celular-mudou", () => {
    // Um aparelho acabou de parear: o QR já foi usado.
    qr = null;
    clearTimeout(qrTimer);
    if (dialog.open) atualizar();
  });

  // ---- janela
  async function atualizar() {
    try {
      status = await invoke("celular_status");
    } catch (e) {
      status = null;
      aviso = String(e);
    }
    render();
  }

  async function ligar(on) {
    if (ocupado) return;
    ocupado = true;
    render();
    try {
      const r = await invoke("celular_ligar", { ligar: on });
      status = r.status;
      aviso = r.aviso || null;
      if (!on) qr = null;
    } catch (e) {
      aviso = String(e);
    }
    ocupado = false;
    render();
  }

  async function parear() {
    try {
      qr = await invoke("celular_parear");
      clearTimeout(qrTimer);
      qrTimer = setTimeout(() => {
        qr = null;
        render();
      }, 10 * 60_000);
    } catch (e) {
      aviso = String(e);
    }
    render();
  }

  function passoTailscale() {
    if (!status.tailscaleInstalado)
      return `<div class="cel-passo"><b>1. Instale o Tailscale</b><p>Ele liga o celular a este PC numa rede privada, com HTTPS, em casa ou fora. Instale no PC e no celular e entre com a mesma conta.</p>
        <div class="cel-acoes"><button class="secondary small" data-abrir="https://tailscale.com/download">Baixar o Tailscale</button><button class="link" data-acao="verificar">Já instalei</button></div></div>`;
    if (!status.tailscaleConectado)
      return `<div class="cel-passo"><b>1. Entre no Tailscale</b><p>O Tailscale está instalado, mas desconectado. Abra-o pela bandeja do Windows e entre na sua conta.</p>
        <div class="cel-acoes"><button class="link" data-acao="verificar">Verificar de novo</button></div></div>`;
    return `<div class="cel-passo ok"><b>Tailscale conectado</b><p class="cel-endereco">${esc(status.endereco ?? "")}</p></div>`;
  }

  function render() {
    if (!dialog.open) return;
    const corpo = dialog.querySelector(".cel-corpo");
    if (!status) {
      corpo.innerHTML = `<p class="cel-erro">${esc(aviso ?? "Lendo…")}</p>`;
      return;
    }
    const link = aviso?.match(/https:\/\/\S+/)?.[0];
    const avisoHtml = aviso
      ? `<div class="cel-aviso" role="alert"><p>${link ? "O Tailscale pede para ativar o HTTPS na sua rede, uma vez só." : esc(aviso)}</p>${link ? `<div class="cel-acoes"><button class="secondary small" data-abrir="${esc(link)}">Ativar o HTTPS</button><button class="link" data-acao="tentar">Já ativei</button></div>` : ""}</div>`
      : "";
    const aparelhos = status.aparelhos.length
      ? `<ul class="cel-aparelhos">${status.aparelhos
          .map((a) => `<li><span><b>${esc(a.nome)}</b><small>usado ${ha(a.vistoMs)}</small></span><button class="secondary small" data-revogar="${esc(a.id)}" aria-label="Remover ${esc(a.nome)}">Remover</button></li>`)
          .join("")}</ul>`
      : `<p class="cel-vazio">Nenhum celular pareado ainda.</p>`;
    const qrHtml = qr
      ? `<div class="cel-qr"><div class="cel-qr-img" aria-label="QR de pareamento">${qr.svg}</div>
          <p>Aponte a câmera do celular para o código. Ele vale 10 minutos e só funciona uma vez.</p>
          ${qr.local ? `<p class="cel-nota">Sem o Tailscale, este endereço só abre neste PC (serve para testar).</p>` : ""}
          <button class="link" data-acao="copiar">Copiar o link</button></div>`
      : `<button class="primary" data-acao="parear" ${status.ligado ? "" : "disabled"}>Parear um celular</button>`;
    corpo.innerHTML = `
      <div class="cel-linha">
        <span><b>Acesso pelo celular</b><small>${status.ligado ? "Os celulares pareados veem e continuam as conversas abertas aqui." : "Desligado: nenhum celular conecta."}</small></span>
        <button class="addons-switch" role="switch" aria-checked="${status.ligado}" data-acao="ligar" ${ocupado ? 'aria-busy="true" aria-disabled="true"' : ""}>
          <span>${status.ligado ? "Ligado" : "Desligado"}</span><span class="addons-track"></span></button>
      </div>
      ${avisoHtml}
      ${status.ligado ? passoTailscale() : ""}
      ${status.ligado ? `<section><h3>Parear</h3>${qrHtml}</section>` : ""}
      <section><h3>Aparelhos</h3>${aparelhos}</section>`;
  }

  dialog.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.abrir) return invoke("open_url", { url: b.dataset.abrir }).catch(() => {});
    if (b.dataset.revogar) {
      await invoke("celular_revogar", { id: b.dataset.revogar }).catch((err) => (aviso = String(err)));
      return atualizar();
    }
    switch (b.dataset.acao) {
      case "fechar":
        return dialog.close();
      case "ligar":
        return ligar(!status?.ligado);
      case "parear":
        return parear();
      case "verificar":
        aviso = null;
        return atualizar();
      case "tentar":
        return ligar(true);
      case "copiar":
        await navigator.clipboard?.writeText(qr?.url ?? "").catch(() => {});
        b.textContent = "Link copiado";
        return;
    }
  });
  dialog.addEventListener("close", () => {
    btn.setAttribute("aria-expanded", "false");
    aviso = null;
  });
  btn.addEventListener("click", () => {
    if (dialog.open) return dialog.close();
    dialog.showModal();
    btn.setAttribute("aria-expanded", "true");
    render();
    atualizar();
  });

  return { agendar };
}
