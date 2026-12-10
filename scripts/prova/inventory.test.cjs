'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { scan, normalizeManual } = require('../../components/complementos/inventory.cjs');

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-inventory-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const [home, roaming, folder, extra] = ['home', 'roaming', 'Projeto A', 'Biblioteca'].map(s => path.join(tmp, s));
  for (const dir of [home, roaming, folder, extra]) fs.mkdirSync(dir);
  function put(dir, rel, data) {
    const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data)); return p;
  }
  function skill(dir, rel, name, desc = 'Uma descrição.') {
    return put(dir, path.join(rel, 'SKILL.md'), `\uFEFF---\r\nname: ${name}\r\ndescription: ${desc}\r\n---\r\n\nCorpo que não é metadado.\n`);
  }
  return { home, roaming, folder, extra, put, skill, scan: (roots = []) => scan({ home, roaming, folder, roots }) };
}
function get(inv, name) { const e = inv.entries.find(item => item.name === name); assert.ok(e, `Entrada esperada: ${name}`); return e; }
function noPayload(e) { assert.equal('definition' in e, false); }
function blocked(e) { assert.equal(typeof e.problem, 'string'); assert.equal(e.defaultEnabled, false); noPayload(e); }

const installed = '.claude/plugins/installed_plugins.json';
function plugin(f, name, scope = 'user', projectPath, version = '1.0.0') {
  const installPath = path.join(f.home, '.claude/plugins/cache/official', name, version);
  fs.mkdirSync(installPath, { recursive: true });
  return { scope, installPath, version, ...(projectPath && { projectPath }) };
}

test('plugins Claude: índice v2, escopo exato e origem pesquisável; uma skill sobre MCP não é um servidor', t => {
  const f = fixture(t), name = 'unreal-engine-skills-for-claude-code', secret = randomUUID();
  const ue = plugin(f, name, 'local', f.folder), other = plugin(f, 'elsewhere', 'project', f.extra);
  const shared = plugin(f, 'shared'), overridden = plugin(f, 'shared', 'project', f.folder, '2.0');
  f.skill(f.home, '.pi-estudio/skills/base', 'base'); const manual = f.skill(f.extra, 'manual', 'manual');
  f.put(ue.installPath, '.claude-plugin/plugin.json', { name, version: ue.version, description: secret });
  for (const [n, chars] of [['create-toolset', 1054], ['unreal-mcp', 1005], ['unreal-skill', 1041]]) f.skill(ue.installPath, `skills/${n}`, n, 'x'.repeat(chars));
  f.put(ue.installPath, 'README.md', 'MCP ' + secret); f.put(ue.installPath, 'hooks/hooks.json', { command: secret });
  f.skill(ue.installPath, 'fixtures/skills/no', 'no-fixture'); f.skill(ue.installPath, 'skills/not-a-skill/examples/no', 'no-example');
  f.skill(f.home, `.claude/plugins/cache/official/${name}/0.9/skills/stale`, 'obsolete');
  f.skill(f.home, `.claude/plugins/marketplaces/official/${name}/skills/listed`, 'marketplace');
  f.skill(other.installPath, 'skills/no', 'other-project'); f.skill(shared.installPath, 'skills/one', 'shared-user');
  f.skill(overridden.installPath, 'custom/one', 'shared-project'); f.put(overridden.installPath, '.claude-plugin/plugin.json', { skills: ['./custom/one'] });
  f.put(f.home, installed, { version: 2, plugins: { [`${name}@official`]: [ue, { ...ue, projectPath: f.extra }], 'shared@official': [shared, overridden], 'elsewhere@official': [other] } });
  const v = f.scan(); assert.deepEqual(v.warnings, []); assert.deepEqual(v.entries.map(e => e.name).sort(), ['base', 'create-toolset', 'shared-project', 'unreal-mcp', 'unreal-skill']);
  const hits = v.entries.filter(e => /unreal/i.test(`${e.name} ${e.origin} ${e.source}`)); assert.equal(hits.length, 3);
  for (const e of hits) { assert.equal(e.kind, 'skill'); assert.ok(e.skillFile); assert.match(e.origin, /unreal-engine/); assert.equal(e.projectLocal, true); assert.equal(e.defaultEnabled, false); }
  assert.ok(!JSON.stringify(v).includes(secret)); assert.ok(!JSON.stringify(v).includes('x'.repeat(1054))); assert.deepEqual(v, f.scan());
  assert.equal(v.entries[0].name, 'base'); assert.equal(get(v, 'shared-project').projectLocal, true);
  assert.match(get(v, 'create-toolset').detail, /1\.024/); assert.doesNotMatch(get(v, 'unreal-mcp').detail, /1\.024/);
  f.put(f.home, '.claude.json', { projects: { [f.folder]: { mcpServers: { 'unreal-mcp': { type: 'http', url: 'http://127.0.0.1/mcp' } } } } });
  const pair = f.scan().entries.filter(e => e.name === 'unreal-mcp'); assert.deepEqual(pair.map(e => e.kind).sort(), ['http', 'skill']);
  assert.ok(pair.find(e => e.kind === 'http').definition); assert.notEqual(pair[0].id, pair[1].id);
  const unbound = scan({ home: f.home, folder: f.roaming }); assert.deepEqual(unbound.entries.map(e => e.name), ['base', 'shared-user']);
  assert.equal(get(unbound, 'shared-user').projectLocal, false);
  const launch = scan({ home: f.home, folder: f.folder, manualSkills: [path.dirname(manual)], baseOnly: true });
  assert.deepEqual(launch.entries.map(e => e.name), ['base', 'manual']); assert.ok(!launch.sources.some(s => s.includes('installed_plugins')));
});

