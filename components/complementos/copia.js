// Conversa numa cópia do projeto (docs/COPIAS.md, desenho do Cezar 0.22): o agente fica sabendo onde está
// e o trabalho vira commit no ramo da cópia ao fim de cada turno. Só na conversa principal da aba.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const key = file => process.platform === 'win32' ? path.normalize(file).toLowerCase() : path.normalize(file);
const physical = file => { try { return key(fs.realpathSync.native(file)); } catch { return undefined; } };
export const AUTOSAVE = 'estudio autosave (fim do turno)';

export function gitRunner(cwd) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  for (const v of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[v];
  return (args, timeout = 60_000) => new Promise(resolve => {
    execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env },
    (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout ?? ''), err: String(stderr ?? '') }));
  });
}

const lines = s => s.split(/\r?\n/).filter(l => l.trim()).length;

export function copyNotice(copy, outside) {
  const from = copy.base && copy.baseSha && copy.base !== copy.baseSha ? `${copy.base} (${copy.baseSha.slice(0, 7)})` : (copy.baseSha || copy.base).slice(0, 12);
  let text = `This conversation works in its own copy of the project: ${copy.pasta}, on git branch ${copy.ramo}, created from ${from}. ` +
    `Other conversations work in ${copy.projeto}; do not edit files there unless the user asks to bring this work into the project. ` +
    `Your changes are committed to ${copy.ramo} automatically at the end of each turn.`;
  if (outside > 0) text += ` The project folder has ${outside} uncommitted changed file${outside === 1 ? '' : 's'} that are not in this copy.`;
  return text;
}

// Cezar (`git-worktree.ts`): nunca commitar no meio de um merge nem um trio ordenado de marcas de conflito.
export function hasMarkers(diff) {
  return /^\+<{7}(?: .*)?$[\s\S]*?^\+={7}$[\s\S]*?^\+>{7}(?: .*)?$/m.test(diff);
}

export async function autosave(run) {
  const merging = await run(['rev-parse', '-q', '--verify', 'MERGE_HEAD']);
  if (merging.ok) return 'merging';
  const unmerged = await run(['diff', '--name-only', '--diff-filter=U']);
  if (!unmerged.ok || lines(unmerged.out)) return 'conflict';
  const status = await run(['status', '--porcelain']);
  if (!status.ok) return 'error';
  if (!lines(status.out)) return 'clean';
  // O repositório inteiro (a conversa pode estar numa subpasta), menos o índice local do CodeGraph do perfil.
  if (!(await run(['add', '-A', '--', ':(top)', ':(top,exclude,glob)**/.codegraph/**'], 120_000)).ok) return 'error';
  if ((await run(['diff', '--cached', '--quiet'])).ok) return 'clean'; // só o índice do CodeGraph mudou
  const staged = await run(['diff', '--cached', '-U0', '--no-color', '--no-ext-diff']);
  if (hasMarkers(staged.out)) { await run(['reset', '-q']); return 'markers'; }
  const email = await run(['config', 'user.email']);
  const who = email.ok && email.out.trim() ? [] : ['-c', 'user.name=Estúdio', '-c', 'user.email=estudio@local'];
  // `git -C <cwd> -c ...` precisa das opções antes do subcomando.
  const commit = await run([...who, 'commit', '-q', '--no-verify', '-m', AUTOSAVE], 120_000);
  return commit.ok ? 'saved' : 'error';
}

export function bindCopy(pi, copy, runner = gitRunner) {
  const here = ctx => physical(ctx.cwd) === key(copy.pasta);
  const run = runner(copy.pasta);
  let told = false, saving;
  const forget = () => { told = false; };
  pi.on('session_start', forget);
  pi.on('session_compact', forget);
  pi.on('session_tree', forget);
  pi.on('before_agent_start', async (event, ctx) => {
    if (event.messageType !== 'user' || told || !here(ctx)) return;
    told = true;
    const st = await runner(copy.projeto)(['status', '--porcelain', '--', '.']);
    const outside = st.ok ? lines(st.out) : 0;
    return { message: { customType: 'copia-conversa', content: copyNotice(copy, outside), display: false } };
  });
  pi.on('agent_settled', (_event, ctx) => {
    if (!here(ctx)) return;
    // Um turno novo que termina antes do commit anterior espera por ele (o índice do Git é um só).
    saving = (saving ?? Promise.resolve()).then(() => autosave(run)).catch(() => 'error');
    return undefined;
  });
  return { flush: () => saving };
}
