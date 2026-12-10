'use strict';

// Prévia anônima no GitHub. Só a instalação explícita de stdio também consulta o registro npm.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const MiB = 1024 * 1024;
const LIMIT = { requests: 180, bytes: 40 * MiB, file: 8 * MiB, doc: 192 * 1024, tree: 5 * MiB,
  nodes: 12000, manifests: 64, choices: 192, files: 160, bundle: 24 * MiB, npmItems: 4, ms: 90000 };
const SHA = /^[a-f\d]{40}$/i;
const SKILL = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PKG = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const COMMON = new Set(['.mcp.json', 'mcp.json', 'servers.json', 'claude_desktop_config.json']);
const BATCH = /^github-(\d{8})$/;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const hint = require('./public-error.cjs');
const fail = message => { throw hint(message); };
class Unsupported extends Error {}
const unsupported = message => { throw new Unsupported(message); };
const credential = /(?:gh[pousr]_|github_pat_|sk-proj-|xox[baprs]-)[a-z\d_-]{8,}|AKIA[A-Z0-9]{16}|eyJ[\w-]{10,}\.eyJ[\w-]+\.|-----BEGIN [^\n]*PRIVATE KEY|\bBearer\s+[a-z\d._~-]{12,}/i;
const cleanText = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max &&
  !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(s) && !credential.test(s) && s === s.trim();
const fileName = p => path.posix.basename(p);
const fold = p => p.normalize('NFKC').toUpperCase();
const gitHash = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

function safePart(s) {
  const n = typeof s === 'string' && s.normalize('NFKC');
  return n && n === s && s.length <= 180 && !credential.test(s) && !/[\\/:"<>|?*~\p{Cc}\p{Cf}\p{Cs}]/u.test(s) &&
    !/[ .]$/.test(s) && !/^\.git$/i.test(s) &&
    !/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|COM\d|LPT\d) *(?:\.|$)/i.test(n);
}
function validPath(p) {
  return typeof p === 'string' && p.length <= 768 && p.split('/').length <= 36 && p.split('/').every(safePart);
}
function validRepo(s) {
  return typeof s === 'string' && /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/[a-z\d._-]{1,100}$/i.test(s) && safePart(s.split('/')[1]);
}
function validRef(s) {
  return typeof s === 'string' && s.length <= 200 && s.split('/').every(p => /^[a-z\d_-][a-z\d._-]*$/i.test(p) && !p.endsWith('.') && !p.endsWith('.lock')) && !s.includes('..');
}
function location(url, revision) {
  const hint = 'Use https://github.com/dono/repo ou /tree/ref/pasta, sem credenciais, consulta ou caminhos relativos.';
  // Não deixe URL normalizar /../ ou %2e%2e antes da validação.
  if (typeof url !== 'string' || url.length > 1600 || /[\\?#\s\p{Cc}]/u.test(url)) fail(hint);
  const m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)(?:\/tree\/([^/]+)(?:\/(.+?))?)?\/?$/i.exec(url);
  if (!m) fail(hint);
  const repo = `${m[1]}/${m[2].replace(/\.git$/i, '')}`.toLowerCase();
  const decode = s => { try { return decodeURIComponent(s); } catch { fail(hint); } };
  const ref = m[3] && decode(m[3]);
  const parts = m[4] ? m[4].split('/').map(decode) : [];
  const scope = parts.join('/');
  if (!validRepo(repo) || (ref && !validRef(ref)) || (parts.length && (!parts.every(safePart) || !validPath(scope)))) fail(hint);
  if (revision !== undefined && !validRef(revision)) fail('Revisão Git inválida.');
  if (ref && SHA.test(ref) && revision !== undefined && revision.toLowerCase() !== ref.toLowerCase()) fail('A revisão difere do commit fixo da URL.');
  return { repo, scope, ref: revision ?? ref ?? 'HEAD' };
}

const operation = (signal, ms) => signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
const checkTime = signal => { if (signal.aborted) fail('Operação cancelada ou tempo esgotado. Nada foi publicado.'); };
function client(signal) {
  let requests = 0, total = 0;
  const deadline = Date.now() + LIMIT.ms;
  return async (url, limit, accept) => {
    checkTime(signal);
    if (++requests > LIMIT.requests || Date.now() >= deadline) fail('Limite de consultas ou tempo excedido. Escolha uma subpasta do repositório.');
    let res;
    try {
      res = await fetch(url, { redirect: 'error', credentials: 'omit', headers: { Accept: accept },
        signal: operation(signal, Math.max(1, Math.min(12000, deadline - Date.now()))) });
    } catch { checkTime(signal); fail('Falha de rede, redirecionamento ou tempo esgotado ao consultar o GitHub.'); }
    const cap = Math.min(limit, LIMIT.bytes - total);
    const declared = res.headers.has('content-encoding') ? 0 : Number(res.headers.get('content-length'));
    if (res.status !== 200 || res.redirected || declared > cap) {
      await res.body?.cancel().catch(() => {});
      if (res.status === 403 || res.status === 429) fail('GitHub recusou a consulta anônima (permissão ou limite de requisições).');
      if (res.status === 404) fail('Repositório, revisão ou arquivo público não encontrado. Para refs com barras, escreva a barra da ref como %2F.');
      if (res.status !== 200 || res.redirected) fail(`Resposta inesperada do GitHub (HTTP ${res.status}).`);
      fail('Conteúdo do GitHub excede o limite de tamanho.');
    }
    let size = 0;
    const chunks = [];
    if (!res.body) fail('Resposta do GitHub sem conteúdo.');
    try {
      for await (const chunk of res.body) {
        size += chunk.length;
        if (size > cap) break;
        chunks.push(chunk);
      }
    } catch { checkTime(signal); fail('Falha de rede durante a leitura da resposta do GitHub.'); }
    if (size > cap) fail('Conteúdo do GitHub excede o limite de tamanho.');
    total += size;
    return Buffer.concat(chunks, size);
  };
}
function text(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { unsupported('O manifesto precisa ser texto UTF-8.'); }
}
function json(bytes) {
  const source = text(bytes);
  let value;
  try { value = JSON.parse(source); } catch { unsupported('JSON inválido.'); }
  // JSON.parse só preserva a última chave; não aceite duas interpretações da mesma definição.
  const maps = [];
  for (const m of source.matchAll(/[{}]|"(?:[^"\\]|\\.)*"(\s*:)?/gs)) {
    if (m[0] === '{') maps.push(new Set());
    else if (m[0] === '}') maps.pop();
    else if (m[1]) {
      const key = fold(JSON.parse(m[0].slice(0, -m[1].length))), keys = maps.at(-1);
      if (keys.has(key)) unsupported('JSON com chave duplicada ou colisão de maiúsculas/minúsculas.');
      keys.add(key);
    }
  }
  return value;
}