test('MCPs de plugin: só definições portáveis e locais verificadas; nenhuma interpolação ou valor privado na resposta', t => {
  const f = fixture(t), item = plugin(f, 'connect'), dir = item.installPath, root = '${CLAUDE_PLUGIN_ROOT}', secret = randomUUID();
  const marker = path.join(f.extra, 'nao-executar'), template = `${root}/dist/server.mjs`;
  const script = f.put(dir, 'dist/server.mjs', `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, '');`);
  f.put(f.extra, 'other.js', ''); fs.symlinkSync(f.extra, path.join(dir, 'shortcut'), process.platform === 'win32' ? 'junction' : 'dir');
  const plugins = { 'connect@official': [item] };
  if (process.platform === 'win32') plugins['connect@OFFICIAL'] = [item]; // mesmo pacote físico
  f.put(f.home, installed, { version: 2, plugins });
  f.put(dir, '.claude-plugin/plugin.json', { mcpServers: { inline: { command: 'node', args: [template], cwd: root } } });
  f.put(dir, '.mcp.json', { mcpServers: {
    real: { type: 'http', url: 'https://example.invalid/mcp' }, absent: { command: 'node', args: [`${root}/gone.js`] },
    adapter: { command: 'node', args: [template, '--client', 'claude-code'] }, unknown: { command: secret },
    outside: { command: 'node', args: [`${root}/../private.js`] }, junction: { command: 'node', args: [`${root}/shortcut/other.js`] },
    variable: { command: 'node', args: ['${env:SECRET_DIR}/server.js'] },
    header: { url: 'https://example.invalid/mcp', headers: { Authorization: secret } }, env: { command: 'node', args: [template], env: { A: '${UNSET}' } },
  } });
  const v = f.scan(), node = get(v, 'inline'); assert.equal(new Set(v.entries.map(e => e.id)).size, v.entries.length);
  assert.equal(node.definition?.args[0], fs.realpathSync.native(script)); assert.equal(node.definition.cwd, fs.realpathSync.native(dir));
  assert.ok(get(v, 'real').definition); assert.equal(node.defaultEnabled, false); assert.ok(!Object.keys(node).includes('definition'));
  for (const name of ['absent', 'adapter', 'unknown', 'outside', 'junction', 'variable', 'header', 'env']) blocked(get(v, name));
  blocked(get(f.scan([dir]), 'unknown')); // escolher a pasta do pacote não contorna os requisitos de importação
  const publicJson = JSON.stringify(v); for (const privateValue of [secret, template, 'example.invalid', '--client', '${UNSET}', 'server.mjs']) assert.ok(!publicJson.includes(privateValue));
  f.put(dir, 'servers/custom.json', { declared: { type: 'http', url: 'https://example.invalid/mcp' } });
  f.put(dir, '.claude-plugin/plugin.json', { mcpServers: ['./servers/custom.json', './.mcp.json'] });
  const explicit = f.scan(); assert.ok(get(explicit, 'declared').definition); assert.equal(explicit.entries.filter(e => e.name === 'real').length, 1);
  f.put(dir, '.claude-plugin/plugin.json', { userConfig: { needed: { required: true } }, mcpServers: './.mcp.json' });
  blocked(get(f.scan(), 'real')); assert.equal(fs.existsSync(marker), false);
  assert.throws(() => normalizeManual({ command: 'node', args: [template] }));
});

