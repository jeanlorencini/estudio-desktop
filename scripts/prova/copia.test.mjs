// Cópias das conversas (docs/COPIAS.md): aviso ao agente, commit automático e a cópia aceita pelo preload.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { autosave, bindCopy, copyNotice, gitRunner, hasMarkers, AUTOSAVE } from '../../components/complementos/copia.js';

const require = createRequire(import.meta.url);
const { copyInfo } = require('../../components/complementos/preload.cjs');

function repo(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'estudio copia-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 80 }));
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Teste'); git('config', 'user.email', 't@t');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'um\n');
  git('add', '-A'); git('commit', '-q', '-m', 'inicio');
  return { dir, git };
}

test('o commit automático salva o turno, e nada sem mudança, em merge ou com marcas de conflito', async t => {
  const { dir, git } = repo(t), run = gitRunner(dir);
  assert.equal(await autosave(run), 'clean');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'novo\n');
  fs.mkdirSync(path.join(dir, 'sub', '.codegraph'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sub', '.codegraph', '.gitignore'), '*\n!.gitignore\n');
  fs.writeFileSync(path.join(dir, 'sub', 'c.txt'), 'sub\n');
  // Numa subpasta do repositório, o commit leva tudo, menos o índice do CodeGraph.
  assert.equal(await autosave(gitRunner(path.join(dir, 'sub'))), 'saved');
  assert.equal(git('log', '-1', '--format=%s').trim(), AUTOSAVE);
  assert.deepEqual(git('show', '--name-only', '--format=', 'HEAD').trim().split(/\r?\n/).sort(), ['b.txt', 'sub/c.txt']);
  assert.equal(await autosave(run), 'clean', 'o .codegraph não conta como mudança a salvar');
  fs.writeFileSync(path.join(dir, 'c.txt'), '<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> outro\n');
  assert.equal(await autosave(run), 'markers');
  assert.equal(git('status', '--porcelain').trim().replace(/\r?\n\?\? sub\/\.codegraph\//, ''), '?? c.txt', 'o índice volta como estava');
  fs.rmSync(path.join(dir, 'c.txt'));
  // Conflito de verdade: o commit espera o agente resolver.
  git('checkout', '-q', '-b', 'outro'); fs.writeFileSync(path.join(dir, 'a.txt'), 'outro\n'); git('commit', '-qam', 'o');
  git('checkout', '-q', 'main'); fs.writeFileSync(path.join(dir, 'a.txt'), 'main\n'); git('commit', '-qam', 'm');
  try { git('merge', '-q', 'outro'); } catch { /* conflito esperado */ }
  assert.equal(await autosave(run), 'merging');
});

test('marcas de conflito só contam no trio ordenado', () => {
  assert.ok(hasMarkers('+<<<<<<< HEAD\n+a\n+=======\n+b\n+>>>>>>> x\n'));
  assert.ok(!hasMarkers('+=======\n+título\n'));
  assert.ok(!hasMarkers('+>>>>>>> x\n+<<<<<<< y\n'));
});

test('o aviso vai na primeira mensagem e volta depois de compactar, e o commit roda no fim do turno', async t => {
  const { dir, git } = repo(t);
  const handlers = {};
  const pi = { on: (name, fn) => { (handlers[name] ??= []).push(fn); } };
  const copy = { pasta: dir, projeto: path.dirname(dir), ramo: 'estudio/ab12cd34', base: 'main', baseSha: git('rev-parse', 'HEAD').trim() };
  const api = bindCopy(pi, copy);
  const ctx = { cwd: dir };
  const fire = async (name, ev = {}) => (await Promise.all((handlers[name] ?? []).map(fn => fn(ev, ctx))))[0];
  await fire('session_start');
  const first = await fire('before_agent_start', { messageType: 'user' });
  assert.equal(first.message.customType, 'copia-conversa');
  assert.equal(first.message.display, false);
  assert.match(first.message.content, /estudio\/ab12cd34, created from main \([0-9a-f]{7}\)/);
  assert.equal(await fire('before_agent_start', { messageType: 'user' }), undefined);
  await fire('session_compact');
  assert.ok(await fire('before_agent_start', { messageType: 'user' }));
  assert.equal(await fire('before_agent_start', { messageType: 'user' }), undefined);
  fs.writeFileSync(path.join(dir, 'turno.txt'), 'x');
  await fire('agent_settled');
  await api.flush();
  assert.equal(git('log', '-1', '--format=%s').trim(), AUTOSAVE);
  // Outra pasta (um /resume para fora da cópia) não recebe nada.
  ctx.cwd = os.tmpdir();
  await fire('session_start');
  assert.equal(await fire('before_agent_start', { messageType: 'user' }), undefined);
});

test('o aviso conta os arquivos que ficaram de fora', () => {
  const c = { pasta: 'E:\\p\\.estudio\\copias\\ab', projeto: 'E:\\p', ramo: 'estudio/ab', base: 'main', baseSha: 'abcdef1234' };
  assert.match(copyNotice(c, 2), /2 uncommitted changed files that are not in this copy/);
  assert.doesNotMatch(copyNotice(c, 0), /uncommitted/);
});

test('o preload só aceita uma cópia dentro da pasta do projeto', t => {
  const { dir } = repo(t);
  const inner = path.join(dir, '.estudio', 'copias', 'ab12cd34');
  fs.mkdirSync(inner, { recursive: true });
  const raw = p => JSON.stringify({ pasta: p, ramo: 'estudio/ab12cd34', base: 'main', baseSha: 'abc' });
  assert.equal(copyInfo(raw(inner), dir).ramo, 'estudio/ab12cd34');
  assert.equal(copyInfo(raw(dir), dir), undefined, 'a própria pasta do projeto não é cópia');
  assert.equal(copyInfo(raw(os.tmpdir()), dir), undefined);
  assert.equal(copyInfo('{quebrado', dir), undefined);
  assert.equal(copyInfo(undefined, dir), undefined);
});