function treeNodes(doc, recursive) {
  if (!object(doc) || !Array.isArray(doc.tree) || doc.truncated !== false || doc.tree.length > LIMIT.nodes) fail('Árvore incompleta ou grande demais. Use o link /tree/ref de uma subpasta menor.');
  const names = new Map(), explicit = new Set();
  return doc.tree.map(n => {
    if (!object(n) || !validPath(n.path) || (!recursive && n.path.includes('/')) || typeof n.sha !== 'string' || !SHA.test(n.sha)) fail('Caminho ou metadados Git inseguros na árvore.');
    const type = n.type === 'tree' && n.mode === '040000' ? 'dir' :
      n.type === 'blob' && ['100644', '100755'].includes(n.mode) ? 'file' : 'blocked';
    if (type === 'file' && (!Number.isSafeInteger(n.size) || n.size < 0)) fail('Tamanho de blob inválido.');
    const parts = n.path.split('/');
    let name = '';
    for (let i = 0; i < parts.length; i++) {
      name += (i ? '/' : '') + parts[i];
      const key = fold(name), kind = i === parts.length - 1 ? type : 'dir', other = names.get(key);
      if (other && (other.name !== name || other.kind !== kind)) fail('Colisão de caminhos (maiúsculas/minúsculas ou arquivo/pasta).');
      names.set(key, { name, kind });
    }
    if (explicit.has(n.path)) fail('Caminho duplicado na árvore Git.');
    explicit.add(n.path);
    return { path: n.path, type, sha: n.sha.toLowerCase(), size: n.size, executable: n.mode === '100755' };
  });
}
async function snapshot(url, requested, signal) {
  const { repo, ref, scope } = location(url, requested), get = client(signal);
  const api = `https://api.github.com/repos/${repo}`;
  // Caches públicos podem devolver a representação JSON apesar de Accept: sha. Limite o diff
  // a um arquivo e confira o conteúdo, nunca só o Content-Type ou o SHA fornecido pela URL.
  const body = (await get(`${api}/commits/${encodeURIComponent(ref)}?per_page=1`, MiB, 'application/vnd.github.sha')).toString().trim();
  let confirmed = body;
  if (body.startsWith('{')) { try { confirmed = JSON.parse(body)?.sha; } catch { confirmed = null; } }
  const revision = typeof confirmed === 'string' && confirmed.toLowerCase();
  if (!revision || !SHA.test(revision) || (SHA.test(ref) && revision !== ref.toLowerCase())) fail('GitHub não confirmou o SHA exato solicitado.');
  const tree = async (sha, recursive) => treeNodes(json(await get(`${api}/git/trees/${sha}${recursive ? '?recursive=1' : ''}`, LIMIT.tree, 'application/vnd.github+json')), recursive);
  let root = revision;
  for (const part of scope ? scope.split('/') : []) {
    const dir = (await tree(root, false)).find(n => n.path === part);
    if (dir?.type !== 'dir') fail('A subpasta indicada não existe neste commit ou não é uma pasta comum (sem links).');
    root = dir.sha;
  }
  const nodes = await tree(root, true);
  if (scope) for (const n of nodes) {
    n.path = `${scope}/${n.path}`;
    if (!validPath(n.path)) fail('Caminho de arquivo grande demais.');
  }
  const cache = new Map();
  async function blob(n, cap) {
    if (n.type !== 'file' || n.size > cap) fail('Link, submódulo ou arquivo acima do limite de tamanho.');
    if (!cache.has(n.sha)) {
      const raw = `https://raw.githubusercontent.com/${repo}/${revision}/${n.path.split('/').map(encodeURIComponent).join('/')}`;
      const bytes = await get(raw, n.size, 'application/octet-stream');
      if (gitHash(bytes) !== n.sha || /^version https:\/\/git-lfs\.github\.com\/spec\/v1(?:\r?\n|$)/.test(bytes.toString('ascii', 0, 80))) fail('Blob diferente do Git ou ponteiro Git LFS; nada foi instalado.');
      cache.set(n.sha, bytes);
    }
    const bytes = cache.get(n.sha);
    if (bytes.length !== n.size) fail('Tamanho diferente do blob Git.');
    return bytes;
  }
  return { repo, revision, nodes, blob };
}