test('índice, versão, componentes físicos e limites: entradas forjadas não abrem outras árvores nem encobrem a base', t => {
  const f = fixture(t), marker = randomUUID(), outside = f.skill(f.extra, 'not-installed/skills/other', 'fora');
  const good = plugin(f, 'valid'), linked = plugin(f, 'linked'), stolen = plugin(f, 'stolen'), stale = plugin(f, 'stale');
  const target = path.dirname(path.dirname(path.dirname(outside)));
  fs.rmdirSync(linked.installPath); fs.symlinkSync(target, linked.installPath, process.platform === 'win32' ? 'junction' : 'dir');
  fs.symlinkSync(path.join(target, 'skills'), path.join(good.installPath, 'skills'), process.platform === 'win32' ? 'junction' : 'dir');
  f.put(target, 'server.json', { mcpServers: { outside: { command: marker } } });
  f.put(good.installPath, '.claude-plugin/plugin.json', { skills: ['../not-installed'], mcpServers: `./../${marker}/server.json` });
  f.skill(stolen.installPath, 'skills/other', 'borrowed'); f.skill(stale.installPath, 'skills/other', 'wrong-version');
  f.skill(f.home, '.pi-estudio/skills/base', 'base');
  const plugins = { 'valid@official': [good], 'linked@official': [linked], 'mismatch@official': [stolen], 'stale@official': [{ ...stale, version: '2' }],
    'escape@official': [{ ...good, installPath: target }], 'unc@official': [{ ...good, installPath: `//host/${marker}` }], 'orphan@official': [{ ...stolen, scope: 'project' }] };
  for (const index of [{ version: 2, plugins }, { version: 3, plugins }, ' '.repeat(2 * 1024 * 1024 + 1)]) {
    f.put(f.home, installed, index); const v = f.scan(); assert.deepEqual(v.entries.map(e => e.name), ['base']);
    assert.ok(v.warnings.length); assert.ok(!JSON.stringify(v).includes(marker)); assert.ok(!JSON.stringify(v).includes('not-installed'));
  }
});

test('uma coleção grande de plugins não desloca a base nem as origens específicas do projeto', t => {
  const f = fixture(t), exact = plugin(f, 'zz-unreal', 'project', f.folder), plugins = { 'zz-unreal@official': [exact] };
  f.skill(f.home, '.pi-estudio/skills/base', 'base'); f.skill(exact.installPath, 'skills/topic', 'toolset');
  f.put(f.home, '.cursor/mcp.json', { mcpServers: { ordinary: { command: 'demo' } } });
  const mcpServers = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`s${i}`, { url: 'https://example.invalid/mcp' }]));
  for (const n of ['a', 'b', 'c', 'd', 'e']) { const item = plugin(f, n); plugins[n + '@official'] = [item]; f.put(item.installPath, '.mcp.json', { mcpServers }); }
  f.put(f.home, installed, { version: 2, plugins }); const v = f.scan();
  assert.deepEqual(v.entries.slice(0, 3).map(e => e.name), ['base', 'ordinary', 'toolset']); assert.ok(v.warnings.some(w => w.includes('limite')));
  assert.equal(v.entries.filter(e => e.origin === 'Claude Code · a').length, 64); assert.equal(v.entries.length, 258);
  assert.deepEqual(v, f.scan());
});

