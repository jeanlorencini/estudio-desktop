// Rode na raiz do clone: node perfil/extensions/fatos.check.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { detectFacts, readSkillFacts, skillFacts, skillsForFacts } from "./fatos-core.ts";

const dir = mkdtempSync(join(tmpdir(), "fatos-"));
const touch = (path: string) => {
	mkdirSync(join(dir, path, ".."), { recursive: true });
	writeFileSync(join(dir, path), "");
};
try {
	assert.deepEqual([...detectFacts(dir)], []);

	// Tauri: package.json na raiz, Cargo.toml e tauri.conf.json em src-tauri/.
	touch("package.json");
	touch("src-tauri/Cargo.toml");
	touch("src-tauri/tauri.conf.json");
	assert.deepEqual([...detectFacts(dir)].sort(), ["javascript", "rust", "tauri"]);

	// Dependências e saídas de build não contam; nível 3 fica de fora.
	touch("node_modules/x/setup.py");
	touch("target/debug/main.cpp");
	touch(".venv/a.py");
	touch("a/b/c/deep.py");
	assert.equal(detectFacts(dir).has("python"), false);
	assert.equal(detectFacts(dir).has("cpp"), false);
	touch("tools/gen.py");
	touch("native/CMakeLists.txt");
	assert.deepEqual([...detectFacts(dir)].sort(), ["cpp", "javascript", "python", "rust", "tauri"]);

	// Projeto Node sem package.json: os próprios .js, .mjs, .cjs e .ts revelam javascript.
	for (const file of ["servidor.js", "lib/util.mjs", "lib/velho.cjs", "src/tipos.ts"]) {
		const solo = mkdtempSync(join(tmpdir(), "fatos-js-"));
		try {
			mkdirSync(join(solo, file, ".."), { recursive: true });
			writeFileSync(join(solo, file), "");
			writeFileSync(join(solo, "app.py"), "");
			assert.deepEqual([...detectFacts(solo)].sort(), ["javascript", "python"], file);
		} finally {
			rmSync(solo, { recursive: true, force: true });
		}
	}
	// Nomes parecidos não contam.
	const other = mkdtempSync(join(tmpdir(), "fatos-js-"));
	try {
		for (const name of ["notas.json", "leia.jsx.txt", "x.tsv", "js"]) writeFileSync(join(other, name), "");
		assert.deepEqual([...detectFacts(other)], []);
	} finally {
		rmSync(other, { recursive: true, force: true });
	}

	// Frontmatter: metadata.facts separado por espaço ou vírgula; sem metadata, nenhum.
	assert.deepEqual(skillFacts("---\nname: rust\ndescription: x\nmetadata:\n  facts: rust tauri\n---\n# R"), ["rust", "tauri"]);
	assert.deepEqual(skillFacts("---\r\nname: py\r\nmetadata:\r\n  author: a\r\n  facts: \"python\"\r\n---\r\n"), ["python"]);
	assert.deepEqual(skillFacts("---\nname: qa\ndescription: x\n---\n"), []);
	assert.deepEqual(skillFacts("# sem frontmatter\nmetadata:\n  facts: rust"), []);

	// Filtro: sem fatos, tudo; com fatos, as gerais e as que combinam.
	const skills = [{ n: "qa", f: [] }, { n: "rust", f: ["rust", "tauri"] }, { n: "python", f: ["python"] }];
	const of = (s: { f: string[] }) => s.f;
	assert.deepEqual(skillsForFacts(skills, of, new Set()).map((s) => s.n), ["qa", "rust", "python"]);
	assert.deepEqual(skillsForFacts(skills, of, new Set(["tauri"])).map((s) => s.n), ["qa", "rust"]);
	assert.deepEqual(skillsForFacts(skills, of, new Set(["javascript"])).map((s) => s.n), ["qa"]);

	// As skills reais do estúdio: as de linguagem declaram fatos; as gerais, não.
	const root = fileURLToPath(new URL("../skills/", import.meta.url));
	const real = Object.fromEntries(readdirSync(root).map((name) => [name, readSkillFacts(join(root, name, "SKILL.md"))]));
	assert.deepEqual(real.javascript, ["javascript"]);
	assert.deepEqual(real.rust, ["rust", "tauri"]);
	assert.deepEqual(real.cpp, ["cpp"]);
	assert.deepEqual(real.python, ["python"]);
	for (const general of ["estudio", "codigo", "fundacoes", "qa", "ui", "ux-heuristics", "design-everyday-things"]) assert.deepEqual(real[general], [], general);

	console.log("fatos: ok");
} finally {
	rmSync(dir, { recursive: true, force: true });
}
