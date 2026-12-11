// Fatos do projeto, como no Genex (harness-seed/loop/folder-facts.ts e o `detect` dos plugins):
// os arquivos da pasta dizem o que o projeto é, e cada skill com `metadata.facts` só aparece
// quando um dos seus fatos existe. Skills sem `facts` aparecem sempre.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Cada fato e os nomes de arquivo que o revelam. */
const RULES: ReadonlyArray<{ fact: string; test: (name: string) => boolean }> = [
	{ fact: "javascript", test: (n) => ["package.json", "tsconfig.json", "jsconfig.json", "deno.json"].includes(n) || /\.(js|mjs|cjs|ts)$/i.test(n) },
	{ fact: "rust", test: (n) => n === "Cargo.toml" },
	{ fact: "tauri", test: (n) => n === "tauri.conf.json" || n === "tauri.conf.json5" },
	{ fact: "cpp", test: (n) => n === "CMakeLists.txt" || n === "meson.build" || /\.(vcxproj|cpp|cc|cxx|hpp|hh)$/i.test(n) },
	{ fact: "python", test: (n) => ["pyproject.toml", "requirements.txt", "setup.py", "setup.cfg", "Pipfile"].includes(n) || /\.py$/i.test(n) },
];

/** Pastas que não dizem o que o projeto é: dependências, saídas de build e ambientes. */
const IGNORED = new Set(["node_modules", "target", "dist", "build", "out", "venv", "__pycache__", "vendor", "third_party", "bin", "obj"]);

/** Raiz e até dois níveis abaixo dela, como `src-tauri/Cargo.toml` ou `apps/web/package.json`. */
const MAX_DEPTH = 2;
const MAX_ENTRIES = 3000;

export function detectFacts(cwd: string): Set<string> {
	const facts = new Set<string>();
	let seen = 0;
	const walk = (dir: string, depth: number) => {
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			if (++seen > MAX_ENTRIES) return;
			if (entry.isFile()) {
				for (const rule of RULES) if (rule.test(entry.name)) facts.add(rule.fact);
			} else if (entry.isDirectory() && depth < MAX_DEPTH && !entry.name.startsWith(".") && !IGNORED.has(entry.name)) {
				walk(join(dir, entry.name), depth + 1);
			}
		}
	};
	walk(cwd, 0);
	return facts;
}

/** `metadata.facts` do frontmatter de um SKILL.md, separados por espaço ou vírgula. */
export function skillFacts(markdown: string): string[] {
	const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1];
	if (!frontmatter) return [];
	const metadata = /^metadata:[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$))*)/m.exec(frontmatter)?.[1];
	const value = metadata && /^[ \t]+facts:[ \t]*["']?([^"'\r\n]*)/m.exec(metadata)?.[1];
	return value ? value.split(/[\s,]+/).filter(Boolean) : [];
}

/**
 * As skills que valem para os fatos. Sem nenhum fato (pasta vazia ou projeto novo), todas valem:
 * a escolha da tecnologia ainda está aberta, e o primeiro turno de criação precisa delas.
 */
export function skillsForFacts<T>(skills: T[], factsOf: (skill: T) => string[], facts: Set<string>): T[] {
	if (facts.size === 0) return skills;
	return skills.filter((skill) => {
		const wanted = factsOf(skill);
		return wanted.length === 0 || wanted.some((fact) => facts.has(fact));
	});
}

export function readSkillFacts(filePath: string): string[] {
	try {
		return skillFacts(readFileSync(filePath, "utf8"));
	} catch {
		return [];
	}
}
