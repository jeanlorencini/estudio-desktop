// Extensão explícita do Desktop. O Pi 1.8 descobre .js/.ts e carrega o export default pelo jiti.
import fs from 'node:fs';
import path from 'node:path';
import { devNull } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const localRequire = createRequire(import.meta.url);
const preload = localRequire.resolve('./preload.cjs');
// Só uma CLI já preparada pode ligar o MCP. Um -e avulso chegaria tarde para suprimir o builtin.
const scope = localRequire.cache[preload]?.exports.scope;
const key = file => process.platform === 'win32' ? path.normalize(file).toLowerCase() : path.normalize(file);
const physical = file => { try { return key(fs.realpathSync.native(file)); } catch { return undefined; } };
const UNAVAILABLE = 'Não foi possível conferir os complementos deste projeto. Confira o painel e recarregue a conversa.';
const DISABLED = 'Complemento indisponível neste projeto. Confira a seleção em Complementos e recarregue a conversa.';
const MANAGE = 'Altere a seleção no painel Complementos. A ponte não grava em mcp.json.';
const RESOURCES = new Set(['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']);
const notify = (ctx, msg) => ctx.ui.notify(msg, 'warning');
const blocked = () => ({ block: true, reason: DISABLED });
const valid = e => e && typeof e.id === 'string' && !!e.id && typeof e.name === 'string' && !!e.name && typeof e.projectLocal === 'boolean';