function skillMeta(bytes) {
  const header = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text(bytes));
  const bad = () => unsupported('SKILL.md requer name e description de texto no frontmatter --- (sem aliases ou chaves ambíguas).');
  if (!header || header[1].length > 32768) bad();
  const yaml = require('yaml');
  const doc = yaml.parseDocument(header[1], { schema: 'core', resolveKnownTags: false, logLevel: 'silent' });
  if (doc.errors.length || doc.warnings.length || !yaml.isMap(doc.contents)) bad();
  for (const { key } of doc.contents.items) {
    if (typeof key?.value === 'string' && /^(?:name|description)$/i.test(key.value) && key.value !== key.value.toLowerCase()) bad();
  }
  // Ler apenas os dois nós escalares; nunca converter a árvore ou expandir aliases.
  const scalar = key => { const node = doc.get(key, true); return yaml.isScalar(node) && typeof node.value === 'string' && node.value; };
  const name = scalar('name'), desc = scalar('description'), detail = desc && desc.replace(/\s+/gu, ' ').trim();
  if (!cleanText(name, 64) || !SKILL.test(name) || !safePart(name) || !cleanText(detail, 1024)) bad();
  return { name, detail };
}

function endpoint(s) {
  // URL literal, sem templates, consulta, fragmento, userinfo ou codificação que os oculte.
  if (!cleanText(s, 1000) || !/^https?:\/\/[\w.[\]:-]+(?:\/[\w./~-]*)?$/i.test(s) || /\/[a-f\d]{32,}(?:\/|$)/i.test(s) ||
      /(?:^|\/)(?:\.{1,2}|token|api[-_]?key|password|secret)(?:\/|$)|(?:gh[pousr]_|github_pat_|sk-proj-)/i.test(s)) return false;
  try { const u = new URL(s); return Boolean(u.hostname) && !u.username && !u.password; } catch { return false; }
}
function npmSpec(pkg, version) {
  return cleanText(pkg, 214) && PKG.test(pkg) && pkg.split('/').every(safePart) &&
    !['node_modules', 'favicon.ico', '__proto__', 'constructor', 'prototype'].includes(fileName(pkg)) &&
    cleanText(version, 100) && VERSION.test(version);
}
function npmChoice(pkg, version) {
  if (!npmSpec(pkg, version)) unsupported('O pacote npm precisa de nome de registro e versão exata (ex.: @dono/pacote@1.2.3), não latest, intervalo nem URL.');
  return { kind: 'stdio', pkg, version, requirements: `Ao instalar, o Estúdio usa Node.js e npm para baixar ${pkg}@${version} e suas dependências do registro público npm em uma pasta privada, sem executar o MCP ou scripts de instalação. O SHA fixa o manifesto GitHub, não o pacote npm: confie nas duas origens.` };
}
function remoteChoice(url) {
  if (!endpoint(url)) unsupported('O MCP HTTP precisa de URL http(s) literal, sem tokens, credenciais, parâmetros ou variáveis.');
  return { kind: 'http', url };
}
function optionalInputs(list, label, pattern) {
  if (list === undefined) return '';
  if (!Array.isArray(list) || list.length > 20) unsupported(`${label}: configuração não suportada.`);
  const names = list.map(v => {
    if (!object(v) || !cleanText(v.name, 80) || !pattern.test(v.name) || v.isRequired !== false ||
        Object.hasOwn(v, 'value') || Object.hasOwn(v, 'default') || Object.hasOwn(v, 'variables')) {
      unsupported(`${label}: valor fixo, obrigatório ou sem indicação de opcional. Configure fora do importador; nenhuma credencial é copiada.`);
    }
    return v.name;
  });
  return names.length ? `${label} (opcionais, não configurados): ${names.join(', ')}.` : '';
}
function official(doc, add, reject) {
  if (!object(doc) || !cleanText(doc.name, 180)) unsupported('server.json sem o nome de um servidor do registro MCP.');
  const name = doc.title ?? doc.name;
  if (!cleanText(name, 180)) unsupported('Nome MCP inválido.');
  const description = cleanText(doc.description, 512) ? doc.description : '';
  for (const [key, list] of [['remotes', doc.remotes], ['packages', doc.packages]]) {
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.length > 32) unsupported(`Lista ${key} inválida ou grande demais.`);
    for (const [i, v] of list.entries()) {
      try {
        if (!object(v)) unsupported('Declaração de transporte MCP inválida.');
        let c, extra;
        if (key === 'remotes') {
          if (v.type !== 'streamable-http' || Object.keys(v).some(k => !['type', 'url', 'headers'].includes(k))) unsupported('Somente remotes streamable-http estáticos, sem opções extras de conexão ou autenticação, são importáveis.');
          c = remoteChoice(v.url);
          extra = optionalInputs(v.headers, 'Cabeçalhos', /^[A-Za-z0-9-]+$/);
        } else {
          if (v.registryType !== 'npm' || v.transport?.type !== 'stdio') unsupported('Pacote/binário externo: apenas npm stdio com versão exata é suportado, não OCI, PyPI, NuGet ou releases.');
          if (Object.keys(v).some(k => !['registryType', 'registryBaseUrl', 'identifier', 'version', 'runtimeHint', 'transport', 'runtimeArguments', 'packageArguments', 'environmentVariables'].includes(k)) || Object.keys(v.transport).some(k => k !== 'type') ||
              (v.registryBaseUrl !== undefined && !['https://registry.npmjs.org', 'https://registry.npmjs.org/'].includes(v.registryBaseUrl)) ||
              (v.runtimeHint !== undefined && v.runtimeHint !== 'npx') ||
              [v.runtimeArguments, v.packageArguments].some(a => a !== undefined && !(Array.isArray(a) && !a.length))) unsupported('Registro, runtime ou argumentos de pacote externos exigem configuração manual.');
          c = npmChoice(v.identifier, v.version);
          extra = optionalInputs(v.environmentVariables, 'Variáveis', /^[A-Za-z_][A-Za-z0-9_]*$/);
        }
        const transport = c.kind === 'http' ? `HTTP · ${c.url}` : `npm · ${c.pkg}@${c.version}`;
        add({ ...c, slot: `${key}:${i}`, name, detail: [transport, description].filter(Boolean).join(' — '),
          requirements: [c.requirements, extra].filter(Boolean).join(' ') || undefined });
      } catch (e) { reject(e); }
    }
  }
}
function common(doc, add, reject) {
  const servers = doc?.mcpServers;
  if (!object(servers) || Object.keys(doc).some(k => !['mcpServers', '$schema'].includes(k)) || Object.keys(servers).length > 64) unsupported('Esperado um objeto mcpServers em .mcp.json/mcp.json.');
  for (const [name, d] of Object.entries(servers)) {
    if (!cleanText(name, 80) || !/^[a-zA-Z0-9][\w.-]{0,79}$/.test(name)) unsupported('Chave mcpServers inválida.');
    try {
      if (!object(d) || Object.keys(d).some(k => !['type', 'command', 'args', 'url'].includes(k))) unsupported('mcpServers com env, cabeçalhos, credenciais ou opções adicionais: configure manualmente; valores não são copiados.');
      let c;
      if (Object.hasOwn(d, 'url') && !Object.hasOwn(d, 'command') && !Object.hasOwn(d, 'args') && [undefined, 'http', 'streamable-http'].includes(d.type)) c = remoteChoice(d.url);
      else {
        if (!['npx', 'npx.cmd'].includes(d.command) || Object.hasOwn(d, 'url') || ![undefined, 'stdio'].includes(d.type) || !Array.isArray(d.args)) unsupported('Comando externo: requer o executável, suas dependências e, em integrações de editor, o plugin compatível. Não executo comandos do repositório.');
        const args = ['-y', '--yes'].includes(d.args[0]) ? d.args.slice(1) : d.args;
        const m = args.length === 1 && typeof args[0] === 'string' && /^(.+)@([^@]+)$/.exec(args[0]);
        if (!m) unsupported('npx precisa indicar um único pacote npm com versão exata e sem argumentos adicionais.');
        c = npmChoice(m[1], m[2]);
      }
      add({ ...c, slot: `mcp:${name}`, name, detail: c.kind === 'http' ? `HTTP · ${c.url}` : `npm · ${c.pkg}@${c.version}` });
    } catch (e) { reject(e); }
  }
}