test('descobre perfis, skills de projeto e pastas escolhidas; o caminho físico, não o nome, identifica a skill', t => {
  const f = fixture(t), privateText = randomUUID();
  const base = f.skill(f.home, '.pi-estudio/skills/base', 'revisao', '>\r\n  Linha 1.\r\n  Linha 2.');
  f.skill(f.home, '.claude/skills/other', 'revisao', JSON.stringify(privateText));
  f.skill(f.home, '.codex/skills/.system/example', 'codex-sistema');
  f.skill(f.home, '.agents/skills/tag', 'agents'); f.skill(f.home, '.cursor/skills/writing', 'escrita');
  f.skill(f.home, '.pi/agent/skills/pi', 'pi-global');
  f.skill(f.roaming, 'OhMyGame/data/plugin-store/packages/ohmygame/unreal-engine/1.0.2/skills/unreal-game', 'unreal-game');
  f.skill(f.folder, '.pi/skills/pi', 'pi-projeto'); f.skill(f.folder, '.github/skills/ci', 'ci');
  f.skill(f.extra, 'categoria/a', 'externa'); f.skill(f.extra, 'node_modules/oculta', 'vendorizada');
  f.put(f.home, '.pi-estudio/skills/invalid/SKILL.md', `---\nname: inválido\ndescription: !custom ${privateText}\n---\n`);
  const roots = [f.extra, path.dirname(base)], inv = f.scan(roots);
  assert.deepEqual(Object.keys(inv).sort(), ['entries', 'sources', 'warnings']);
  assert.deepEqual(inv.warnings, []);
  const copies = inv.entries.filter(e => e.name === 'revisao');
  assert.equal(copies.length, 2); assert.notEqual(copies[0].id, copies[1].id);
  assert.deepEqual(copies.map(e => e.defaultEnabled).sort(), [false, true]);
  const e = copies.find(x => x.defaultEnabled);
  assert.equal(e.origin, 'Estúdio'); assert.equal(e.skillFile, fs.realpathSync.native(base)); assert.equal(e.projectLocal, false);
  assert.equal(get(inv, 'unreal-game').origin, 'OhMyGame'); assert.equal(get(inv, 'escrita').origin, 'Cursor');
  assert.equal(get(inv, 'pi-global').projectLocal, false); assert.equal(get(inv, 'pi-projeto').projectLocal, true);
  for (const n of ['ci', 'pi-projeto', 'externa', 'codex-sistema', 'agents', 'unreal-game']) assert.equal(get(inv, n).defaultEnabled, false);
  assert.ok(!inv.entries.some(i => i.name === 'vendorizada')); assert.ok(!JSON.stringify(inv).includes(privateText));
  const invalid = inv.entries.find(i => i.source.endsWith(path.sep + 'invalid')); assert.ok(invalid); blocked(invalid);
  assert.equal(new Set(inv.entries.map(i => i.id)).size, inv.entries.length); assert.deepEqual(inv, f.scan(roots));
  for (const i of inv.entries) { assert.equal(i.kind, 'skill'); assert.match(i.id, /^skill[_:-][a-f0-9]+$/); assert.ok(path.isAbsolute(i.source)); noPayload(i); }
  assert.ok(inv.sources.every(s => path.isAbsolute(s))); assert.equal(new Set(inv.sources).size, inv.sources.length);
});

