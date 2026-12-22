'use strict';
// NODE_OPTIONS é herdado inclusive pelo codegraph, npm e servidores stdio. Só o bin do Pi lê a política.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isMainThread } = require('node:worker_threads');
const { fileURLToPath } = require('node:url');

const BRIDGE = path.join(__dirname, 'bridge.js');
// A ponte usa partes internas do Pi (dist/extensions/mcp, config.js): só a versão conferida carrega.
const PI_VERSION = '1.10.0';
const real = fs.realpathSync.native;
const same = (a, b) => path.relative(a, b) === '';
const inside = (root, file) => {
  const rel = path.relative(root, file);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
};
function inProject(folder, cwd) {
  try { return path.isAbsolute(cwd) && same(folder, real(folder)) && inside(folder, real(cwd)); }
  catch { return false; }
}

// Pastas extras ou Computador todo, escolhidos no painel. Só consultado quando o Pi nasce fora da pasta do projeto.
function covered(storeDir, folder, cwd) {
  try {
    const store = require('./store.cjs');
    const scope = store.withStore(storeDir, false, db => store.folders(db, folder));
    if (scope.everywhere) return path.isAbsolute(cwd);
    const here = real(cwd);
    return scope.extra.some(dir => { try { return inside(real(dir), here); } catch { return false; } });
  } catch { return false; }
}

function piPackage(entry) {
  try {
    const file = real(entry);
    for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
      const json = path.join(dir, 'package.json');
      const st = fs.statSync(json, { throwIfNoEntry: false });
      if (st?.isFile() && st.size < 256 * 1024) {
        const { name, bin, version } = JSON.parse(fs.readFileSync(json, 'utf8'));
        const target = typeof bin === 'string' ? bin : bin?.pi;
        if (name && name !== '@earendil-works/pi-coding-agent') return;
        if (name && typeof target === 'string' && !path.isAbsolute(target) && fs.existsSync(path.join(dir, target)) &&
            same(file, real(path.join(dir, target)))) return { dir, version };
      }
      if (dir === path.dirname(dir) || path.basename(dir) === 'node_modules') break;
    }
  } catch { /* Outro entry point, não um motivo para abortar um processo Node. */ }
}

function isBaseSkill(value, base) {
  try {
    const file = value.startsWith('file://') ? fileURLToPath(value) : /^~[/\\]/.test(value) ? path.join(os.homedir(), value.slice(2)) : value;
    const resolved = path.resolve(file);
    return same(base, resolved) || (!/^[/\\]{2}/.test(resolved) && same(real(base), real(resolved)));
  } catch { return false; }
}

const COMMANDS = new Set(['install', 'remove', 'uninstall', 'update', 'list', 'config', 'auth', 'mcp']);
const PAIRS = new Set(['--provider', '--model', '--api-key', '--system-prompt', '--append-system-prompt',
  '--session', '--session-id', '--session-dir', '--fork', '--name', '-n', '--models', '--tools', '-t', '--exclude-tools', '-xt',
  '--thinking', '--export', '--prompt-template', '--theme', '--mode', '--tui-mode', '--use-theme', '--extension', '-e', '--skill']);
function invocation(args, base, inheritedNoMcp = false) {
  // Pi extrai --agent-dir ANTES do parser, até entre uma opção e seu valor. Use os índices
  // para interpretar os mesmos tokens sem reordenar nenhuma instrução do lançador.
  const indices = [], removed = new Set(), extensions = new Set();
  let literal = false;
  for (let i = 0; i < args.length; i++) {
    if (!literal && args[i] === '--agent-dir') { if (!args[++i]) return; continue; }
    literal ||= args[i] === '--'; indices.push(i);
  }
  if (COMMANDS.has(args[indices[0]])) return;
  let noSkills = false, noExtensions = false, explicitMcp = false, noMcp = false, print = false, mode, exported;
  // O estudio.cmd troca o builtin:mcp por esta extensão (servidores sob demanda), que a ponte substitui do mesmo jeito.
  const terminalMcp = path.join(path.dirname(base), 'extensions', 'mcp-sob-demanda', 'index.ts');
  for (let i = 0; i < indices.length; i++) {
    const index = indices[i], arg = args[index];
    if (arg === '--') break;
    if (['--help', '-h', '--version', '-v', '--list-models'].includes(arg)) return;
    if (PAIRS.has(arg) && i + 1 < indices.length) {
      const valueIndex = indices[++i], value = args[valueIndex];
      if (arg === '--export') exported = value;
      if (arg === '--mode') mode = value;
      const extension = arg === '-e' || arg === '--extension';
      const mcpExtension = extension && (value === 'builtin:mcp' || same(terminalMcp, path.resolve(value)));
      if (mcpExtension) explicitMcp = true;
      if ((arg === '--skill' && isBaseSkill(value, base)) || (extension && (mcpExtension || same(BRIDGE, path.resolve(value))))) {
        removed.add(index); removed.add(valueIndex);
      } else if (extension) extensions.add(value);
      continue;
    }
    noExtensions ||= arg === '--no-extensions' || arg === '-ne';
    noSkills ||= arg === '--no-skills' || arg === '-ns';
    noMcp ||= arg === '--no-mcp';
    print ||= arg === '--print' || arg === '-p';
  }
  if (exported) return;
  const mcp = !inheritedNoMcp && !noMcp && (!noExtensions || explicitMcp);
  const added = [];
  if (!noSkills) added.push('--no-skills');
  // Mesmo se o arquivo da extensão estiver danificado, o CLI nunca cai no leitor MCP irrestrito.
  if (!noMcp) added.push('--no-mcp');
  if (mcp && noExtensions) {
    for (const e of ['builtin:codemode', 'builtin:tool-search']) if (!extensions.has(e)) added.push('-e', e);
  }
  // O chat do Desktop (docs/CHAT.md) é o Pi em --mode rpc: também uma conversa interativa.
  return { args: [...added, '-e', BRIDGE, ...args.filter((_, i) => !removed.has(i))], mcp, tui: !print && (!mode || mode === 'text'),
    rpc: !print && mode === 'rpc' };
}

