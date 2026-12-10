'use strict';

// A CLI npm só recebe um lock já resolvido e tarballs verificados, em modo offline.
// Não há proxy/servidor local, npm do PATH, cache compartilhado ou execução de código do pacote.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');

const REG = 'https://registry.npmjs.org/';
const MiB = 1024 * 1024;
const errors = {
  20: 'É necessário Node.js com a distribuição completa do npm 10 ou 11 ao lado do Node. Confira a instalação do Node.js.',
  21: 'O registro npm público não respondeu com os metadados/arquivos esperados. Confira a rede e a versão publicada.',
  22: 'A árvore npm excedeu o limite de pacotes, arquivos ou bytes. Escolha um pacote menor ou o transporte HTTP.',
  23: 'A publicação usa uma origem, dependência ou layout não suportado. Escolha uma versão com dependências semver do registro npm público, sem Git, links, bundles ou shrinkwrap.',
  24: 'A publicação requer scripts de instalação ou compilação nativa. Escolha uma versão já compilada, sem esses scripts, ou o transporte HTTP.',
  25: 'A integridade SHA-512, a identidade ou as dependências do arquivo npm não conferem. Escolha outra publicação.',
  26: 'Não foi possível resolver ou instalar todas as dependências offline. Confira a versão do Node.js, a plataforma e a compatibilidade do pacote.',
  27: 'Instalação npm cancelada ou tempo esgotado. Nada foi publicado.',
};
const failure = code => Object.assign(require('./public-error.cjs')(errors[code]), { status: code });
const reject = code => { throw failure(code); };
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const nameOK = s => typeof s === 'string' && s.length <= 214 && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(s)
  && s.split('/').every(p => !p.endsWith('.') && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p) && !['node_modules', 'favicon.ico', 'constructor', 'prototype', '__proto__'].includes(p));
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function toolchain() {
  try {
    const node = fs.realpathSync.native(process.execPath), dir = path.dirname(node);
    if (!path.isAbsolute(node) || !/^node(?:\.exe)?$/i.test(path.basename(node))) reject(20);
    // Distribuição oficial Windows / distribuição oficial POSIX. Nunca procure em cwd, PATH ou npm_execpath.
    const root = process.platform === 'win32' ? path.join(dir, 'node_modules/npm') : path.resolve(dir, '../lib/node_modules/npm');
    const cli = path.join(root, 'bin/npm-cli.js');
    if (fs.realpathSync.native(cli) !== cli || !fs.lstatSync(cli).isFile()) reject(20);
    const meta = readJSON(path.join(root, 'package.json'));
    if (meta.name === 'npm' && /^(10|11)\./.test(meta.version)) return { node, cli, root };
  } catch { /* nunca encaminhe caminhos do sistema ou mensagens do npm */ }
  reject(20);
}

function runtime(root) {
  try {
    return ['@npmcli/arborist', 'semver', 'npm-package-arg', 'cacache', 'tar'].map(name => {
      const dir = path.join(root, 'node_modules', name);
      if (fs.realpathSync.native(dir) !== dir) reject(20);
      return require(dir);
    });
  } catch { reject(20); }
}

// Só estes campos podem criar arestas no resolvedor. Scripts de desenvolvimento/prepare
// de um tarball já publicado não são scripts de instalação; dependências dev não entram.
function edges(meta, npa) {
  if (!obj(meta)) reject(23);
  if (meta.hasInstallScript || meta.gypfile || ['preinstall', 'install', 'postinstall'].some(k => meta.scripts?.[k])) reject(24);
  if (meta._hasShrinkwrap || meta.hasShrinkwrap || [meta.bundledDependencies, meta.bundleDependencies].some(x => x && !(Array.isArray(x) && !x.length))) reject(23);
  const result = {};
  for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    if (meta[key] === undefined) continue;
    if (!obj(meta[key]) || Object.keys(meta[key]).length > 256) reject(23);
    const entries = Object.entries(meta[key]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    for (const [name, spec] of entries) {
      if (!nameOK(name) || typeof spec !== 'string' || spec.length > 256) reject(23);
      let parsed;
      try { parsed = npa.resolve(name, spec); } catch { reject(23); }
      if (!parsed.registry || !['version', 'range'].includes(parsed.type)) reject(23);
    }
    const effective = key === 'dependencies' ? entries.filter(([name]) => !Object.hasOwn(meta.optionalDependencies || {}, name)) : entries;
    if (effective.length) result[key] = Object.fromEntries(effective);
  }
  const optional = Object.keys(result.peerDependencies || {}).filter(k => meta.peerDependenciesMeta?.[k]?.optional === true);
  if (optional.length) result.peerDependenciesMeta = Object.fromEntries(optional.map(k => [k, { optional: true }]));
  return result;
}