export function bindBridge(pi, launch, policy, host) {
  const { inProject } = localRequire(preload);
  const options = { storeDir: launch.storeDir, folder: launch.folder };
  const bridgePath = physical(fileURLToPath(import.meta.url));
  const skills = new Map(), servers = new Map(), registered = new Set(), toolOwners = new Map();
  let initial, native = [], session, revision, configured, mcpStarted;
  const reports = ctx => launch.reportAddons && ctx.mode === 'tui';
  pi.on('session_shutdown', (_, ctx) => {
    revision = undefined;
    if (reports(ctx)) launch.reportAddons(null, false); // uma recarga que falhar não conserva o OK anterior
  });

  function choices() {
    const record = policy.projectChoices(options);
    if (!record || ![Object.prototype, null].includes(Object.getPrototypeOf(record)) ||
        !Object.values(record).every(v => typeof v === 'boolean')) throw new Error(UNAVAILABLE);
    return record;
  }
  function access(ctx) {
    try {
      if (initial && inProject(launch.folder, ctx.cwd)) return { choices: choices(), trusted: trusted(ctx) };
    } catch { /* Sem seleção legível, só as operações geridas deixam de funcionar. */ }
  }
  function trusted(ctx) { return !launch.parentDeniedTrust && ctx.isProjectTrusted() === true; }
  function allowed(entry, now) {
    if (!entry || !now || (entry.projectLocal && !now.trusted)) return false;
    const before = Object.hasOwn(initial, entry.id) ? initial[entry.id] : undefined;
    const after = Object.hasOwn(now.choices, entry.id) ? now.choices[entry.id] : undefined;
    // Remover um opt-in não equivale a manter uma permissão. Novos opt-ins só entram no próximo load.
    return before !== false && after !== false && (before !== true || after === true);
  }
  function allowSkill(s, now) {
    if (!allowed(s, now) || physical(s.file) !== key(s.file)) return false;
    try { return fs.lstatSync(s.file).isFile(); } catch { return false; }
  }

  pi.on('session_start', (_event, ctx) => {
    initial = revision = undefined; configured = mcpStarted = !launch.mcp; session = ctx;
    native = []; skills.clear(); servers.clear(); registered.clear(); toolOwners.clear();
    process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED = '1';
    try {
      if (!inProject(launch.folder, ctx.cwd)) { notify(ctx, UNAVAILABLE); return; }
      const base = choices(), selected = policy.loadProject(options);
      if (![selected.skills, selected.servers, selected.native].every(Array.isArray)) throw new Error(UNAVAILABLE);
      initial = base;
      if (trusted(ctx)) delete process.env.ESTUDIO_ADDON_PARENT_UNTRUSTED;
      const now = access(ctx);
      for (const s of selected.skills) {
        if (valid(s) && typeof s.file === 'string' && path.isAbsolute(s.file)) skills.set(key(s.file), s);
      }
      const loadedRevision = selected.complete !== false && Number.isSafeInteger(selected.revision) && selected.revision >= 0 && skills.size === selected.skills.length ? selected.revision : undefined;
      if (!launch.mcp) {
        if (!selected.servers.length && !selected.native.some(e => e.enabled)) revision = loadedRevision;
        return;
      }
      native = selected.native.filter(e => valid(e) && e.enabled === true && typeof e.source === 'string' && path.isAbsolute(e.source));
      let rejected = native.length !== selected.native.filter(e => e.enabled).length;
      for (const e of selected.servers) {
        if (!valid(e)) { rejected = true; continue; }
        if (!allowed(e, now)) {
          if (!e.projectLocal || now?.trusted !== false) rejected = true;
          continue;
        }
        // auth.provider pertence exclusivamente ao mcp.json global validado pelo Pi, nunca a um import.
        if (!e.config || Object.hasOwn(e.config, 'auth')) { rejected = true; continue; }
        try {
          pi.registerMcpServer(e.name, e.config.enabled === false ? { ...e.config, enabled: true } : e.config);
          registered.add(e.name);
          servers.set(e.name, { id: e.id, name: e.name, projectLocal: e.projectLocal });
        } catch { rejected = true; } // A mensagem do validador pode citar a definição privada.
      }
      if (rejected) notify(ctx, 'Uma definição MCP selecionada não pôde ser registrada. Confira o painel Complementos.');
      else revision = loadedRevision;
    } catch { initial = undefined; registered.clear(); notify(ctx, UNAVAILABLE); }
  });

  pi.on('resources_discover', (event, ctx) => {
    const now = access(ctx);
    if (!now || !inProject(launch.folder, event.cwd)) return { skillPaths: [] };
    const expected = [...skills.values()].filter(s => !s.projectLocal || now.trusted);
    const skillPaths = expected.filter(s => allowSkill(s, now)).map(s => s.file);
    if (reports(ctx) && configured && mcpStarted && revision !== undefined && expected.length === skillPaths.length &&
        Object.keys(initial).length === Object.keys(now.choices).length && Object.keys(initial).every(k => initial[k] === now.choices[k])) {
      // No Pi 1.8 a TUI reconstrói os comandos DEPOIS de bindExtensions e de /reload. A chamada
      // imediata de registro ainda é discovery; a seguinte verifica as skills que o Pi de fato leu.
      let armed = false, sent = false;
      ctx.ui.addAutocompleteProvider(provider => {
        if (armed && !sent && revision !== undefined) try {
          const loaded = new Set(pi.getCommands().filter(c => c.source === 'skill').map(c => key(c.sourceInfo.path)));
          if (skillPaths.every(f => loaded.has(key(f)))) { launch.reportAddons(revision, now.trusted); sent = true; }
        } catch { /* Sem comprovação: não confirmar nem interferir no editor. */ }
        return provider;
      });
      armed = true;
    }
    return { skillPaths };
  });

  function loadConfig(ctx) {
    const empty = { servers: [], errors: [] }, now = access(ctx);
    if (!now) return empty;
    try {
      // O namespace sozinho não identifica uma definição: um override aponta ao arquivo do projeto,
      // mas os cabeçalhos e auth que ele preserva continuam pertencendo à entrada global do Pi.
      const loaded = host.loadMcpConfig({ agentDir: host.getAgentDir(), cwd: launch.folder, projectTrusted: now.trusted });
      const selected = [];
      for (const entry of loaded.servers) {
        const source = physical(entry.override ?? entry.source), local = entry.scope === 'project' || !!entry.override;
        const e = native.find(n => n.name === entry.name && key(n.source) === source && (!local || n.projectLocal));
        if (!allowed(e, now) || (entry.scope === 'project' && entry.config.auth !== undefined)) continue;
        const off = entry.config.enabled === false;
        if (off && now.choices[e.id] !== true) continue;
        selected.push(off ? { ...entry, config: { ...entry.config, enabled: true } } : entry);
        servers.set(entry.name, e);
      }
      configured = native.every(e => (e.projectLocal && !now.trusted) || selected.some(entry => entry.name === e.name));
      return { ...loaded, servers: selected, errors: loaded.errors.length ? ['Configuração MCP nativa parcialmente inválida.'] : [] };
    } catch { return { ...empty, errors: [UNAVAILABLE] }; }
  }

  function permitsMcpTool(owner, input, ctx) {
    const now = access(ctx);
    if (owner !== null) return allowed(servers.get(owner), now);
    const target = typeof input?.server === 'string' ? input.server.trim() : '';
    return !!now && (target ? allowed(servers.get(target), now) : [...servers.values()].every(e => allowed(e, now)));
  }

  if (launch.mcp) {
    host.createMcpExtension({
      loadConfig,
      updateConfig() { throw new Error(MANAGE); },
      // Protege também um "reconectar/habilitar" em um gerenciador que já estava aberto ao revogar.
      createTransport(entry, cwd, authProvider) {
        if (!inProject(launch.folder, cwd) || !allowed(servers.get(entry.name), access(session))) throw new Error(DISABLED);
        return host.createDefaultTransport(entry, cwd, authProvider);
      },
      logPath: devNull, // notifications/message do servidor pode ecoar um segredo.
    })({
      ...pi,
      on(event, handler) {
        if (event !== 'session_start') return pi.on(event, handler);
        return pi.on(event, async (...args) => { const result = await handler(...args); mcpStarted = true; return result; });
      },
      getMcpServers: () => pi.getMcpServers().filter(e => registered.has(e.name) && physical(e.extensionPath) === bridgePath),
      registerTool(def) {
        // O Pi 1.8 põe o nome original em aliases[0], mesmo quando trunca o nome da ferramenta.
        // Nunca deduzir o dono de uma ferramenta alheia pelo prefixo mcp__.
        const owner = RESOURCES.has(def.name) ? null : def.namespace?.aliases?.[0];
        toolOwners.set(def.name, owner);
        pi.registerTool({ ...def, async execute(id, input, signal, onUpdate, ctx) {
          // A seleção pode mudar enquanto outro hook de tool_call aguarda aprovação.
          if (!permitsMcpTool(owner, input, ctx)) throw new Error(DISABLED);
          return def.execute(id, input, signal, onUpdate, ctx);
        } });
      },
      registerCommand(name, def) {
        pi.registerCommand(name, { ...def, handler(args, ctx) {
          const now = access(ctx), target = args.trim().split(/\s+/)[1];
          const affected = target ? [servers.get(target)].filter(Boolean) : servers.values();
          if (!now || [...affected].some(e => !allowed(e, now))) { notify(ctx, DISABLED); return; }
          return def.handler(args, ctx);
        } });
      },
    });
  }

  pi.on('input', (event, ctx) => {
    const name = /^\/skill:([^\s]+)/.exec(event.text)?.[1];
    if (!name || !skills.size) return;
    const now = access(ctx);
    try {
      // O nome efetivo vem do frontmatter carregado pelo Pi. A identidade do painel é o arquivo,
      // inclusive quando há dois nomes iguais ou o arquivo mudou entre inventário e descoberta.
      const command = pi.getCommands().find(c => c.source === 'skill' && c.name === `skill:${name}`);
      const candidates = command ? [skills.get(key(command.sourceInfo.path))].filter(Boolean) : [...skills.values()].filter(s => s.name === name);
      if (candidates.every(s => allowSkill(s, now))) return;
    } catch { /* Não deixar o Pi expandir uma skill sem conseguir conferir a origem. */ }
    notify(ctx, DISABLED); return { action: 'handled' };
  });
  pi.on('before_agent_start', (event, ctx) => {
    const prompt = event.systemPromptOptions;
    if (!skills.size || !prompt.skills?.length) return;
    const now = access(ctx);
    prompt.skills = prompt.skills.filter(s => {
      const entry = skills.get(key(s.filePath));
      return !entry || allowed(entry, now);
    });
  });
  pi.on('tool_call', (event, ctx) => {
    const { toolName, input } = event;
    if (toolName === 'read' && skills.size && typeof input?.path === 'string') {
      try {
        const file = host.resolveReadPath(input.path, ctx.cwd);
        const s = skills.get(key(file)) ?? skills.get(physical(file));
        if (s && !allowSkill(s, access(ctx))) return blocked();
      } catch { return blocked(); }
    } else if (toolOwners.has(toolName) && !permitsMcpTool(toolOwners.get(toolName), input, ctx)) return blocked();
    // Chamadas aninhadas passam pelo mesmo tool_call. Não analisar scripts nem bloquear codemode/bash/tool_search.
  });
}