test('os imports têm nome de servidor e ID estáveis, parâmetros privados e seleção desligada', t => {
  const f = fixture(t), privateText = randomUUID();
  const mcp = servers => ({ mcpServers: servers });
  const base = f.put(f.home, '.pi-estudio/agent/mcp.json', mcp({ base: { command: 'node' }, parado: { command: 'demo', enabled: false } }));
  f.put(f.folder, '.pi/mcp.json', mcp({ local: { url: 'https://example.invalid/mcp' } }));
  f.put(f.home, '.pi/agent/mcp.json', mcp({ shared: { command: 'pi-global', args: ['a b'], exposure: 'deferred', enabled: false } }));
  const cc = f.put(f.home, '.claude.json', { mcpServers: { shared: { command: 'demo', args: ['a b', privateText], env: { SAMPLE: privateText } } },
    projects: { [f.folder.replaceAll('\\', '/')]: { mcpServers: { 'cliente-local': { command: 'demo' } } }, [f.extra]: { mcpServers: { alheio: { command: 'demo' } } } } });
  f.put(f.roaming, 'Claude/claude_desktop_config.json', mcp({ desktop: { command: 'demo', args: ['--in', 'sample'] } }));
  f.put(f.home, '.cursor/mcp.json', mcp({ cursor: { type: 'http', url: 'https://example.invalid/mcp?q=' + privateText, headers: { 'X-Demo': privateText } } }));
  f.put(f.roaming, 'Code/User/profiles/test/mcp.json', '{ // comentário\n "servers": {"editor": {"type":"http","url":"https://example.invalid/mcp","headers":{"X-Demo":"${env:EXAMPLE_DEMO}"},},},}');
  f.put(f.home, '.codex/config.toml', `[mcp_servers."servidor-toml"]\nurl = 'https://example.invalid/mcp'\nbearer_token_env_var = 'EXAMPLE_DEMO'\ntool_timeout_sec = 9\n[mcp_servers."servidor-toml".env_http_headers]\nX-Demo = 'EXAMPLE_OTHER'\n[mcp_servers."servidor-toml".http_headers]\nAccept = 'application/json'\n[mcp_servers.bin]\ncommand = 'node'\nargs = [\n 'dois termos',\n]\nenv_vars = ['EXAMPLE_DEMO']\n`);
  f.put(f.extra, '.pi/mcp.json', mcp({ escolhido: { command: 'demo' } }));
  const inv = f.scan([f.extra]); assert.deepEqual(inv.warnings, []);
  assert.ok(!JSON.stringify(inv).includes(privateText), 'a serialização do resultado é pública');
  assert.ok(!JSON.stringify(inv).includes('https://')); assert.ok(!inv.entries.some(i => i.name === 'alheio'));
  for (const n of ['base', 'parado', 'local']) {
    const i = get(inv, n); assert.equal(i.nativeName, n); assert.equal(i.server, n); noPayload(i); assert.equal(i.defaultEnabled, n !== 'parado');
  }
  assert.equal(get(inv, 'base').source, fs.realpathSync.native(base)); assert.equal(get(inv, 'local').projectLocal, true);
  const imports = inv.entries.filter(i => !i.nativeName);
  for (const i of imports) {
    assert.equal(i.problem, undefined); assert.ok(i.definition); assert.equal(i.defaultEnabled, false);
    assert.match(i.server, /^[a-zA-Z0-9_]+$/); assert.ok(!Object.keys(i).includes('definition')); assert.ok(path.isAbsolute(i.source));
  }
  assert.equal(new Set(inv.entries.map(i => i.server)).size, inv.entries.length);
  const copies = imports.filter(i => i.name === 'shared'); assert.equal(copies.length, 2); assert.notEqual(copies[0].id, copies[1].id);
  const claude = copies.find(i => i.source === fs.realpathSync.native(cc));
  assert.ok(claude.definition.args[1] === privateText && claude.definition.env.SAMPLE === privateText); // não imprimir valores em falha
  assert.equal(copies.find(i => i.origin === 'Pi').definition.exposure, 'deferred');
  assert.ok(get(inv, 'cursor').definition.url.endsWith(privateText)); assert.equal(get(inv, 'cliente-local').projectLocal, true);
  assert.equal(get(inv, 'escolhido').projectLocal, false); assert.equal(get(inv, 'desktop').origin, 'Claude Desktop');
  assert.deepEqual(get(inv, 'servidor-toml').definition.headers, { Accept: 'application/json', 'X-Demo': '${EXAMPLE_OTHER}', Authorization: 'Bearer ${EXAMPLE_DEMO}' });
  assert.equal(get(inv, 'servidor-toml').definition.timeout, 9); assert.deepEqual(get(inv, 'bin').definition.args, ['dois termos']);
  assert.equal(get(inv, 'bin').definition.env.EXAMPLE_DEMO, '${EXAMPLE_DEMO}'); assert.equal(get(inv, 'editor').definition.headers['X-Demo'], '${EXAMPLE_DEMO}');
  f.put(f.home, '.claude.json', mcp({ shared: { command: 'outro' } }));
  const next = f.scan().entries.find(i => i.source === claude.source && i.name === claude.name);
  assert.equal(next.id, claude.id); assert.equal(next.server, claude.server);
});

