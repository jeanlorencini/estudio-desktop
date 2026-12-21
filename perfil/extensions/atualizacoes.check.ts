// Rode na raiz do clone: node perfil/extensions/atualizacoes.check.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { componentes, DIA_MS, deveAvisar, maisNova, novidades, urlNpm } from "./atualizacoes-core.ts";

const dir = mkdtempSync(join(tmpdir(), "atualizacoes-"));
const put = (path: string, data: unknown) => {
	mkdirSync(join(dir, path, ".."), { recursive: true });
	writeFileSync(join(dir, path), JSON.stringify(data));
};
try {
	put("runtime/package.json", { dependencies: { "@earendil-works/pi-coding-agent": "1.8.0", "@scope/sumiu": "1.0.0", codegraph: "1.6.7" } });
	put("runtime/node_modules/@earendil-works/pi-coding-agent/package.json", { version: "1.8.0" });
	put("runtime/node_modules/codegraph/package.json", { version: "1.6.7" });
	put("global/node_modules/@playwright/mcp/package.json", { version: "0.0.86" });
	put("global/node_modules/codegraph/package.json", { version: "1.6.7" });
	put("agent/mcp.json", { mcpServers: {
		playwright: { command: "node", args: [join(dir, "global", "node_modules", "@playwright", "mcp", "cli.js"), "--headless"] },
		codegraph: { command: "node", args: [join(dir, "global", "node_modules", "codegraph", "npm-shim.js")] },
		bgdesk: { command: "bgdesk.exe", args: ["mcp"] },
	} });
	const lista = componentes(join(dir, "runtime"), join(dir, "agent", "mcp.json"), ["-e", "npm:@pi-plugins/fast-mode@0.2.1", "-e", "npm:sem-versao"]);
	assert.deepEqual(lista.map((c) => `${c.nome}@${c.versao}:${c.origem}`), [
		"@earendil-works/pi-coding-agent@1.8.0:runtime do perfil", // pacote não instalado fica de fora
		"codegraph@1.6.7:runtime do perfil, agent/mcp.json", // mesma versão em dois lugares: uma linha, as duas origens
		"@playwright/mcp@0.0.86:agent/mcp.json",
		"@pi-plugins/fast-mode@0.2.1:estudio.cmd",
	]);
	assert.deepEqual(componentes(join(dir, "nada"), join(dir, "nada.json"), []), []);

	assert.equal(maisNova("1.10.0", "1.8.0"), true); // numérico, não texto
	assert.equal(maisNova("1.8.0", "1.8.0"), false);
	assert.equal(maisNova("0.0.86", "0.0.88"), false);
	assert.equal(maisNova("2.0.0-beta.1", "1.9.9"), true);

	const linhas = novidades(lista, { "@earendil-works/pi-coding-agent": "1.10.0", "@playwright/mcp": "0.0.86", codegraph: "1.6.8" });
	assert.deepEqual(linhas, ["@earendil-works/pi-coding-agent 1.8.0 → 1.10.0 (runtime do perfil, exige app novo)", "codegraph 1.6.7 → 1.6.8 (runtime do perfil, agent/mcp.json)"]);

	const agora = 10 * DIA_MS;
	assert.equal(deveAvisar([], {}, agora), false);
	assert.equal(deveAvisar(linhas, {}, agora), true);
	assert.equal(deveAvisar(linhas, { avisado: linhas.join("\n"), avisadoEm: agora - 1000 }, agora), false); // já avisado hoje
	assert.equal(deveAvisar(linhas, { avisado: linhas.join("\n"), avisadoEm: agora - DIA_MS }, agora), true);
	assert.equal(deveAvisar(linhas.slice(1), { avisado: linhas.join("\n"), avisadoEm: agora - 1000 }, agora), true); // a lista mudou

	assert.equal(urlNpm("@playwright/mcp"), "https://registry.npmjs.org/@playwright%2fmcp/latest");
	console.log("atualizacoes ok");
} finally {
	rmSync(dir, { recursive: true, force: true });
}