function requirements(meta, semver) {
  const result = {};
  for (const k of ['os', 'cpu', 'libc']) if (meta[k] !== undefined) {
    const values = [].concat(meta[k]);
    if (values.length > 64 || !values.every(x => typeof x === 'string' && /^!?[a-z\d_-]{1,32}$/i.test(x))) reject(26);
    result[k] = values;
  }
  for (const k of ['node', 'npm']) if (meta.engines?.[k] !== undefined) {
    const range = meta.engines[k];
    if (typeof range !== 'string' || range.length > 256 || semver.validRange(range) === null) reject(26);
    (result.engines ??= {})[k] = range;
  }
  return result;
}

function budget() {
  let network = 0, expanded = 0, files = 0;
  return {
    async get(url, accept, limit) {
      // As duas URLs possíveis são construídas localmente; nenhum dist.tarball é seguido como URL livre.
      try {
        const res = await fetch(url, { headers: { Accept: accept }, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15000) });
        if (res.status !== 200 || res.redirected || !res.body) { await res.body?.cancel(); reject(21); }
        const cap = Math.min(limit, 128 * MiB - network);
        if (!res.headers.has('content-encoding') && Number(res.headers.get('content-length')) > cap) { await res.body.cancel(); reject(22); }
        const chunks = []; let size = 0;
        for await (const chunk of res.body) {
          size += chunk.length; network += chunk.length;
          if (size > limit || network > 128 * MiB) reject(22);
          chunks.push(chunk);
        }
        return Buffer.concat(chunks, size);
      } catch (e) { reject(e.status === 22 ? 22 : 21); }
    },
    unpack(bytes, copies) {
      let tar;
      try { tar = gunzipSync(bytes, { maxOutputLength: Math.min(64 * MiB, Math.floor((256 * MiB - expanded) / copies)) }); }
      catch { reject(22); }
      expanded += tar.length * copies;
      return tar;
    },
    count(copies) { if ((files += copies) > 24000) reject(22); },
  };
}