const identity = (repo, c) => JSON.stringify([repo.toLowerCase(), fold(c.file), fold(c.slot)]);
const idOf = (repo, c, revision) => 'gh-' + createHash('sha256').update(identity(repo, c) + revision.toLowerCase()).digest('hex').slice(0, 32);
// Uma origem pode declarar o mesmo MCP tanto em server.json como no arquivo de um cliente.
const installKeys = (repo, c) => [identity(repo, c), ...(c.kind === 'http' ? ['http:' + new URL(c.url).href] : c.kind === 'stdio' ? ['npm:' + c.pkg + '@' + c.version] : [])];
const layoutHash = pairs => createHash('sha256').update(JSON.stringify(pairs.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))).digest('hex');
function bundle(nodes, file) {
  const prefix = file.slice(0, -'SKILL.md'.length);
  const members = nodes.filter(n => n.path.startsWith(prefix) && n.type !== 'dir');
  if (members.some(n => n.type !== 'file')) unsupported('A pasta da skill contém link simbólico, submódulo ou tipo Git não suportado.');
  if (members.some(n => /^(?:\.env(?:\..*)?|\.netrc|_netrc|\.npmrc|\.git-credentials|id_rsa|id_ed25519)$/i.test(fileName(n.path)))) unsupported('A pasta da skill inclui arquivo de credenciais/configuração privada; não será importada.');
  if (members.length > LIMIT.files || members.some(n => n.size > LIMIT.file) || members.reduce((sum, n) => sum + n.size, 0) > LIMIT.bundle) unsupported('A pasta da skill excede o limite de arquivos ou bytes.');
  return members;
}
async function discover(url, revision, signal) {
  const snap = await snapshot(url, revision, signal), candidates = [], reasons = [], rawConfigs = new Set();
  const names = new Map(['SKILL.md', 'server.json', ...COMMON].map(n => [n.toLowerCase(), n]));
  const manifests = snap.nodes.filter(n => names.has(fileName(n.path).toLowerCase()));
  if (manifests.length > LIMIT.manifests) fail('Manifestos demais. Use o link /tree/ref de uma subpasta.');
  for (const n of manifests) {
    const pending = [], name = fileName(n.path);
    const reject = e => {
      if (!(e instanceof Unsupported)) throw e;
      if (name.toLowerCase() !== 'skill.md') rawConfigs.add(n.path);
      if (reasons.length < 8) reasons.push(`${n.path}: ${e.message}`);
    };
    try {
      if (name !== names.get(name.toLowerCase())) unsupported('A grafia do nome do manifesto precisa ser exata, inclusive maiúsculas/minúsculas.');
      if (n.type !== 'file' || n.size > LIMIT.doc) unsupported('Manifesto grande demais, link ou arquivo não regular.');
      if (name === 'SKILL.md') {
        const prefix = n.path.slice(0, -'SKILL.md'.length);
        const layout = layoutHash(bundle(snap.nodes, n.path).map(m => [m.path.slice(prefix.length), m.size]));
        pending.push({ ...skillMeta(await snap.blob(n, LIMIT.doc)), slot: 'skill', kind: 'skill', digest: n.sha, layout });
      } else {
        const bytes = await snap.blob(n, LIMIT.doc), data = json(bytes);
        if (credential.test(text(bytes)) || (object(data) && Object.keys(data).some(k => /^(?:auth|oauth|headers|env|credentials|secrets)$/i.test(k)))) rawConfigs.add(n.path);
        (name === 'server.json' ? official : common)(data, c => pending.push(c), reject);
      }
    } catch (e) { reject(e); continue; }
    for (const c of pending) { c.file = n.path; candidates.push(c); }
    if (candidates.length > LIMIT.choices) fail('Opções demais. Escolha uma subpasta menor.');
  }
  // Uma skill não pode contrabandear o .mcp.json bruto com credenciais que recusamos importar.
  const choices = candidates.filter(c => {
    if (c.kind !== 'skill' || ![...rawConfigs].some(f => f.startsWith(c.file.slice(0, -'SKILL.md'.length)))) return true;
    if (reasons.length < 8) reasons.push(`${c.file}: o pacote da skill inclui configuração MCP não segura para copiar integralmente.`);
    return false;
  });
  if (!choices.length) fail(`Nenhum complemento compatível. ${reasons.slice(0, 4).join(' ') || 'Procure SKILL.md, server.json do registro MCP ou .mcp.json/mcp.json/servers.json com mcpServers. README, código-fonte e releases não instalam binários nem plugins externos.'}`);
  return { snap, choices, reasons };
}
async function previewGithub({ url, revision, signal }) {
  const { snap, choices, reasons } = await discover(url, revision, operation(signal, LIMIT.ms));
  return { repo: snap.repo, revision: snap.revision, choices: choices.map((c, i) => {
    const skipped = i === 0 && reasons.length ? `Não importados: ${reasons.slice(0, 3).join(' ')}` : '';
    const requirements = [c.requirements, skipped].filter(Boolean).join(' ');
    return { id: idOf(snap.repo, c, snap.revision), name: c.name, kind: c.kind, detail: c.detail, ...(requirements ? { requirements } : {}) };
  }) };
}

