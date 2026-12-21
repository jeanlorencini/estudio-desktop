import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { AGENT_REACH_WHEEL, prepareAgentReach, prepareYoutubeJs, seedProfile } from "./setup.mjs";

const read = (path) => readFileSync(path, "utf8");
const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "Estudio setup "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const profile = join(home, ".pi-estudio");
  const runtime = join(profile, "runtime");
  const input = {
    home,
    localAppData: join(home, "AppData", "Local"),
    node: join(home, "Node % LTS", "node.exe"),
    entries: {
      dir: runtime,
      pi: join(runtime, "node_modules", "pi", "cli.js"),
      codegraph: join(runtime, "node_modules", "codegraph", "npm-shim.js"),
      playwright: join(runtime, "node_modules", "playwright", "cli.js"),
    },
  };
  return { input, profile, launcher: join(home, ".local", "bin", "estudio.cmd") };
}

test("cria só o perfil distribuível e o lançador, sem depender de um Pi global", (t) => {
  const { input, profile, launcher } = fixture(t);
  const result = seedProfile(input);
  assert.equal(result.launcherCreated, true);
  assert.equal(result.bgdesk, null);
  const repeated = seedProfile(input);
  assert.equal(repeated.launcherCreated, false);
  assert.equal(repeated.launcherMatches, true);
  assert.deepEqual(readdirSync(join(profile, "agent")).sort(), ["agents", "mcp.json", "models.json", "settings.json"]);
  const settings = JSON.parse(read(join(profile, "agent", "settings.json")));
  assert.deepEqual(settings.enabledModels, ["**"]);
  assert.equal(settings.defaultThinkingLevel, "medium");
  const models = JSON.parse(read(join(profile, "agent", "models.json")));
  assert.equal(models.providers.cliproxy.apiKey, "$ESTUDIO_CLIPROXY_API_KEY");
  const mcp = JSON.parse(read(join(profile, "agent", "mcp.json"))).mcpServers;
  assert.deepEqual(mcp.playwright.args.slice(1), ["--headless", "--isolated", "--browser", "msedge"]);
  assert.equal(mcp.codegraph.command, input.node);
  assert.equal(mcp.bgdesk, undefined);
  // Playwright carrega pelo tool_search; o codegraph, usado no início de toda mudança, fica declarado.
  assert.equal(mcp.playwright.exposure, "deferred");
  assert.match(mcp.playwright.description, /tool_search/);
  assert.equal(mcp.codegraph.exposure, "direct");

  const cmd = read(launcher);
  assert.match(cmd, /set "NODE=.*Node %% LTS/);
  assert.match(cmd, /--no-extensions -e "%ESTUDIO%\\extensions\\mcp-sob-demanda\\index.ts" -e builtin:tool-search/);
  assert.match(cmd, /pi-session-hud\.ts/);
  assert.match(cmd, /extensions\\sessao-paralela\.ts/);
  assert(existsSync(join(profile, "extensions", "sessao-paralela-core.ts")));
  assert.match(cmd, /extensions\\compactar-pausa\.ts/);
  assert(existsSync(join(profile, "extensions", "compactar-pausa-core.ts")));
  assert.match(cmd, /--no-prompt-templates --prompt-template "%ESTUDIO%\\prompts"/);
  assert.deepEqual(readdirSync(join(profile, "prompts")).sort(), ["atualizar.md", "elegante.md", "entrevista.md", "passagem.md", "prove.md", "revisar.md"]);
  assert.match(cmd, /extensions\\atualizacoes\.ts/);
  assert(existsSync(join(profile, "extensions", "atualizacoes-core.ts")));
  assert.match(cmd, /extensions\\memoria\.ts/);
  assert(existsSync(join(profile, "extensions", "memoria-core.ts")));
  assert(!existsSync(join(profile, "memoria.json"))); // a memória é pessoal: o setup não a configura
  assert.match(cmd, /extensions\\pesquisa-web\.ts/);
  assert(existsSync(join(profile, "extensions", "pesquisa-web-core.ts")));
  assert.match(cmd, /extensions\\celular\.ts/);
  assert(existsSync(join(profile, "extensions", "celular-core.ts")));
  assert.match(cmd, /extensions\\identidade\.ts/);
  assert(existsSync(join(profile, "extensions", "identidade-core.ts")));
  assert.match(cmd, /^set "PI_SKIP_VERSION_CHECK=1"$/m);
  assert.match(cmd, /--append-system-prompt "%ESTUDIO%\\prompt\.md" %EXTRA%/);
  assert.doesNotMatch(cmd, /@@|rate-limit-retry|^\s+--model /m);
  assert.equal(cmd.replaceAll("\r\n", "").includes("\n"), false);
  assert(existsSync(join(profile, "skills", "estudio", "SKILL.md")));
  assert(!existsSync(join(profile, "extensions", "plan.check.ts")));
  // Lançador do Agent-Reach isolado (YouTube e Reddit no web_search), sem o npm global no PATH.
  assert.match(read(join(profile, "agent-reach", "agent-reach.cmd")), /set "USERPROFILE=%AR%home"[\s\S]*%APPDATA%\\npm/);
});

test("instala o Agent-Reach só na pasta do perfil, fixado por versão e hash, e nunca roda o setup dele", (t) => {
  const { profile } = fixture(t);
  const calls = [];
  const run = (cmd, args, opts) => { calls.push({ cmd, args, env: opts.env }); return { status: 0 }; };
  assert.equal(prepareAgentReach(profile, { uv: null, run }).status, "sem-uv");
  assert.equal(calls.length, 0);
  const r = prepareAgentReach(profile, { uv: "C:\\uv\\uv.exe", run });
  assert.equal(r.status, "instalado");
  const dir = join(profile, "agent-reach");
  assert.deepEqual(calls.map((c) => c.args.slice(0, 2)), [["venv", "--quiet"], ["pip", "install"]]);
  assert(calls[1].args.includes(`agent-reach @ ${AGENT_REACH_WHEEL.url}#sha256=${AGENT_REACH_WHEEL.sha256}`));
  assert.match(AGENT_REACH_WHEEL.url, /releases\/download\/v1\.6\.2\/agent_reach-1\.6\.2-py3-none-any\.whl$/);
  for (const c of calls) {
    assert.equal(c.env.UV_CACHE_DIR, join(dir, "uv-cache"));
    assert.equal(c.env.UV_NO_CONFIG, "1");
    assert.equal(c.env.UV_TOOL_DIR, join(dir, "uv-tools"));
  }
  assert(calls.every((c) => !c.args.some((a) => /^(tool|setup)$/.test(a))));
  // Já instalado: não mexe; falha do uv vira aviso, não erro do setup.
  put(join(dir, "venv", "Scripts", "agent-reach.exe"), "x");
  assert.equal(prepareAgentReach(profile, { uv: "C:\\uv\\uv.exe", run: () => assert.fail("não deveria rodar") }).status, "existente");
  rmSync(join(dir, "venv"), { recursive: true });
  assert.equal(prepareAgentReach(profile, { uv: "C:\\uv\\uv.exe", run: () => ({ status: 2 }) }).status, "falhou");
});

test("instala o YouTube.js só na pasta do perfil, pelo lockfile, com o cache do npm dentro dela", (t) => {
  const { profile } = fixture(t);
  const dir = join(profile, "youtubejs");
  const npm = join(profile, "npm-cli.js");
  put(npm, "");
  const calls = [];
  const run = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    put(join(dir, "node_modules", "youtubei.js", "package.json"), JSON.stringify({ version: "18.3.0" }));
    return { status: 0 };
  };
  assert.equal(prepareYoutubeJs(profile, { npmCli: null, run }).status, "sem-npm");
  assert.equal(prepareYoutubeJs(profile, { npmCli: npm, run }).status, "instalado");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, process.execPath);
  assert.equal(calls[0].cwd, dir);
  assert.deepEqual(calls[0].args.slice(0, 3), [npm, "ci", "--ignore-scripts"]);
  assert.equal(calls[0].args[calls[0].args.indexOf("--cache") + 1], join(dir, "npm-cache"));
  assert(!calls[0].args.some((a) => /^(-g|--global|--location=global)$/.test(a)));
  // Versão fixada no package.json e no lockfile copiados do clone.
  const pkg = JSON.parse(read(join(dir, "package.json")));
  assert.equal(pkg.dependencies["youtubei.js"], "18.3.0");
  assert.equal(JSON.parse(read(join(dir, "package-lock.json"))).packages["node_modules/youtubei.js"].version, "18.3.0");
  // Já instalado na versão fixada: não mexe. Outra versão: reinstala. Falha do npm vira aviso.
  assert.equal(prepareYoutubeJs(profile, { npmCli: npm, run: () => assert.fail("não deveria rodar") }).status, "existente");
  put(join(dir, "node_modules", "youtubei.js", "package.json"), JSON.stringify({ version: "17.0.0" }));
  assert.equal(prepareYoutubeJs(profile, { npmCli: npm, run }).status, "instalado");
  rmSync(join(dir, "node_modules"), { recursive: true });
  assert.equal(prepareYoutubeJs(profile, { npmCli: npm, run: () => ({ status: 1 }) }).status, "falhou");
});