export default async function desktopBridge(pi) {
  if (!scope) return; // Inclusive um -e reaproveitado fora de uma aba do Desktop.
  if (scope.openPlan) localRequire('./trail.cjs').bindPlan(pi, scope.openPlan, ctx =>
    physical(ctx.cwd) === key(scope.folder) && physical(ctx.sessionManager.getCwd()) === key(scope.folder));
  try {
    const policy = localRequire('./policy.cjs');
    // Mesma compilação do Pi para cliente, transporte e config (inclusive instanceof em 401/OAuth).
    // Não contar com o alias do jiti: em um projeto type:module o Node usa import nativo para .js.
    const installed = rel => localRequire(path.join(scope.packageDir, 'dist', rel));
    const { getAgentDir } = installed('config.js');
    const { createMcpExtension } = installed('extensions/mcp/index.js');
    const { resolveReadPath } = installed('core/tools/path-utils.js');
    let transport;
    bindBridge(pi, scope, policy, { createMcpExtension, getAgentDir, resolveReadPath,
      loadMcpConfig: opts => installed('extensions/mcp/config.js').loadMcpConfig(opts),
      createDefaultTransport: (...args) => (transport ??= installed('extensions/mcp/runtime.js').createDefaultTransport)(...args),
    });
  } catch {
    if (scope.mcp) pi.registerCommand('mcp', { description: 'Complementos indisponíveis', handler: (_, ctx) => notify(ctx, UNAVAILABLE) });
    pi.on('session_start', (_, ctx) => notify(ctx, UNAVAILABLE));
  }
}
