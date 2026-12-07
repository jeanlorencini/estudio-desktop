// Only runs when building the installer, never while preparing the user's Pi profile.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = join(root, "components", "bgdesk");
const target = join(root, "src-tauri", "target", "bgdesk");
const dotnet = process.env.ESTUDIO_DOTNET || "dotnet";
function run(args, capture = false) {
  const r = spawnSync(dotnet, args, { cwd: source, encoding: "utf8", stdio: capture ? "pipe" : "inherit" });
  if (r.error || r.status !== 0) throw new Error("Para gerar o instalador, use o SDK .NET 10 indicado em components/bgdesk/global.json (ESTUDIO_DOTNET pode apontar para o dotnet.exe). " + (r.error?.message ?? r.stderr ?? ""));
  return r.stdout;
}
mkdirSync(target, { recursive: true });
const tmp = mkdtempSync(join(target, "publish-"));
try {
  const sdk = run(["--version"], true).trim();
  if (!sdk.startsWith("10.")) throw new Error("Não encontrei o SDK .NET 10.");
  for (const name of ["bgdesk", "bgdeskw"]) {
    run(["publish", `src/${name}/${name}.csproj`, "-c", "Release", "-r", "win-x64", "--self-contained", "true", "-o", tmp,
      "--disable-build-servers", "-p:RuntimeFrameworkVersion=10.0.15", "-p:DebugType=None", "-p:DebugSymbols=false", "-p:IncludeSourceRevisionInInformationalVersion=false", "-p:ContinuousIntegrationBuild=true", "-p:Version=2.0.0", "--nologo"]);
  }
  copyFileSync(join(source, "LICENSE"), join(tmp, "LICENSE-BgDesk.txt"));
  copyFileSync(join(source, "ORIGEM.md"), join(tmp, "ORIGEM-BgDesk.md"));
  for (const name of ["LICENSE.txt", "ThirdPartyNotices.txt"]) copyFileSync(join(source, "licenses", "DOTNET-" + name), join(tmp, "DOTNET-" + name));
  const hashes = ["bgdesk.exe", "bgdesk.dll", "bgdeskw.exe", "bgdeskw.dll"].map(name => createHash("sha256").update(readFileSync(join(tmp, name))).digest("hex"));
  const payload = join(target, "payload");
  rmSync(payload, { recursive: true, force: true });
  renameSync(tmp, payload);
  writeFileSync(join(target, "fingerprint.json"), JSON.stringify(hashes) + "\n");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