test("repete a instalação sem alterar arquivos existentes, nem completar configuração pessoal", (t) => {
  const { input, profile, launcher } = fixture(t);
  const personal = new Map([
    [launcher, "launcher pessoal"],
    [join(profile, "minhas-instrucoes.md"), "instruções pessoais"],
    [join(profile, "agent", "settings.json"), "preferências pessoais, mesmo que inválidas"],
    [join(profile, "agent", "models.json"), "modelos pessoais"],
    [join(profile, "agent", "mcp.json"), "servidores pessoais"],
    [join(profile, "agent", "auth.json"), "credencial fictícia para testar preservação"],
    [join(profile, "agent", "sessions", "arquivo.jsonl"), "conversa fictícia"],
  ]);
  for (const [path, value] of personal) put(path, value);
  const first = seedProfile(input);
  const second = seedProfile(input);
  assert.equal(first.launcherCreated, false);
  assert.equal(second.launcherCreated, false);
  assert.equal(second.launcherMatches, false);
  assert(second.preserved > first.preserved);
  for (const [path, value] of personal) assert.equal(read(path), value, path);
});

test("registra BgDesk apenas no caminho absoluto conhecido, quando instalado", (t) => {
  const { input, profile } = fixture(t);
  const binary = join(input.localAppData, "Programs", "BgDesk", "bgdesk.exe");
  put(binary, "placeholder; nunca é executado no teste");
  assert.equal(seedProfile(input).bgdesk, binary);
  const { mcpServers } = JSON.parse(read(join(profile, "agent", "mcp.json")));
  assert.equal(mcpServers.bgdesk.command, binary);
  assert.deepEqual(mcpServers.bgdesk.args, ["mcp"]);
  assert.equal(mcpServers.bgdesk.timeout, 330);
});

test("recusa perfil relativo antes de escrever arquivos", () => {
  assert.throws(() => seedProfile({ home: "relativo" }), /USERPROFILE.*absoluta/);
});
