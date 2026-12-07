import { spawnSync } from "node:child_process";
import {
  constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const template = fileURLToPath(new URL("../perfil/", import.meta.url));
const runtimeTemplate = join(template, "runtime");
const runtimeFiles = ["package.json", "package-lock.json"];
const packages = [
  ["@earendil-works/pi-coding-agent", "pi", "pi"],
  ["@colbymchenry/codegraph", "codegraph", "codegraph"],
  ["@playwright/mcp", "playwright-mcp", "playwright"],
  ["@tmustier/pi-session-hud", null, "hud"],
];
const versionedFiles = [
  "prompt.md", "minhas-instrucoes.md", "NOTICE.md", "LICENSE-ohmygame.txt", "LICENSE-pi.txt",
  join("agent", "settings.json"),
];
const versionedTrees = ["skills", "extensions", join("agent", "agents")];
const help = `Uso: npm.cmd run setup

Prepara o perfil do Estúdio para o usuário atual do Windows. Não substitui
arquivos existentes, nem copia chaves ou conversas. Requer Node.js 22.19+ de 64 bits.
O Desktop e o login no provedor são etapas separadas. Veja README.md.`;

const readText = (path) => readFileSync(path, "utf8");
const readJson = (path) => JSON.parse(readText(path));
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() === true;

function profileDirectory(home) {
  if (!isAbsolute(home ?? "")) {
    throw new Error("USERPROFILE não aponta para uma pasta absoluta. Abra o terminal da sua conta do Windows e tente novamente.");
  }
  return join(home, ".pi-estudio");
}

function findRuntimeEntries(dir) {
  const expected = readJson(join(runtimeTemplate, "package.json")).dependencies;
  const result = { dir };
  for (const [name, bin, key] of packages) {
    const root = join(dir, "node_modules", name);
    const manifest = readJson(join(root, "package.json"));
    if (manifest.version !== expected[name]) throw new Error(`Versão incorreta de ${name}.`);
    const entry = bin ? manifest.bin?.[bin] : "pi-session-hud.ts";
    if (typeof entry !== "string" || isAbsolute(entry)) throw new Error(`Entrada inválida de ${name}.`);
    const path = resolve(root, entry);
    if (!path.startsWith(root + sep) || !isFile(path)) throw new Error(`Não encontrei a entrada de ${name}.`);
    result[key] = path;
  }
  return result;
}

function existingRuntime(dir) {
  try {
    for (const name of runtimeFiles) {
      const normalized = (root) => readText(join(root, name)).replaceAll("\r\n", "\n");
      if (normalized(dir) !== normalized(runtimeTemplate)) throw new Error(`${name} difere do clone.`);
    }
    return findRuntimeEntries(dir);
  } catch (error) {
    throw new Error(`O runtime em ${dir} está incompleto ou é de outra versão. Feche o Estúdio, renomeie apenas essa pasta e rode o setup de novo. (${error.message})`);
  }
}

function prepareRuntime(profile, npmCli) {
  const dir = join(profile, "runtime");
  if (existsSync(dir)) {
    const entries = existingRuntime(dir);
    console.log("Runtime já instalado na versão deste clone.");
    return entries;
  }

  if (!isAbsolute(npmCli ?? "") || !isFile(npmCli)) {
    throw new Error("Não encontrei o npm. Use npm.cmd run setup na raiz do clone.");
  }
  mkdirSync(profile, { recursive: true });
  const staging = mkdtempSync(join(profile, ".runtime-"));
  try {
    for (const name of runtimeFiles) copyFileSync(join(runtimeTemplate, name), join(staging, name));
    console.log("Instalando o Pi e as extensões nas versões do lockfile…");
    const result = spawnSync(process.execPath, [npmCli, "ci", "--ignore-scripts", "--include=optional", "--legacy-peer-deps", "--no-audit", "--no-fund"], {
      cwd: staging,
      stdio: "inherit",
      env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
    });
    if (result.error || result.status !== 0) {
      throw new Error(`O npm não instalou as dependências (${result.error?.message ?? result.status ?? result.signal}). Confira a saída acima e tente novamente.`);
    }
    findRuntimeEntries(staging);
    renameSync(staging, dir);
    return findRuntimeEntries(dir);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function* templateTree(dir) {
  for (const entry of readdirSync(join(template, dir), { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* templateTree(path);
    if (entry.isFile() && /\.(md|ts|txt)$/.test(entry.name) && !entry.name.endsWith(".check.ts")) yield path;
  }
}

function writeIfMissing(path, write) {
  mkdirSync(dirname(path), { recursive: true });
  try {
    write(path);
    return true;
  } catch (error) {
    if (error.code === "EEXIST" && isFile(path)) return false;
    throw error;
  }
}

function mcpConfig(node, entries, bgdesk) {
  return {
    $schema: "https://pi.dev/schemas/mcp.schema.json",
    mcpServers: {
      playwright: {
        command: node, args: [entries.playwright, "--headless", "--isolated", "--browser", "msedge"],
        exposure: "direct", description: "Navegação e verificação de aplicativos web no navegador.",
      },
      codegraph: {
        command: node, args: [entries.codegraph, "serve", "--mcp"],
        exposure: "direct", description: "Exploração do código e dos seus usos antes de editar.",
      },
      ...(bgdesk ? { bgdesk: {
        command: bgdesk, args: ["mcp"], exposure: "direct",
        // O Pi corta cada chamada MCP em 60 s; o ask_user espera 300 s por padrão.
        timeout: 330,
        description: "Entrada real e verificação em uma área privada do desktop Windows. O ask_user espera até 300 s por chamada; para esperar mais, chame de novo.",
      } } : {}),
    },
  };
}

function launcherText(node, entries) {
  const variables = {
    NODE: node,
    PI: relative(entries.dir, entries.pi),
    CODEGRAPH: relative(entries.dir, entries.codegraph),
  };
  const content = readText(join(template, "estudio.cmd"))
    .replace(/@@(NODE|PI|CODEGRAPH)@@/g, (_, key) => variables[key].replaceAll("%", "%%"));
  // O .cmd padrão é ASCII. Só muda a página de código se a instalação do Node exigir UTF-8.
  const text = /[^\x00-\x7f]/.test(node) ? content.replace("@echo off", "@echo off\nchcp 65001 >nul") : content;
  return text.replace(/\r?\n/g, "\r\n");
}

export function seedProfile({ home, localAppData, node, entries }) {
  const profile = profileDirectory(home);
  const copy = (source, dest = source) => writeIfMissing(join(profile, dest), (path) => {
    copyFileSync(join(template, source), path, constants.COPYFILE_EXCL);
  });
  const paths = [...versionedFiles, ...versionedTrees.flatMap((dir) => [...templateTree(dir)])];
  let preserved = 0;
  for (const path of paths) if (!copy(path)) preserved++;
  if (!copy(join("agent", "models.template.json"), join("agent", "models.json"))) preserved++;

  const bgdeskPath = isAbsolute(localAppData ?? "") ? join(localAppData, "Programs", "BgDesk", "bgdesk.exe") : null;
  const bgdesk = bgdeskPath && isFile(bgdeskPath) ? bgdeskPath : null;
  const mcpPath = join(profile, "agent", "mcp.json");
  const mcpCreated = writeIfMissing(mcpPath, (path) => {
    writeFileSync(path, JSON.stringify(mcpConfig(node, entries, bgdesk), null, 2) + "\n", { flag: "wx" });
  });
  if (!mcpCreated) preserved++;

  // O Desktop só encontra um lançador novo depois que o perfil estiver pronto.
  const launcher = join(home, ".local", "bin", "estudio.cmd");
  const launcherBody = launcherText(node, entries);
  const launcherCreated = writeIfMissing(launcher, (path) => writeFileSync(path, launcherBody, { flag: "wx" }));
  const launcherMatches = launcherCreated || readText(launcher) === launcherBody;
  return { profile, launcher, launcherCreated, launcherMatches, bgdesk, preserved };
}

function main(args) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) return console.log(help);
  if (args.length) throw new Error(help);
  if (process.platform !== "win32") throw new Error("Este setup prepara o Estúdio Desktop para Windows 11.");
  if (!["x64", "arm64"].includes(process.arch)) throw new Error("Use uma instalação de 64 bits do Node.js para Windows (x64 ou ARM64).");
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 19)) throw new Error("Instale o Node.js 22.19 ou superior e abra um novo terminal.");
  const home = process.env.USERPROFILE;
  const profile = profileDirectory(home);
  const entries = prepareRuntime(profile, process.env.npm_execpath);
  const result = seedProfile({ home, localAppData: process.env.LOCALAPPDATA, node: process.execPath, entries });

  console.log(`Perfil preparado: ${result.profile}`);
  if (result.preserved) console.log(`${result.preserved} arquivo(s) existentes do perfil foram preservados.`);
  const launcherStatus = result.launcherCreated ? "Lançador criado" : result.launcherMatches ? "Lançador já preparado" : "Lançador personalizado mantido";
  console.log(`${launcherStatus}: ${result.launcher}`);
  if (!result.launcherMatches) console.log("Para passar a usar o lançador deste clone, veja a seção Instalação existente no README.md.");
  if (!result.bgdesk) console.log("BgDesk não encontrado no caminho padrão. O Pi pode abrir sem ele; veja README.md para ativar o painel.");
  console.log("Abra o Estúdio Desktop já instalado ou siga o README.md para compilar o aplicativo.");
  console.log("Num perfil novo, use /login para conectar um provedor ou configure o CLIProxyAPI local.");
}

if (process.argv[1] && isFile(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`Setup do Estúdio: ${error.message}`);
    process.exitCode = 1;
  }
}
