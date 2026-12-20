'use strict';
// Utilitário privado do Tauri; a PTY carrega policy.cjs diretamente. Campos de contexto vêm do Desktop, não do projeto.
const hint = require('./public-error.cjs');
async function main() {
  const chunks = []; let size = 0;
  for await (const b of process.stdin) { if ((size += b.length) > 1024 * 1024) throw hint('Solicitação grande demais.'); chunks.push(b); }
  let q; try { q = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw hint('A solicitação do catálogo não é JSON válido.'); }
  if (!q || typeof q !== 'object' || Array.isArray(q)) throw hint('Solicitação inválida.');
  const { storeDir, folder, id, enabled, path, url, revision, ids, op, everywhere } = q;
  const policy = require('./policy.cjs'); let value;
  switch (process.argv[2]) {
    case 'catalog': value = policy.catalog({ storeDir, folder }); break;
    case 'choose': value = policy.choose({ storeDir, folder, id, enabled }); break;
    case 'root': value = policy.root({ storeDir, folder, path }); break;
    case 'folders': value = op ? policy.setFolders({ storeDir, folder, op, path, everywhere }) : policy.folders({ storeDir, folder }); break;
    case 'githubPreview': value = await require('./github.cjs').previewGithub({ url }); break;
    case 'githubInstall': value = await policy.githubInstall({ storeDir, folder, url, revision, ids }); break;
    default: throw hint('Operação de catálogo desconhecida.');
  }
  return { ok: true, value };
}
main().catch(err => {
  process.exitCode = 1;
  const message = typeof err?.publicMessage === 'string' && !/[\p{Cc}\p{Cf}]/u.test(err.publicMessage) ? err.publicMessage.slice(0, 460) :
    'Não foi possível concluir a operação. Confira o Node.js (22.19 ou posterior), a rede e as permissões da biblioteca privada.';
  return { ok: false, error: message };
}).then(reply => process.stdout.write(JSON.stringify(reply)));