test('opções de autenticação, comandos de valor e prompts específicos nunca são descartados para tornar o import compatível', t => {
  const f = fixture(t), mark = randomUUID(), url = 'https://example.invalid/mcp';
  f.put(f.home, '.cursor/mcp.json', { mcpServers: { bang: { command: 'demo', env: { SAMPLE: '!' + mark } },
    helper: { url, headersHelper: mark }, malformado: { url, command: 'demo' }, legado: { type: 'sse', url },
    oauth: { url, oauth: { clientId: mark } }, ['https://example.invalid/' + mark]: { url } } });
  f.put(f.roaming, 'Code/User/mcp.json', { inputs: [{ type: 'promptString', id: 'valor', default: mark }], servers: {
    prompts: { url, headers: { 'X-Demo': '${input:valor}' } }, pasta: { command: 'demo', args: ['${workspaceFolder}'] },
    arquivo: { command: 'demo', envFile: mark }, editor: { url },
  } });
  f.put(f.folder, '.mcp.json', { mcpServers: { cred: { url, headers: { 'X-Demo': mark } }, env: { command: 'demo', env: { SAMPLE: mark } },
    consulta: { url: url + '?q=' + mark }, args: { command: 'demo', args: ['--api-key', mark] }, livre: { command: 'demo', args: ['--format', 'wide'] } } });
  f.put(f.folder, '.pi/mcp.json', { mcpServers: { provider: { url, auth: { provider: mark } } } });
  f.put(f.folder, '.codex/config.toml', `[mcp_servers.codexenv]\nurl='${url}'\nbearer_token_env_var='EXAMPLE_DEMO'`);
  f.put(f.home, '.pi/agent/mcp.json', { mcpServers: { outroPerfil: { url, auth: { provider: mark } } } });
  f.put(f.extra, 'mcp.json', { mcpServers: { escolhido: { url, headers: { 'X-Demo': mark } } } });
  const v = f.scan([f.extra]); assert.ok(!JSON.stringify(v).includes(mark));
  for (const n of ['bang', 'helper', 'malformado', 'legado', 'oauth', 'prompts', 'pasta', 'arquivo', 'cred', 'env', 'consulta', 'args', 'provider', 'codexenv', 'outroPerfil', 'escolhido']) blocked(get(v, n));
  for (const n of ['livre', 'editor']) { assert.ok(get(v, n).definition); assert.equal(get(v, n).problem, undefined); }
});

test('overrides nativos respeitam a base e o escopo; um override inválido não substitui o original', t => {
  const f = fixture(t), url = 'https://example.invalid/mcp';
  f.put(f.home, '.pi-estudio/agent/mcp.json', { mcpServers: { base: { url }, keep: { command: 'demo' }, replaced: { command: 'demo' } } });
  f.put(f.folder, '.pi/mcp.json', { mcpServers: { base: { enabled: false }, keep: { env: { SAMPLE: 'demo' } }, replaced: { url, 'x-estudio-addon-id': '0123456789abcdef' }, orphan: { enabled: true } } });
  const inv = f.scan(), global = inv.entries.find(e => e.name === 'keep' && !e.projectLocal);
  assert.ok(global.defaultEnabled); blocked(inv.entries.find(e => e.name === 'keep' && e.projectLocal)); blocked(get(inv, 'orphan'));
  const e = get(inv, 'base'); assert.equal(e.kind, 'http'); assert.equal(e.defaultEnabled, false); assert.equal(e.nativeName, 'base'); noPayload(e);
  assert.equal(inv.entries.filter(i => i.nativeName === 'base').length, 1);
  const replacements = inv.entries.filter(i => i.name === 'replaced'); assert.equal(replacements.length, 2);
  blocked(replacements.find(i => !i.projectLocal)); assert.equal(replacements.find(i => i.nativeName).kind, 'http');
  assert.equal(replacements.find(i => i.nativeName).legacyOwner, '0123456789abcdef');
});

