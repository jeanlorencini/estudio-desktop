'use strict';

// Somente descoberta. Não resolve credenciais, não interpreta o corpo das skills e não inicia MCPs.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const yaml = require('yaml');
const toml = require('smol-toml');
const jsonc = require('jsonc-parser');

const WIN = process.platform === 'win32';
const CONFIG_BYTES = 2 * 1024 * 1024, SKILL_BYTES = 1024 * 1024, HEADER_BYTES = 32 * 1024;
const LIMIT = 'O inventário atingiu um limite de leitura; o resultado é parcial.';
const FORMAT = 'Definição inválida ou incompatível com o Pi.';
const SSE = 'Transporte SSE legado não suportado pelo Pi.';
const OPTIONS = 'Esta configuração usa opções do cliente de origem que o Estúdio não pode importar sem mudar seu comportamento.';
const AUTH = 'A configuração depende de credenciais, comandos ou variáveis que não podem ser transferidos com segurança.';
const LINK = 'Caminho não local, link não permitido ou ciclo de links.';
const INSTALL = 'Instalação de plugin ausente, ambígua ou não verificável no índice do Claude.';
const PREREQ = 'O MCP requer configuração do cliente de origem ou um recurso local que não foi possível verificar.';
const METADATA = 'O SKILL.md precisa de frontmatter YAML com name e description de texto válidos.';
const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'target', 'appdata', 'sessions', '__pycache__']);
const COMMON = ['type', 'enabled', 'description', 'timeout', 'protocol', 'exposure', 'toolExposure'];
const STDIO = ['command', 'args', 'env', 'cwd'];
const HTTP = ['url', 'headers', 'oauth', 'auth'];
const EXPOSURES = new Set(['direct', 'hidden', 'codemode', 'deferred', 'codemode-deferred']);
const text = x => typeof x === 'string';
const record = x => x !== null && typeof x === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(x));
const own = (o, k) => Object.hasOwn(o, k);
const safeKey = k => !own(Object.prototype, k) && k !== 'prototype';
const strings = v => Array.isArray(v) && v.every(text);
const key = p => WIN ? p.toLowerCase() : p;
const id = (prefix, ...parts) => prefix + '_' + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
const namespace = n => n.replace(/-/g, '_'); // a comparação do Pi distingue maiúsculas
const within = (dir, file) => !!dir && (key(file) === key(dir) || key(file).startsWith(key(dir.endsWith(path.sep) ? dir : dir + path.sep)));
const requireThat = (ok, reason = FORMAT) => { if (!ok) throw reason; };
const local = p => text(p) && path.isAbsolute(p) && !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(p) && !p.split(/[\\/]/).includes('..') &&
  !/^[/\\]{2}/.test(p) && (!WIN || (/^[a-z]:[/\\]/i.test(p) && !p.slice(3).split(/[\\/]/).some(s => /[:<>"|?*]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))));
const sensitiveLabel = s => /^(?:sk[-_]|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|(?:hf_|npm_)[a-z0-9]{12}|AKIA[A-Z0-9]|eyJ[A-Za-z0-9_-]{12})|[a-f\d]{32,}|\b[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\b/i.test(s);
const label = s => text(s) && /^[a-z\d][a-z\d_. -]{0,79}$/i.test(s) && s === s.trim() && !sensitiveLabel(s);

// lstat de cada componente: testar só o arquivo seguiria, por exemplo, uma junção em .pi/.
function locate(p, links, project, hops = 0) {
  requireThat(local(p) && hops <= 12, LINK);
  p = path.normalize(p);
  let at = path.parse(p).root, st;
  const parts = p.slice(at.length).split(path.sep).filter(Boolean);
  for (const [i, part] of parts.entries()) {
    at = path.join(at, part);
    st = fs.lstatSync(at, { throwIfNoEntry: false, bigint: true });
    if (!st) return;
    if (st.isSymbolicLink()) {
      requireThat(links && !within(project, at), LINK);
      let target = fs.readlinkSync(at);
      if (WIN) target = target.replace(/^\\\\\?\\([A-Za-z]:\\)/, '$1'); // junção NT de disco local
      requireThat(!path.isAbsolute(target) || local(target), LINK);
      return locate(path.resolve(path.dirname(at), target, ...parts.slice(i + 1)), true, project, hops + 1);
    }
    if (i < parts.length - 1 && !st.isDirectory()) return;
  }
  if (!st) return; // não percorre a raiz de um disco
  const file = fs.realpathSync.native(at);
  requireThat(local(file) && (links || key(file) === key(at)), LINK);
  return { file, st };
}

function skillMetadata(header) {
  const block = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(header);
  requireThat(block, METADATA);
  const doc = yaml.parseDocument(block[1], { schema: 'core', resolveKnownTags: false, logLevel: 'silent' });
  requireThat(!doc.errors.length && !doc.warnings.length && yaml.isMap(doc.contents), METADATA);
  // Só escalares; não converte tags, não expande aliases e não envia texto livre para a interface.
  const scalar = k => { const n = doc.get(k, true); return yaml.isScalar(n) && n.value; };
  const name = scalar('name'), desc = scalar('description');
  requireThat(text(name) && name.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) && !sensitiveLabel(name) &&
    text(desc) && desc.trim(), METADATA);
  // No Pi, description acima de 1.024 gera diagnóstico, não impede carregar SKILL.md. Nunca expor a descrição.
  return desc.length <= 1024 ? { name } : { name, detail: 'Instruções locais em SKILL.md. A descrição excede 1.024 caracteres; o Pi pode emitir um aviso.' };
}

// O visitor evita a árvore intermediária do JSONC e rejeita chaves ambíguas (incluindo duplicatas de auth).
function parseJson(s, comments) {
  const stack = []; let result, property, nodes = 0;
  function put(value) {
    requireThat(++nodes <= 120000 && stack.length < 80, LIMIT);
    const parent = stack.at(-1);
    if (!parent) result = value;
    else if (Array.isArray(parent)) parent.push(value);
    else parent[property] = value;
  }
  const open = v => { put(v); stack.push(v); };
  jsonc.visit(s, {
    onObjectBegin: () => open(Object.create(null)), onArrayBegin: () => open([]),
    onObjectProperty: k => { requireThat(!own(stack.at(-1), k)); property = k; },
    onObjectEnd: () => { stack.pop(); }, onArrayEnd: () => { stack.pop(); },
    onLiteralValue: put, onError: () => { throw FORMAT; },
  }, { disallowComments: !comments, allowTrailingComma: comments });
  return result;
}

const envName = n => text(n) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(n);
const ref = n => '${' + n + '}';
function stringMap(v, validKey) {
  requireThat(record(v) && Object.entries(v).every(([k, s]) => safeKey(k) && validKey(k) && text(s) && !s.includes('\0')));
  return { ...v };
}
const headerName = n => /^[!#$%&'*+.^_`|~\w-]+$/.test(n);
const loopback = u => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
function httpUrl(s) {
  requireThat(text(s) && /^https?:\/\/[^/\s\\]/i.test(s) && !/[\s\\\x00-\x1f]/.test(s) && URL.canParse(s));
  return new URL(s);
}
function validateOAuth(o) {
  const keys = ['clientId', 'clientSecret', 'scope', 'callbackUrl', 'callbackPort', 'clientName', 'clientRegistration', 'authServerMetadataUrl'];
  requireThat(record(o) && Object.keys(o).every(k => keys.includes(k)), OPTIONS);
  requireThat(Object.entries(o).every(([k, v]) => k === 'callbackPort' ? Number.isInteger(v) && v > 0 && v <= 65535 : text(v)));
  if (o.clientName !== undefined) requireThat(o.clientName.trim());
  if (o.clientRegistration !== undefined) requireThat(['auto', 'dcr', 'cimd'].includes(o.clientRegistration));
  if (o.callbackUrl !== undefined) {
    const u = httpUrl(o.callbackUrl);
    requireThat(loopback(u) && u.protocol === 'http:' && !u.search && !u.hash && !u.username && !u.password &&
      (!u.port || !o.callbackPort || Number(u.port) === o.callbackPort));
    if (o.clientRegistration === 'cimd') requireThat(u.hostname !== '[::1]' && u.pathname === '/callback');
  }
  if (o.clientRegistration === 'cimd') requireThat(o.clientId === undefined && o.clientName === undefined);
  if (o.authServerMetadataUrl !== undefined) { const u = httpUrl(o.authServerMetadataUrl); requireThat(u.protocol === 'https:' || loopback(u)); }
}

function convertCodex(d) {
  const allowed = [...STDIO, 'url', 'enabled', 'http_headers', 'env_http_headers', 'bearer_token_env_var', 'env_vars', 'tool_timeout_sec'];
  requireThat(Object.keys(d).every(k => allowed.includes(k)), OPTIONS); // não descartar, por exemplo, filtros de ferramentas ou opções OAuth
  if (d.http_headers !== undefined) { d.headers = stringMap(d.http_headers, headerName); delete d.http_headers; }
  if (d.env_vars !== undefined) {
    requireThat(strings(d.env_vars) && d.env_vars.every(n => envName(n) && safeKey(n)));
    d.env = stringMap(d.env ?? {}, envName);
    for (const n of d.env_vars) { requireThat(!own(d.env, n), OPTIONS); d.env[n] = ref(n); }
    delete d.env_vars;
  }
  const setHeader = (k, value) => {
    d.headers ??= {};
    requireThat(!Object.keys(d.headers).some(h => h.toLowerCase() === k.toLowerCase()), OPTIONS);
    d.headers[k] = value;
  };
  if (d.env_http_headers !== undefined) {
    for (const [k, n] of Object.entries(stringMap(d.env_http_headers, headerName))) { requireThat(envName(n)); setHeader(k, ref(n)); }
    delete d.env_http_headers;
  }
  if (d.bearer_token_env_var !== undefined) {
    requireThat(envName(d.bearer_token_env_var)); setHeader('Authorization', 'Bearer ' + ref(d.bearer_token_env_var)); delete d.bearer_token_env_var;
  }
  if (d.tool_timeout_sec !== undefined) { d.timeout = d.tool_timeout_sec; delete d.tool_timeout_sec; }
}

function validateExposure(d) {
  if (d.enabled !== undefined) requireThat(typeof d.enabled === 'boolean');
  if (d.exposure !== undefined) requireThat(EXPOSURES.has(d.exposure));
  if (d.toolExposure !== undefined) requireThat(record(d.toolExposure) && Object.entries(d.toolExposure).every(([k, v]) => safeKey(k) && EXPOSURES.has(v)));
}
function portableValue(value, format) {
  requireThat(!/^\s*!/.test(value), AUTH); // um texto literal em outro cliente não pode virar um comando no Pi
  if (format === 'vscode' || format === 'cursor') {
    requireThat(!value.replace(/\$\{env:[A-Za-z_]\w*\}/g, '').includes('${'), OPTIONS);
    value = value.replace(/\$\{env:([A-Za-z_]\w*)\}/g, (_, n) => ref(n));
  }
  requireThat(!value.replace(/\$\{[A-Za-z_]\w*\}/g, '').includes('${'), OPTIONS);
  return value;
}
const credentialArg = s => /^\s*!|\$\{|\$env:|%\w+%|(?:^|\s)--env(?:-file)?(?:$|[\s=])|(?:^|\s)-(?:H|u|p)(?:$|[\s=])|(?:bearer\s|-----BEGIN )|(?:^|[^a-z])(?:token|password|passwd|secret|auth(?:orization)?|cookies?|(?:api|access|private)[-_]?key|credentials?|headers?)(?:$|[^a-z])/i.test(s) ||
  /https?:\/\/[^\s]*(?:@|[?#])/i.test(s) || sensitiveLabel(s);

const pluginPart = s => text(s) && /^[a-z0-9][a-z0-9_.+-]{0,95}$/i.test(s) && !s.endsWith('.') && !sensitiveLabel(s);
function pluginPath(dir, relative) {
  requireThat(text(relative) && relative.length <= 512 && relative.startsWith('./'), LINK);
  const suffix = relative.slice(2).replace(/\/$/, '');
  const parts = suffix ? suffix.split('/') : [];
  requireThat(parts.length <= 12 && parts.every(p => pluginPart(p) || p === '.mcp.json'), LINK);
  const result = path.join(dir, ...parts);
  requireThat(local(result) && within(dir, result), LINK);
  return result;
}

// Só formas declarativas verificáveis, sem procurar binários no PATH, executar hooks ou interpretar o ambiente do Claude.
function pluginDefinition(raw, ctx) {
  requireThat(record(raw)); requireThat(!ctx.requiresClient, PREREQ);
  if (own(raw, 'url')) {
    requireThat(text(raw.url) && !/[$}{]|%[a-z_]\w*%/i.test(raw.url), OPTIONS);
    return raw;
  }
  const bundled = (token, directory) => {
    const match = text(token) && /^\$\{CLAUDE_PLUGIN_ROOT\}(?:[/\\](.+))?$/.exec(token);
    requireThat(match, PREREQ);
    const target = locate(pluginPath(ctx.pluginRoot, './' + (match[1] || '').replaceAll('\\', '/')), false);
    requireThat(directory ? target?.st.isDirectory() : target?.st.isFile(), PREREQ);
    return target;
  };
  const d = { ...raw }, args = d.args ?? [];
  requireThat(strings(args), FORMAT);
  const node = d.command === 'node', rest = node ? args.slice(1) : args;
  requireThat(rest.length === 0 || (rest.length === 1 && rest[0] === '--stdio'), PREREQ);
  const entry = bundled(node ? args[0] : d.command, false);
  if (node) {
    requireThat(/\.(?:cjs|mjs|js)$/i.test(entry.file), PREREQ);
    d.command = process.execPath; d.args = [entry.file, ...rest];
  } else {
    requireThat(WIN ? /\.exe$/i.test(entry.file) : !!(entry.st.mode & 0o111n), PREREQ);
    d.command = entry.file;
  }
  if (d.cwd !== undefined) d.cwd = bundled(d.cwd, true).file;
  return d;
}

// Além de não mostrar segredos, não promover recursos privativos de um repositório para o perfil do Pi.
function normalize(raw, { format, native, restricted, projectLocal }) {
  requireThat(record(raw));
  const d = { ...raw };
  if (format === 'codex') {
    // Nos mapas literais TOML, ${...} não é uma referência de ambiente do Codex.
    for (const m of [d.env, d.http_headers]) if (record(m)) requireThat(!Object.values(m).some(v => text(v) && v.includes('${')), OPTIONS);
    convertCodex(d);
  }
  if (!native && d.disabled !== undefined && ['cursor', 'generic'].includes(format)) { requireThat(typeof d.disabled === 'boolean'); delete d.disabled; }
  validateExposure(d);
  if (d.description !== undefined) requireThat(text(d.description));
  if (d.timeout !== undefined) requireThat(Number.isFinite(d.timeout) && d.timeout > 0);
  if (d.protocol !== undefined) requireThat(['auto', '2026-07-28'].includes(d.protocol));
  if (d.type === 'sse') throw SSE;
  const isHttp = d.url !== undefined;
  const fields = isHttp ? HTTP : STDIO;
  requireThat(!isHttp || d.command === undefined);
  if (!native) requireThat(Object.keys(d).every(k => COMMON.includes(k) || fields.includes(k)), OPTIONS);
  if (isHttp) {
    requireThat([undefined, 'http', 'streamable-http'].includes(d.type));
    const u = httpUrl(d.url);
    if (!native) {
      requireThat(!d.url.includes('${') && !u.username && !u.password, AUTH);
      if (restricted) {
        const route = decodeURIComponent(u.pathname);
        requireThat(!/[?#]/.test(d.url) && !credentialArg(route) && !route.split('/').some(sensitiveLabel), AUTH);
      }
    }
    if (d.auth !== undefined) {
      requireThat(native && !projectLocal, AUTH);
      requireThat(record(d.auth) && text(d.auth.provider) && d.auth.provider.trim() && (u.protocol === 'https:' || loopback(u)));
    }
    if (d.oauth !== undefined) {
      requireThat(native || (format === 'pi' && !restricted), AUTH);
      validateOAuth(d.oauth);
      if (!native && d.oauth.clientSecret !== undefined) portableValue(d.oauth.clientSecret, format);
    }
  } else {
    requireThat([undefined, 'stdio'].includes(d.type) && text(d.command) && d.command.trim() && !/[\x00-\x1f]/.test(d.command));
    if (d.args !== undefined) requireThat(strings(d.args) && !d.args.some(a => a.includes('\0')));
    if (d.cwd !== undefined) requireThat(text(d.cwd) && !d.cwd.includes('\0'));
    if (!native) {
      const tokens = [d.command, ...(d.args || []), d.cwd || ''];
      requireThat(!tokens.some(s => s.includes('${')), OPTIONS); // Pi não interpola command, args nem cwd
      requireThat(!/^\s*!/.test(d.command) && (!restricted || !tokens.some(credentialArg)), AUTH);
      requireThat(!/\s/.test(d.command) || /^(?:[a-z]:[\\/]|\/|~[\\/])/i.test(d.command));
    }
  }
  const map = isHttp ? 'headers' : 'env';
  if (d[map] !== undefined) {
    d[map] = stringMap(d[map], isHttp ? headerName : envName);
    for (const [k, v] of Object.entries(d[map])) {
      if (isHttp) requireThat(!/[\r\n]/.test(v));
      if (!native) { requireThat(!restricted, AUTH); d[map][k] = portableValue(v, format); }
    }
  }
  if (!native) delete d.enabled; // ligar/desligar no cliente de origem não é a seleção do Estúdio
  return d;
}

function scan({ home, roaming, folder, roots = [], manualSkills = [], baseOnly = false }) {
  const entries = [], sources = new Set(), warnings = new Set(), skills = new Set(), inodes = new Set(), configFiles = new Set();
  const nativeByName = new Map(), usedServers = new Set();
  let remainingBytes = 32 * 1024 * 1024, remainingDirs = 2400, remainingDirents = 24576;
  const warn = (s, p) => { if (warnings.size < 64) warnings.add(p ? `${s} (${p})` : s); else warnings.add(LIMIT); };
  const problem = (e, fallback) => typeof e === 'string' && [FORMAT, SSE, OPTIONS, AUTH, LINK, LIMIT, METADATA, INSTALL, PREREQ].includes(e) ? e : fallback;
  const root = p => { if (p == null || p === '') return; if (local(p)) return path.resolve(p); warn(LINK); };
  home = root(home); roaming = root(roaming); folder = root(folder);
  const cache = home && path.join(home, '.claude/plugins/cache');
  const full = ctx => entries.length >= (ctx.rowLimit ?? 4096);

  function lookup(p, links) {
    try { return locate(p, links, folder); }
    catch (e) { if (!['ENOENT', 'ENOTDIR'].includes(e?.code)) warn(problem(e, 'Não foi possível examinar a origem.'), local(p) ? p : undefined); }
  }
  function readFile({ file, st }, cap, prefix = cap) {
    requireThat(st.isFile() && st.size <= cap, LIMIT);
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    try {
      const now = fs.fstatSync(fd, { bigint: true });
      requireThat(now.isFile() && now.dev === st.dev && now.ino === st.ino && now.size <= cap, LIMIT);
      const size = Math.min(prefix, Number(now.size));
      requireThat(remainingBytes >= size, LIMIT); remainingBytes -= size;
      const b = Buffer.alloc(size);
      let n = 0, count;
      while (n < size && (count = fs.readSync(fd, b, n, size - n, null))) n += count;
      return b.toString('utf8', 0, n).replace(/^\uFEFF/, '');
    } finally { fs.closeSync(fd); }
  }
  function children(dir) {
    const list = [];
    let handle;
    try {
      handle = fs.opendirSync(dir);
      for (let e; (e = handle.readSync());) {
        if (--remainingDirents < 0 || list.length === 512) { warn(LIMIT, dir); break; }
        list.push(e);
      }
    } catch { warn('Não foi possível listar a pasta.', dir); }
    finally { handle?.closeSync(); }
    return list.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  }
  function addSkill(info, ctx) {
    if (full(ctx)) { warn(LIMIT); return; }
    const file = info.file, canonical = key(file), ino = info.st.ino ? `${info.st.dev}:${info.st.ino}` : null;
    if (skills.has(canonical) || (ino && inodes.has(ino))) return;
    skills.add(canonical); if (ino) inodes.add(ino);
    const source = path.dirname(file), leaf = path.basename(source);
    const e = { id: id('skill', canonical), name: label(leaf) ? leaf : 'Skill local', kind: 'skill', origin: ctx.origin, source,
      detail: 'Instruções locais em SKILL.md.', defaultEnabled: false, projectLocal: !!ctx.projectLocal || within(folder, file) };
    try {
      requireThat(path.basename(file).toLowerCase() === 'skill.md', METADATA);
      Object.assign(e, skillMetadata(readFile(info, SKILL_BYTES, HEADER_BYTES))); e.skillFile = file; e.defaultEnabled = !!ctx.base;
    } catch (err) { e.problem = problem(err, METADATA); }
    entries.push(e);
  }
  function walk(start, ctx, chosen = false) {
    const visited = new Set();
    function visit(dir, depth) {
      if (visited.has(key(dir))) return;
      if (--remainingDirs < 0 || full(ctx)) { warn(LIMIT); return; }
      visited.add(key(dir));
      const file = lookup(path.join(dir, 'SKILL.md'), ctx.links);
      if (file) { addSkill(file, ctx); if (!chosen) return; }
      if (depth === ctx.skillDepth) return;
      for (const d of children(dir)) {
        if ((ctx.pluginRoot && !pluginPart(d.name)) || !local(path.join(dir, d.name))) continue;
        const p = path.join(dir, d.name);
        if (chosen && d.isFile()) chosenFile(p, ctx);
        if (file || !(d.isDirectory() || d.isSymbolicLink()) || SKIP.has(d.name.toLowerCase()) ||
            (d.name.startsWith('.') && !(ctx.origin === 'Codex' && depth === 0 && d.name === '.system'))) continue;
        if (remainingDirs <= 0 || full(ctx)) { warn(LIMIT); break; }
        if (depth >= 5) { warn(LIMIT, start); continue; }
        const next = lookup(p, ctx.links);
        if (!next?.st.isDirectory()) continue;
        // Um link de skill pode apontar para o pacote instalado; não o use para varrer outra árvore.
        if (d.isSymbolicLink() && !lookup(path.join(next.file, 'SKILL.md'), ctx.links)) continue;
        visit(next.file, depth + 1);
      }
    }
    const info = lookup(start, ctx.links);
    if (info?.st.isDirectory()) { sources.add(start); visit(info.file, 0); }
  }
  function addServer(rawName, raw, file, ctx) {
    if (full(ctx)) { warn(LIMIT); return; }
    const serverId = id('mcp', key(file), ctx.scope || '', rawName);
    const original = ctx.native && nativeByName.get(rawName);
    const e = { id: serverId, name: label(rawName) ? rawName : 'Servidor MCP',
      kind: record(raw) && (own(raw, 'url') || ['http', 'sse', 'streamable-http'].includes(raw.type)) ? 'http' : 'stdio',
      origin: ctx.origin, source: file, detail: 'Definição local. Comandos, endereços e credenciais não são exibidos.',
      defaultEnabled: false, projectLocal: !!ctx.projectLocal || within(folder, file) };
    try {
      const override = ctx.native && ctx.projectLocal && record(raw) && !['command', 'url', 'type'].some(k => own(raw, k));
      let enabled;
      if (override) {
        requireThat(original && Object.keys(raw).every(k => ['enabled', 'exposure', 'toolExposure'].includes(k)));
        validateExposure(raw); e.id = original.id; e.kind = original.kind; e.detail = original.detail; enabled = raw.enabled ?? original.defaultEnabled; // mesma definição, só o ajuste é da pasta
      } else {
        const d = normalize(ctx.pluginRoot ? pluginDefinition(raw, ctx) : raw, {
          ...ctx, projectLocal: e.projectLocal, restricted: !!ctx.pluginRoot || ctx.chosen || e.projectLocal,
        });
        enabled = d.enabled !== false;
        e.detail = e.kind === 'http' ? 'HTTP Streamable. O endereço e os cabeçalhos não são exibidos.' :
          `Executável local · ${d.args?.length ?? 0} argumento(s). Os valores não são exibidos.`;
        if (ctx.pluginRoot) e.detail += ' A conexão não foi testada.';
        if (!ctx.native) {
          // A ponte pública pode serializar/copiar a entrada sem vazar o payload privado do runtime.
          Object.defineProperty(e, 'definition', { value: d });
        }
      }
      if (ctx.native) {
        requireThat(/^[A-Za-z0-9_-]+$/.test(rawName) && rawName.length <= 128 && safeKey(rawName) && !sensitiveLabel(rawName));
        requireThat(original || !usedServers.has(namespace(rawName)));
        if (original) {
          if (override) entries.splice(entries.indexOf(original), 1); // ajuste do mesmo servidor
          else { // duas definições físicas; só a do projeto tem um servidor efetivo no Pi
            original.problem = 'O servidor de mesmo nome em .pi/mcp.json substitui esta definição neste projeto.';
            original.defaultEnabled = false; delete original.server; delete original.nativeName;
          }
        }
        nativeByName.set(rawName, e); usedServers.add(namespace(rawName));
        e.nativeName = e.server = rawName; e.defaultEnabled = enabled;
        if (ctx.projectLocal && /^[a-f0-9]{16}$/.test(raw?.['x-estudio-addon-id'] ?? '')) e.legacyOwner = raw['x-estudio-addon-id'];
      }
    } catch (err) { e.problem = problem(err, FORMAT); }
    entries.push(e);
  }
  function readMap(m, file, ctx) {
    if (m === undefined) return;
    requireThat(record(m));
    const names = Object.keys(m);
    if (ctx.pluginRoot) names.sort();
    let count = 0;
    for (const n of names) { if (++count > 512 || full(ctx)) { warn(LIMIT, file); break; } addServer(n, m[n], file, ctx); }
  }
  function config(p, ctx) {
    if (ctx.chosen && within(cache, p)) return; // um .mcp.json de cache não vira uma configuração avulsa ao escolher a pasta
    const info = lookup(p, false);
    if (!info || configFiles.has(key(info.file))) return;
    configFiles.add(key(info.file)); sources.add(info.file);
    try {
      const s = readFile(info, CONFIG_BYTES);
      const doc = ctx.format === 'codex' ? toml.parse(s, { maxDepth: 80 }) : parseJson(s, ['vscode', 'generic', 'cursor'].includes(ctx.format));
      requireThat(record(doc));
      if (ctx.format === 'generic' && own(doc, 'servers') && !own(doc, 'mcpServers')) ctx = { ...ctx, format: 'vscode' };
      const map = doc[ctx.format === 'codex' ? 'mcp_servers' : ctx.format === 'vscode' ? 'servers' : 'mcpServers'];
      if (ctx.pluginRoot && map === undefined) { // o .mcp.json de um plugin também admite um mapa direto
        requireThat(Object.values(doc).every(s => record(s) && ['command', 'type', 'url'].some(k => own(s, k))));
        readMap(doc, info.file, ctx);
      } else readMap(map, info.file, ctx);
      if (ctx.claudeProjects && folder && record(doc.projects)) {
        for (const k of Object.keys(doc.projects)) if (local(k) && key(path.resolve(k)) === key(folder)) {
          readMap(doc.projects[k]?.mcpServers, info.file, { ...ctx, scope: key(folder), projectLocal: true }); break;
        }
      }
    } catch (err) { warn(problem(err, 'Arquivo de configuração ilegível ou inválido.'), info.file); }
  }
  function chosenFile(p, ctx) {
    const fmt = { 'mcp.json': 'generic', '.mcp.json': 'generic', '.claude.json': 'claude', 'claude_desktop_config.json': 'claude', 'config.toml': 'codex' };
    const name = path.basename(p).toLowerCase();
    if (own(fmt, name)) config(p, { ...ctx, format: fmt[name] });
  }
  function locations(dir, specs, options = {}) {
    if (!dir) return;
    for (const [rel, origin, format, extra] of specs) {
      const ctx = { origin, format, ...options, ...extra };
      if (baseOnly && !ctx.base && !ctx.native) continue;
      const p = path.join(dir, rel);
      if (format) config(p, ctx); else walk(p, ctx);
    }
  }
  function claudePackage({ dir, name, rank }, rowLimit) {
    const physical = locate(dir, false);
    requireThat(physical?.st.isDirectory(), INSTALL);
    const pluginRoot = physical.file, manifest = locate(path.join(pluginRoot, '.claude-plugin/plugin.json'), false);
    const m = manifest ? parseJson(readFile(manifest, CONFIG_BYTES), false) : {};
    requireThat(record(m) && (m.name === undefined || m.name === name), INSTALL);
    if (manifest) sources.add(manifest.file);
    const requiresClient = ['userConfig', 'dependencies'].some(k => own(m, k) &&
      (!(record(m[k]) || Array.isArray(m[k])) || Object.keys(m[k]).length > 0));
    const ctx = { origin: `Claude Code · ${name}`, pluginRoot, projectLocal: rank > 1, scope: rank > 1 ? key(folder) : '',
      format: 'claude', skillDepth: 1, rowLimit, requiresClient };
    const declared = (value, use) => {
      if (value === undefined) return;
      const paths = Array.isArray(value) ? value : [value];
      if (paths.length > 64) warn(LIMIT, manifest.file);
      for (const rel of paths.slice(0, 64)) {
        if (--remainingDirs < 0 || full(ctx)) { warn(LIMIT, manifest.file); break; }
        try {
          const ref = locate(pluginPath(pluginRoot, rel), false);
          requireThat(ref, PREREQ); use(ref);
        } catch (err) { warn(problem(err, OPTIONS), manifest.file); }
      }
    };
    config(path.join(pluginRoot, '.mcp.json'), ctx);
    if (record(m.mcpServers)) readMap(m.mcpServers, manifest.file, ctx);
    else declared(m.mcpServers, ref => { requireThat(ref.st.isFile() && path.extname(ref.file) === '.json', OPTIONS); config(ref.file, ctx); });
    const skillsDir = path.join(pluginRoot, 'skills');
    walk(skillsDir, ctx);
    declared(m.skills, ref => {
      requireThat(ref.st.isDirectory(), OPTIONS);
      if (key(ref.file) !== key(skillsDir)) walk(ref.file, key(ref.file) === key(pluginRoot) ? { ...ctx, skillDepth: 0 } : ctx);
    });
  }
  function installedClaude() {
    const info = lookup(path.join(home, '.claude/plugins/installed_plugins.json'), false);
    if (!info) return;
    sources.add(info.file);
    try {
      const index = parseJson(readFile(info, CONFIG_BYTES), false);
      requireThat(record(index) && index.version === 2 && record(index.plugins), INSTALL);
      const ids = Object.keys(index.plugins).sort(), selected = [];
      const project = folder && lookup(folder, false)?.st.isDirectory() ? key(folder) : null;
      let remaining = 512;
      if (ids.length > 256) warn(LIMIT, info.file);
      for (const id of ids.slice(0, 256)) {
        const parts = id.split('@'), rows = index.plugins[id];
        if (parts.length !== 2 || !parts.every(pluginPart) || !Array.isArray(rows)) { warn(INSTALL, info.file); continue; }
        if (rows.length > 64 || rows.length > remaining) { warn(LIMIT, info.file); continue; }
        remaining -= rows.length;
        const [name, market] = parts;
        let best;
        for (const r of rows) {
          if (!record(r)) continue;
          let rank;
          if (r.scope === 'user' && !own(r, 'projectPath')) rank = 1;
          else if (['project', 'local'].includes(r.scope) && project && local(r.projectPath) && key(path.resolve(r.projectPath)) === project) rank = r.scope === 'local' ? 3 : 2;
          else continue;
          if (best && rank < best.rank) continue;
          const dir = pluginPart(r.version) && path.join(cache, market, name, r.version);
          if (!dir || !local(r.installPath) || key(path.resolve(r.installPath)) !== key(dir)) { warn(INSTALL, info.file); continue; }
          if (rank === best?.rank) { if (key(dir) !== key(best.dir)) best.ambiguous = true; }
          else best = { dir, name, rank };
        }
        if (best?.ambiguous) warn(INSTALL, info.file); else if (best) selected.push(best);
      }
      // A pasta aberta vem primeiro; nem um pacote gigantesco nem o conjunto de plugins pode dominar o catálogo.
      const ceiling = Math.min(4096, entries.length + 256), seen = new Set();
      for (const item of selected.sort((a, b) => b.rank - a.rank)) {
        if (seen.has(key(item.dir))) continue;
        if (--remainingDirs < 0 || remainingDirents <= 0 || remainingBytes <= 0 || entries.length >= ceiling) { warn(LIMIT, info.file); break; }
        try { claudePackage(item, Math.min(ceiling, entries.length + 64)); seen.add(key(item.dir)); }
        catch (err) { warn(problem(err, INSTALL), info.file); }
      }
    } catch (err) { warn(problem(err, INSTALL), info.file); }
  }
  function atDepth(start, levels, use) {
    const dir = lookup(start, false);
    if (!dir?.st.isDirectory()) return;
    if (--remainingDirs < 0) { warn(LIMIT); return; }
    if (!levels) return use(dir.file);
    for (const d of children(dir.file)) if (d.isDirectory() && !d.name.startsWith('.')) atDepth(path.join(dir.file, d.name), levels - 1, use);
  }

  locations(home, [['.pi-estudio/agent/mcp.json', 'Estúdio', 'pi', { native: true }]]);
  locations(folder, [['.pi/mcp.json', 'Pi (projeto)', 'pi', { native: true }]], { projectLocal: true });
  locations(home, [['.pi-estudio/skills', 'Estúdio', null, { base: true }]], { links: true });
  locations(home, [
    ['.pi/agent/mcp.json', 'Pi', 'pi'],
    ['.claude.json', 'Claude Code', 'claude', { claudeProjects: true }], ['.claude/mcp.json', 'Claude Code', 'claude'],
    ['.cursor/mcp.json', 'Cursor', 'cursor'], ['.codex/config.toml', 'Codex', 'codex'],
  ]);
  locations(roaming, [['Claude/claude_desktop_config.json', 'Claude Desktop', 'claude'], ['Code/User/mcp.json', 'VS Code', 'vscode'],
    ['Code - Insiders/User/mcp.json', 'VS Code Insiders', 'vscode']]);
  if (roaming && !baseOnly) atDepth(path.join(roaming, 'Code/User/profiles'), 1, dir => locations(dir, [['mcp.json', 'VS Code', 'vscode']]));

  const projectConfigs = [['.mcp.json', 'Claude Code', 'claude'], ['.claude/mcp.json', 'Claude Code', 'claude'],
    ['.vscode/mcp.json', 'VS Code', 'vscode'], ['.codex/config.toml', 'Codex', 'codex'], ['.cursor/mcp.json', 'Cursor', 'cursor']];
  const commonSkills = [['.claude/skills', 'Claude Code'], ['.codex/skills', 'Codex'], ['.cursor/skills', 'Cursor'], ['.agents/skills', 'Agent Skills']];
  const projectSkills = [...commonSkills, ['.pi/skills', 'Pi'], ['.github/skills', 'VS Code'], ['skills', 'Projeto']];
  locations(folder, projectConfigs, { projectLocal: true });
  locations(home, [['.pi-estudio/agent/skills', 'Estúdio'], ...commonSkills,
    ['.pi/agent/skills', 'Pi'], ['.cursor/skills-cursor', 'Cursor']], { links: true });
  if (roaming && !baseOnly) atDepth(path.join(roaming, 'OhMyGame/data/plugin-store/packages'), 3, dir => locations(dir, [['skills', 'OhMyGame']]));
  locations(folder, projectSkills, { projectLocal: true });
  for (const dir of manualSkills) {
    if (!local(dir)) continue;
    const file = lookup(path.join(dir, 'SKILL.md'), false);
    if (file) addSkill(file, { origin: 'Biblioteca' });
  }
  if (folder && !baseOnly) { const i = lookup(path.join(folder, 'SKILL.md'), false); if (i) { sources.add(folder); addSkill(i, { origin: 'Projeto', projectLocal: true }); } }
  if (!baseOnly && Array.isArray(roots)) {
    if (roots.length > 32) warn(LIMIT);
    for (const v of new Set(roots.slice(0, 32))) {
      const dir = root(v); if (!dir) continue;
      const info = lookup(dir, false), ctx = { origin: 'Pasta escolhida', chosen: true, projectLocal: within(folder, dir) };
      if (!info) { warn('Pasta escolhida não encontrada ou inacessível.', dir); continue; }
      if (info.st.isDirectory()) {
        locations(dir, [['.pi/mcp.json', 'Pi', 'pi'], ...projectConfigs, ...projectSkills], ctx);
        walk(dir, ctx, true);
      } else if (info.st.isFile()) {
        if (path.basename(dir).toLowerCase() === 'skill.md') { sources.add(dir); addSkill(info, ctx); } else chosenFile(dir, ctx);
      }
    }
  }
  if (home && !baseOnly) installedClaude(); // fontes novas não consomem o orçamento da base, do projeto ou das escolhas explícitas
  for (const e of entries) if (e.definition) {
    const slug = e.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20).replace(/_+$/, '');
    let n = `estudio_${slug}_${e.id.slice(4)}`;
    while (usedServers.has(namespace(n))) n += '_';
    usedServers.add(namespace(n)); e.server = n;
  }
  return { entries, sources: [...sources], warnings: [...warnings] };
}

module.exports = { scan, normalizeManual: raw => normalize(raw, { format: 'generic', native: false, restricted: true, projectLocal: false }) };