function directory(dir, create = false) {
  const parent = path.dirname(dir);
  if (parent !== dir && !directory(parent, create)) return false;
  let stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat && create) {
    try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    stat = fs.lstatSync(dir);
  }
  if (stat && !stat.isDirectory()) fail('A biblioteca requer pastas comuns, sem links ou junctions.');
  return !!stat;
}
function storePath(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || dir.split(/[\\/]/).includes('..') ||
      (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(dir))) fail('Informe o caminho absoluto de uma pasta privada local.');
  const root = path.resolve(dir), prefix = path.parse(root).root;
  if (root === prefix || !root.slice(prefix.length).split(path.sep).every(safePart)) fail('Pasta privada inválida ou reservada.');
  return root;
}
function localFile(file, cap, prefix = cap) {
  if (!directory(path.dirname(file))) fail('Pasta do arquivo não encontrada.');
  const s = fs.lstatSync(file);
  if (!s.isFile() || s.nlink !== 1 || s.size > cap) fail('Arquivo local inválido, grande demais ou vinculado por link.');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.ino !== s.ino || opened.dev !== s.dev || opened.size !== s.size) fail('O arquivo local mudou durante a leitura.');
    const buf = Buffer.alloc(Math.min(s.size, prefix));
    for (let off = 0; off < buf.length;) { const read = fs.readSync(fd, buf, off, buf.length - off); if (!read) fail('Arquivo local incompleto.'); off += read; }
    return buf;
  } finally { fs.closeSync(fd); }
}
function validateRecord(c) {
  const bad = () => fail('Metadados da instalação GitHub inválidos; biblioteca preservada.');
  if (!object(c) || !validPath(c.file) || !cleanText(c.name, 180) || !cleanText(c.detail, 2048) || !cleanText(c.slot, 100) ||
      (c.requirements !== undefined && !cleanText(c.requirements, 4096))) bad();
  const manifest = fileName(c.file);
  if (c.kind === 'skill') {
    if (manifest !== 'SKILL.md' || c.slot !== 'skill' || !SKILL.test(c.name) || !safePart(c.name) || c.name.length > 64 || typeof c.digest !== 'string' || !SHA.test(c.digest) || typeof c.layout !== 'string' || !/^[a-f\d]{64}$/.test(c.layout)) bad();
  } else {
    if (!(manifest === 'server.json' ? /^(?:remotes|packages):\d+$/.test(c.slot) : COMMON.has(manifest) && /^mcp:[\w.-]+$/.test(c.slot))) bad();
    if (!(c.kind === 'http' && endpoint(c.url)) && !(c.kind === 'stdio' && npmSpec(c.pkg, c.version))) bad();
  }
}
function catalog(root) {
  const items = new Map(), keys = new Set();
  let serial = 0;
  if (directory(root)) for (const name of fs.readdirSync(root)) {
    const m = BATCH.exec(name);
    if (!m) continue; // estágios inacabados são invisíveis a outros processos
    const dir = path.join(root, name), manifest = path.join(dir, 'manifest.json');
    const doc = json(localFile(manifest, MiB));
    if (doc?.v !== 1 || !validRepo(doc.repo) || typeof doc.revision !== 'string' || !SHA.test(doc.revision) ||
        !Array.isArray(doc.items) || !doc.items.length || doc.items.length > LIMIT.choices) fail('Manifesto da biblioteca GitHub inválido.');
    serial = Math.max(serial, Number(m[1]));
    for (const c of doc.items) {
      validateRecord(c);
      const id = idOf(doc.repo, c, doc.revision), identifiers = installKeys(doc.repo, c);
      if (identifiers.some(key => keys.has(key)) || items.has(id)) fail('Biblioteca GitHub com complemento duplicado.');
      for (const key of identifiers) keys.add(key);
      items.set(id, { c, dir, manifest, repo: doc.repo });
    }
  }
  return { serial, items, keys };
}
const privatePackage = c => ({ private: true, dependencies: { [c.pkg]: c.version } });
const npmrc = 'registry=https://registry.npmjs.org/\ncache=.npm-cache\nglobal=false\nignore-scripts=true\naudit=false\nfund=false\nbin-links=false\n';
const write = (file, data, mode = 0o600) => fs.writeFileSync(file, data, { flag: 'wx', mode });
async function installGithub({ url, revision, ids, storeDir, signal }) {
  signal = operation(signal, 180000); // um único prazo para a seleção inteira, inclusive o npm
  checkTime(signal);
  if (typeof revision !== 'string' || !SHA.test(revision)) fail('Instalar requer o SHA fixo de 40 dígitos da prévia.');
  if (!Array.isArray(ids) || !ids.length || ids.length > LIMIT.choices || !ids.every(id => typeof id === 'string' && /^gh-[a-f0-9]{32}$/.test(id)) || new Set(ids).size !== ids.length) fail('Seleção vazia, inválida ou duplicada.');
  const root = storePath(storeDir);
  const check = (keys = []) => {
    const cat = catalog(root);
    if (ids.some(id => cat.items.has(id)) || keys.some(key => cat.keys.has(key))) {
      // Um cadastro legado ou alterado pode estar indisponível; não o anuncie como pronto.
      for (const [id, { c, repo, dir }] of cat.items) if (c.kind === 'stdio' && (ids.includes(id) || installKeys(repo, c).some(k => keys.includes(k)))) {
        try { privateDefinition(path.join(dir, id), c); }
        catch { fail('Já existe um cadastro npm incompleto ou alterado na biblioteca. Confira o item indisponível em Complementos; nada foi sobrescrito.'); }
      }
      fail('Complemento já instalado; nenhuma versão foi sobrescrita.');
    }
    return cat.serial;
  };
  check();
  const { snap, choices } = await discover(url, revision, signal);
  const selected = ids.map(id => choices.find(c => idOf(snap.repo, c, snap.revision) === id) ?? fail('A seleção não pertence a este repositório, pasta e commit.'));
  if (selected.filter(c => c.kind === 'stdio').length > LIMIT.npmItems) fail(`Selecione no máximo ${LIMIT.npmItems} MCPs npm por instalação.`);
  const keys = selected.flatMap(c => installKeys(snap.repo, c));
  if (new Set(keys).size !== keys.length) fail('A seleção contém definições duplicadas do mesmo MCP.');
  check(keys);
  const bundles = selected.map(c => c.kind === 'skill' ? bundle(snap.nodes, c.file) : []);
  const all = bundles.flat(); // conte também arquivos repetidos entre skills aninhadas/bytes idênticos
  if (all.length > LIMIT.files || all.reduce((sum, n) => sum + n.size, 0) > LIMIT.bundle) fail('A seleção conjunta excede o limite de arquivos ou bytes; selecione menos skills.');
  directory(root, true);
  const stage = fs.mkdtempSync(path.join(root, '.github-stage-'));
  try {
    for (const [i, c] of selected.entries()) {
      checkTime(signal); validateRecord(c);
      const item = path.join(stage, ids[i]);
      if (c.kind === 'skill') {
        const prefix = c.file.slice(0, -'SKILL.md'.length);
        for (const member of bundles[i]) {
          const dest = path.join(item, c.name, member.path.slice(prefix.length));
          const bytes = await snap.blob(member, LIMIT.file);
          directory(path.dirname(dest), true); write(dest, bytes, member.executable ? 0o700 : 0o600);
        }
      } else if (c.kind === 'stdio') {
        directory(item, true); write(path.join(item, 'package.json'), JSON.stringify(privatePackage(c), null, 2));
        write(path.join(item, '.npmrc'), npmrc);
        let installer;
        try { installer = require('./private-npm.cjs'); }
        catch { fail('Instalador privado npm indisponível. Confira a instalação do Estúdio Desktop.'); }
        await installer.install(item, signal);
        checkTime(signal);
        privateDefinition(item, c); // a mesma verificação do catálogo, antes do rename do lote
      }
    }
    write(path.join(stage, 'manifest.json'), JSON.stringify({ v: 1, repo: snap.repo, revision: snap.revision, items: selected }));
    // Append-only: duas publicações da mesma geração disputam UM nome. rename não substitui
    // diretório não vazio. Sem índice mutável, lock órfão ou janela com seleção parcial.
    const next = check(keys) + 1;
    if (next > 99999999) fail('Limite da biblioteca atingido.');
    const dest = path.join(root, 'github-' + String(next).padStart(8, '0'));
    checkTime(signal);
    try { fs.renameSync(stage, dest); } catch (e) { if (fs.existsSync(dest)) fail('Instalação concorrente. A biblioteca foi preservada; repita a operação.'); throw e; }
  } finally {
    try { fs.rmSync(stage, { recursive: true, force: true, maxRetries: 3 }); }
    catch { fail('Não foi possível limpar o estágio temporário. Confira as permissões da biblioteca.'); }
  }
}

