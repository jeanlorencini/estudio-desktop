import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { seedProfile } from "./setup.mjs";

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
  assert.match(cmd, /--no-extensions -e builtin:mcp -e builtin:tool-search/);
  assert.match(cmd, /pi-session-hud\.ts/);
  assert.match(cmd, /extensions\\sessao-paralela\.ts/);
  assert(existsSync(join(profile, "extensions", "sessao-paralela-core.ts")));
  assert.match(cmd, /extensions\\compactar-pausa\.ts/);
  assert(existsSync(join(profile, "extensions", "compactar-pausa-core.ts")));
  assert.match(cmd, /extensions\\pesquisa-web\.ts/);
  assert(existsSync(join(profile, "extensions", "pesquisa-web-core.ts")));
  assert.match(cmd, /^set "PI_SKIP_VERSION_CHECK=1"$/m);
  assert.match(cmd, /--append-system-prompt "%ESTUDIO%\\prompt\.md" %EXTRA%/);
  assert.doesNotMatch(cmd, /@@|rate-limit-retry|^\s+--model /m);
  assert.equal(cmd.replaceAll("\r\n", "").includes("\n"), false);
  assert(existsSync(join(profile, "skills", "estudio", "SKILL.md")));
  assert(!existsSync(join(profile, "extensions", "plan.check.ts")));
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