// O token pertence ao processo principal, não ao ambiente dos MCPs, workers ou subagentes.
// O contador fica no preload: /reload substitui a extensão, mas não reinicia esta sequência.
// No chat (RPC) a saída padrão é o protocolo: os relatórios vão pela saída de erro, que o Desktop lê.
function reporter(token, rpc = false) {
  if (!/^[a-f0-9]{64}$/.test(token || '') || (!rpc && (!process.stdin.isTTY || !process.stdout.isTTY))) return;
  const out = rpc ? process.stderr : process.stdout;
  const { createHash } = require('node:crypto');
  let seq = 0;
  return (revision, trusted) => {
    if (typeof trusted !== 'boolean' || !(revision === null ? !trusted : Number.isSafeInteger(revision) && revision >= 0)) return;
    const body = `${process.pid};${++seq};${revision ?? '-'};${trusted ? 1 : 0}`;
    const mac = createHash('sha256').update(`${body}:${token}`).digest('hex');
    out.write(`\x1b]7581;${body};${mac}\x07`);
  };
}

function copyInfo(raw, folder) {
  try {
    const c = JSON.parse(raw || 'null');
    if (!c || typeof c.pasta !== 'string' || !path.isAbsolute(c.pasta) || typeof c.ramo !== 'string') return;
    // Só uma cópia dentro da pasta do projeto, que é onde o Desktop as cria.
    if (!inside(folder, real(c.pasta)) || same(folder, real(c.pasta))) return;
    return Object.freeze({ pasta: real(c.pasta), projeto: folder, ramo: c.ramo, base: String(c.base ?? ''), baseSha: String(c.baseSha ?? '') });
  } catch { /* Sem cópia válida, a aba segue como uma conversa comum. */ }
}

function activate() {
  const token = process.env.ESTUDIO_ADDON_ACK_TOKEN;
  delete process.env.ESTUDIO_ADDON_ACK_TOKEN; // inclusive no codegraph executado antes do Pi
  const { ESTUDIO_ADDON_STORE: storeDir, ESTUDIO_ADDON_PROJECT: project } = process.env;
  if ((!storeDir && !project) || !isMainThread || process.release.name !== 'node' || !process.argv[1] ||
      process.execArgv.some(a => /^(?:-[epic]+(?:$|=)|--(?:eval|print|check|test|interactive)(?:$|=))/.test(a))) return;
  const pkg = piPackage(process.argv[1]);
  if (!pkg) return;
  const call = invocation(process.argv.slice(2), path.join(os.homedir(), '.pi-estudio', 'skills'), process.env.ESTUDIO_ADDON_NO_MCP === '1');
  if (!call) return;
  let folder;
  try {
    if (path.isAbsolute(project) && path.isAbsolute(storeDir)) folder = real(project);
  } catch { /* Escopo incompleto ou pasta removida. */ }
  const here = process.cwd(), home = folder && inProject(folder, here);
  const outside = folder && !home && covered(storeDir, folder, here);
  if (pkg.version !== PI_VERSION || !folder || !(home || outside) || !fs.existsSync(BRIDGE)) {
    // O agente lê esta linha no resultado do subagente: ela precisa dizer o que fazer, não só que falhou.
    const away = pkg.version === PI_VERSION && folder && !home && fs.existsSync(BRIDGE);
    process.stderr.write(away
      ? `Estúdio: a pasta ${here} está fora das pastas deste projeto (${folder}), então o Pi não inicia nela. ` +
        'Não tente de novo nessa pasta: chame a ferramenta add_project_folder com ela, que pergunta ao usuário e, com o sim, a inclui no projeto.\n'
      : `Estúdio: não foi possível iniciar o Pi ${PI_VERSION} no escopo deste projeto.\n`);
    process.exit(2);
  }
  if (!call.mcp) process.env.ESTUDIO_ADDON_NO_MCP = '1';
  const parentDeniedTrust = process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED === '1';
  // Nem uma extensão que falhe ao carregar pode passar confiança positiva para um filho.
  process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED = '1';
  process.argv.splice(2, process.argv.length - 2, ...call.args);
  // Conversa numa cópia (docs/COPIAS.md): o Desktop abre o Pi na cópia, dentro da pasta do projeto,
  // e ela conta como a conversa principal da aba. Os complementos continuam sendo os do projeto.
  const copy = copyInfo(process.env.ESTUDIO_COPIA, folder);
  const workdir = copy?.pasta ?? folder;
  const main = (call.tui || call.rpc) && same(real(workdir), real(here));
  const reportAddons = main ? reporter(token, call.rpc) : undefined;
  const mode = call.rpc ? 'rpc' : 'tui';
  return Object.freeze({ storeDir, folder, workdir, copy: main ? copy : undefined, outside: outside ? real(here) : undefined, main, mode, packageDir: pkg.dir, mcp: call.mcp, parentDeniedTrust, reportAddons,
    openPlan: reportAddons ? require('./trail.cjs').planReporter(token, call.rpc ? text => process.stderr.write(text) : undefined) : undefined });
}

module.exports = { PI_VERSION, piPackage, invocation, inProject, copyInfo, scope: activate() };