function privateDefinition(item, c) {
  const spec = json(localFile(path.join(item, 'package.json'), LIMIT.doc));
  if (spec?.private !== true || Object.keys(spec).length !== 2 || !object(spec.dependencies) || Object.keys(spec.dependencies).length !== 1 || spec.dependencies[c.pkg] !== c.version) fail('package.json privado alterado.');
  if (localFile(path.join(item, '.npmrc'), LIMIT.doc).toString() !== npmrc) fail('.npmrc privado alterado.');
  try { return { command: fs.realpathSync.native(process.execPath), args: [privateBin(item, c)], exposure: 'direct' }; }
  catch (e) { if (e.code || e.message === 'Pasta do arquivo não encontrada.') fail('Pacote ou bin Node ausente. Escolha uma versão npm com bin JavaScript já compilado.'); throw e; }
}
function privateBin(item, c) {
  const pkg = path.join(item, 'node_modules', ...c.pkg.split('/'));
  const meta = json(localFile(path.join(pkg, 'package.json'), LIMIT.doc));
  if (meta?.name !== c.pkg || meta.version !== c.version) fail('O pacote privado não corresponde à versão exata.');
  const bins = typeof meta.bin === 'string' ? [meta.bin] : object(meta.bin) ? Object.values(meta.bin) : [];
  const rel = bins.length === 1 && typeof bins[0] === 'string' && bins[0].replace(/^\.\//, '');
  if (!validPath(rel)) fail('O pacote precisa declarar um bin Node único, com caminho relativo seguro.');
  const bin = path.join(pkg, rel), head = localFile(bin, LIMIT.file, 128);
  const ext = path.extname(rel).toLowerCase(), shebang = head.toString('utf8').split('\n', 1)[0].trim();
  const node = /^#!\s*(?:\/usr\/bin\/env node|\/(?:usr\/)?bin\/node)$/.test(shebang);
  if (!head.length || head.includes(0) || (shebang.startsWith('#!') && !node) || !(['.js', '.mjs', '.cjs'].includes(ext) || (!ext && node))) fail('O bin do pacote não é JavaScript para Node.');
  return bin;
}
function verifyLayout(dir, expected) {
  const files = [];
  let count = 0;
  const invalid = () => fail('Os recursos da skill mudaram ou contêm links.');
  function visit(folder, prefix) {
    const handle = fs.opendirSync(folder);
    try {
      for (let e; (e = handle.readSync());) {
        const rel = prefix + e.name, p = path.join(folder, e.name);
        if (++count > LIMIT.nodes || !validPath(rel)) invalid();
        const st = fs.lstatSync(p);
        if (st.isDirectory()) visit(p, rel + '/');
        else if (st.isFile() && st.nlink === 1 && files.length < LIMIT.files) files.push([rel, st.size]);
        else invalid();
      }
    } finally { handle.closeSync(); }
  }
  visit(dir, '');
  if (layoutHash(files) !== expected) invalid();
}
function installedEntries(storeDir) {
  return [...catalog(storePath(storeDir)).items].map(([id, { c, dir, manifest, repo }]) => {
    const item = path.join(dir, id), skillDir = c.kind === 'skill' && path.join(item, c.name);
    const source = skillDir || (c.kind === 'stdio' ? path.join(item, 'package.json') : manifest);
    const entry = { id, name: c.name, kind: c.kind, origin: `GitHub · ${repo}`, source,
      detail: [c.detail, c.requirements].filter(Boolean).join(' '), defaultEnabled: false, projectLocal: false };
    try {
      if (c.kind === 'skill') {
        const file = path.join(skillDir, 'SKILL.md');
        if (gitHash(localFile(file, LIMIT.doc)) !== c.digest) fail('O SKILL.md mudou desde a instalação.');
        verifyLayout(skillDir, c.layout);
        entry.skillFile = file;
      } else {
        entry.server = 'gh_' + id.slice(3, 27);
        if (c.kind === 'http') entry.definition = { url: c.url, exposure: 'direct' };
        else entry.definition = privateDefinition(item, c);
      }
    } catch (e) {
      entry.problem = c.kind === 'stdio' ? `Requer ${c.pkg}@${c.version} privado com bin Node e dependências em ${item}. ${e.publicMessage ?? 'Arquivo local ausente ou ilegível.'}` : `Skill indisponível: ${e.publicMessage ?? 'Arquivo local ausente ou ilegível.'}`;
    }
    return entry;
  });
}

module.exports = { previewGithub, installGithub, installedEntries };