// O resolvedor do próprio npm pede os metadados por nome, inclusive para peers. Fornecê-los
// pelo cache de packuments mantém a semântica do npm sem dar acesso à rede ao resolvedor.
function registry(semver, npa, limits) {
  const cache = new Map(), records = new Map();
  async function load(name) {
    const url = REG + name.replace('/', '%2f');
    let doc;
    try { doc = JSON.parse(await limits.get(url, 'application/vnd.npm.install-v1+json', 12 * MiB)); }
    catch (e) { reject(e.status || 21); }
    if (doc?.name !== name || !obj(doc.versions)) reject(21);
    const entries = Object.entries(doc.versions), versions = Object.create(null);
    if (entries.length > 12000 || records.size + entries.length > 64000) reject(22);
    for (const [version, m] of entries) {
      if (version.length > 100 || !semver.valid(version) || !/^[\w.+-]+$/.test(version)) continue;
      const tarball = `${REG}${name}/-/${path.posix.basename(name)}-${version}.tgz`;
      const safe = { name, version, dist: { tarball } };
      // Preserve a seleção semver normal. Uma versão antiga incompatível não veta uma versão boa;
      // uma versão selecionada incompatível fica inerte e veta o lock inteiro ANTES do download.
      let problem = 0;
      try {
        if (m?.name !== name || m.version !== version || m.dist?.tarball !== tarball) reject(23);
        if (typeof m.dist.integrity !== 'string' || !/^sha512-[A-Za-z\d+/]{86}==$/.test(m.dist.integrity)) reject(25);
        safe.dist.integrity = m.dist.integrity;
        Object.assign(safe, requirements(m, semver), edges(m, npa));
      } catch (e) { problem = e.status || 23; }
      if (m?.deprecated) safe.deprecated = 'deprecated'; // não repasse texto livre do registro para o lock/logs
      versions[version] = safe;
      records.set(`${name}@${version}`, { problem, safe });
    }
    const latest = doc['dist-tags']?.latest;
    return { name, versions, 'dist-tags': typeof latest === 'string' && Object.hasOwn(versions, latest) ? { latest } : {} };
  }
  return { records, packumentCache: {
    has: () => true,
    get(key) {
      const m = /^(?:full|corgi):https:\/\/registry\.npmjs\.org\/([^/?#]+)$/.exec(key);
      const name = m && m[1].replace(/%2f/i, '/');
      if (!nameOK(name)) reject(23);
      if (!cache.has(name)) { if (cache.size >= 256) reject(22); cache.set(name, load(name)); }
      return cache.get(name);
    },
  } };
}

// Conferir o tar real também: metadados abreviados nem sempre anunciam scripts/binding.gyp.
// A extração só será feita pelo npm, offline, depois de conferir todos os pacotes e o orçamento.
async function inspectTar(tar, bytes, limits, copies, meta, semver, npa) {
  let manifest, issue = 0, top;
  const paths = new Set();
  const parser = tar.t({ strict: true, onentry(entry) {
    limits.count(copies);
    const parts = entry.path.replace(/^\.\//, '').replace(/\/$/, '').split('/');
    const key = parts.join('/').toLowerCase();
    if (!['File', 'OldFile', 'Directory'].includes(entry.type) || key.length > 1024 || parts.length > 48 || paths.has(key) ||
        parts.some(p => !p || p.length > 255 || p.normalize('NFKC') !== p || /[\\:"<>|?*~\p{Cc}\p{Cf}\p{Cs}]|[ .]$/u.test(p) ||
          /^(?:con|prn|aux|nul|conin\$|conout\$|clock\$|com\d|lpt\d)(?:\.|$)/i.test(p) || ['.git', 'node_modules'].includes(p.toLowerCase()))) issue = 23;
    paths.add(key);
    top ??= parts[0];
    if (parts[0] !== top || (parts.length === 1 && entry.type !== 'Directory')) issue = 23;
    if (parts.length === 2 && parts[1].toLowerCase() === 'binding.gyp') issue = 24;
    if (parts.length === 2 && parts[1].toLowerCase() === 'npm-shrinkwrap.json') issue = 23;
    if (parts.length === 2 && parts[1] === 'package.json') {
      if (entry.type !== 'File' || entry.size > 512 * 1024) { issue = 25; return; }
      const chunks = [];
      entry.on('data', c => chunks.push(c));
      entry.on('end', () => { try { manifest = JSON.parse(Buffer.concat(chunks)); } catch { issue = 25; } });
    }
  } });
  await new Promise((resolve, rejectTar) => { parser.once('error', rejectTar).once('end', resolve); parser.end(bytes); });
  if (issue) reject(issue);
  if (manifest?.name !== meta.name || manifest.version !== meta.version ||
      JSON.stringify(edges(manifest, npa)) !== JSON.stringify(edges(meta, npa)) ||
      JSON.stringify(requirements(manifest, semver)) !== JSON.stringify(requirements(meta, semver))) reject(25);
}

async function prepare(item, work) {
  const { root } = toolchain(), [Arborist, semver, npa, cacache, tar] = runtime(root);
  const limits = budget(), { records, packumentCache } = registry(semver, npa, limits);
  const spec = readJSON(path.join(item, 'package.json')), deps = Object.entries(spec.dependencies);
  if (spec.private !== true || Object.keys(spec).length !== 2 || deps.length !== 1 || !nameOK(deps[0][0]) || !semver.valid(deps[0][1])) reject(23);
  const cache = path.join(work, 'cache/_cacache');
  const tree = await new Arborist({ path: item, registry: REG, cache, packumentCache, lockfileVersion: 3,
    offline: true, packageLockOnly: true, binLinks: false, ignoreScripts: true, global: false, audit: false,
    workspacesEnabled: false, engineStrict: true, allowGit: 'none', allowFile: 'none', allowDirectory: 'none', allowRemote: 'none',
  }).buildIdealTree();
  const lock = tree.meta.toJSON(), selected = new Map(), locations = Object.entries(lock.packages);
  if (locations.length > 385) reject(22);
  if (lock.packages[`node_modules/${deps[0][0]}`]?.version !== deps[0][1]) reject(25);
  for (const [location, pkg] of locations) {
    if (!location) continue;
    const chain = location.split(/(?:^|\/)node_modules\//), name = chain.at(-1);
    if (chain.shift() !== '' || chain.length > 32 || !chain.every(nameOK) || (pkg.name && pkg.name !== name) || pkg.link || pkg.inBundle || pkg.hasShrinkwrap) reject(23);
    const record = records.get(`${name}@${pkg.version}`);
    if (record?.problem) reject(record.problem);
    if (!record || record.safe.dist.tarball !== pkg.resolved || record.safe.dist.integrity !== pkg.integrity) reject(25);
    selected.set(record.safe, (selected.get(record.safe) || 0) + 1);
  }
  for (const [m, copies] of selected) {
    const bytes = await limits.get(m.dist.tarball, 'application/octet-stream', 32 * MiB);
    if ('sha512-' + createHash('sha512').update(bytes).digest('base64') !== m.dist.integrity) reject(25);
    await inspectTar(tar, limits.unpack(bytes, copies), limits, copies, m, semver, npa);
    await cacache.put(cache, m.dist.tarball, bytes, { integrity: m.dist.integrity });
  }
  fs.writeFileSync(path.join(item, 'package-lock.json'), JSON.stringify(lock, null, 2), { flag: 'wx', mode: 0o600 });
}

async function install(item, signal) {
  const tools = toolchain();
  signal = signal ? AbortSignal.any([signal, AbortSignal.timeout(150000)]) : AbortSignal.timeout(150000);
  if (signal.aborted) reject(27);
  let work;
  try {
    work = fs.mkdtempSync(path.join(item, '.npm-work-'));
    for (const file of ['user.npmrc', 'global.npmrc']) fs.writeFileSync(path.join(work, file), '', { mode: 0o600, flag: 'wx' });
    const env = { HOME: work, USERPROFILE: work, APPDATA: work, LOCALAPPDATA: work, TEMP: work, TMP: work, TMPDIR: work,
      PATH: path.join(work, 'no-executables'), NPM_CONFIG_USERCONFIG: path.join(work, 'user.npmrc'), NPM_CONFIG_GLOBALCONFIG: path.join(work, 'global.npmrc'),
      ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}) };
    const run = (args, resolver) => new Promise((resolve, rejectRun) => {
      if (signal.aborted) return rejectRun(failure(27));
      const child = spawn(tools.node, args, { cwd: item, env, shell: false, windowsHide: true, stdio: 'ignore' });
      const stop = () => child.kill('SIGKILL');
      signal.addEventListener('abort', stop, { once: true });
      child.once('error', () => {}); // close também ocorre em erro de spawn; só limpe depois da saída
      child.once('close', code => {
        signal.removeEventListener('abort', stop);
        if (signal.aborted) rejectRun(failure(27));
        else if (code === 0) resolve();
        else rejectRun(failure(resolver && Object.hasOwn(errors, code) ? code : 26));
      });
    });
    await run([__filename, work], true);
    await run([tools.cli, 'ci', '--offline', '--ignore-scripts', '--no-bin-links', '--no-global', '--no-audit', '--no-fund', '--no-update-notifier',
      '--workspaces=false', '--engine-strict', '--omit=dev', '--logs-max=0', '--loglevel=silent', '--registry', REG, '--prefix', item, '--cache', path.join(work, 'cache'), '--git', path.join(work, 'no-git')], false);
  } catch (e) { reject(Object.hasOwn(errors, e.status) ? e.status : 26); }
  finally {
    try { if (work) fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 }); }
    catch { reject(26); }
  }
}

if (require.main === module) {
  setTimeout(() => process.exit(27), 150000).unref(); // inclusive se o processo pai desaparecer
  prepare(process.cwd(), process.argv[2]).then(() => process.exit(0), e => process.exit(Object.hasOwn(errors, e.status) ? e.status : 26));
}
module.exports = { install, prepare };