test('segue links de skills do usuário pelo destino físico, nunca atravessa os links do projeto ou de pastas escolhidas', t => {
  const f = fixture(t), target = f.skill(f.extra, 'destino', 'ligada'), file = fs.realpathSync.native(target);
  const link = (dst, where) => { fs.mkdirSync(path.dirname(where), { recursive: true }); fs.symlinkSync(dst, where, process.platform === 'win32' ? 'junction' : 'dir'); };
  link(path.dirname(target), path.join(f.home, '.claude/skills/atalho'));
  link(path.dirname(target), path.join(f.home, '.agents/skills/segundo'));
  link(path.join(f.home, '.agents/skills'), path.join(f.home, '.agents/skills/ciclo'));
  f.skill(f.extra, 'proibido/skills/escape', 'nao-local'); f.put(f.extra, 'proibido/mcp.json', { mcpServers: { escape: { command: 'demo' } } });
  link(path.join(f.extra, 'proibido'), path.join(f.folder, '.pi'));
  link(path.join(f.extra, 'proibido/skills'), path.join(f.folder, '.agents/skills'));
  const chosen = path.join(f.extra, 'escolhida'); link(path.join(f.extra, 'proibido'), path.join(chosen, 'atalho'));
  const v = f.scan([chosen]); assert.deepEqual(v.entries.map(e => e.name), ['ligada']);
  assert.equal(v.entries[0].skillFile, file); assert.equal(v.entries[0].source, path.dirname(file)); assert.ok(v.warnings.length);
});

test('JSON ambíguo e formatos inválidos não encobrem entradas válidas de outra origem', t => {
  const f = fixture(t), marker = randomUUID(), url = 'https://example.invalid/mcp';
  f.put(f.roaming, 'Code/User/mcp.json', '{"servers":{"duplicado":{"url":"https://example.invalid/mcp","headers":{"X-Demo":"' + marker + '"},"headers":{}}}}');
  f.put(f.home, '.pi-estudio/agent/mcp.json', { mcpServers: { Maiusculo: { url }, maiusculo: { url }, 'a-b': { url }, a_b: { url } } });
  f.put(f.folder, '.cursor/mcp.json', { mcpServers: { rota: { url: url + '/' + marker }, privado: { command: 'demo', args: ['--env-file', 'example'] } } });
  const v = f.scan(); assert.ok(v.warnings.length); assert.ok(!JSON.stringify(v).includes(marker));
  assert.ok(!v.entries.some(e => e.name === 'duplicado'));
  for (const n of ['Maiusculo', 'maiusculo', 'a-b']) assert.equal(get(v, n).defaultEnabled, true);
  for (const n of ['a_b', 'rota', 'privado']) blocked(get(v, n));
});

test('limita tamanho e profundidade, omite mensagens dos parsers e não grava ao descobrir', t => {
  const f = fixture(t), privateText = randomUUID();
  const broken = f.put(f.roaming, 'Code/User/mcp.json', '{"servers": {"bad":' + privateText);
  f.put(f.home, '.codex/config.toml', '[mcp_servers.' + privateText);
  f.put(f.home, '.claude/mcp.json', ' '.repeat(2 * 1024 * 1024 + 1));
  const huge = f.put(f.home, '.pi-estudio/skills/huge/SKILL.md', ' '.repeat(1024 * 1024 + 1));
  f.skill(f.extra, 'a/b/c/d/e/f/g/h', 'profunda'); f.skill(f.extra, 'perto', 'perto');
  const before = fs.statSync(broken), beforeTree = fs.readdirSync(f.home, { recursive: true });
  const v = f.scan([f.extra, 'https://example.invalid/']);
  assert.ok(v.warnings.length >= 3); assert.ok(!JSON.stringify(v).includes(privateText));
  blocked(v.entries.find(e => e.source === path.dirname(huge))); assert.ok(!v.entries.some(e => e.name === 'profunda'));
  assert.equal(get(v, 'perto').kind, 'skill'); assert.equal(fs.statSync(broken).mtimeMs, before.mtimeMs); assert.deepEqual(fs.readdirSync(f.home, { recursive: true }), beforeTree);
});
