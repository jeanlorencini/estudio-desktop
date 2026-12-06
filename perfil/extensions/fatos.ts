// Mostra a cada mensagem só as skills que servem ao projeto, pelos fatos que os arquivos revelam.
// O pi copia as opções do prompt antes de cada execução, então filtrar aqui não perde skills:
// quando um fato aparece (por exemplo, o agente criou um Cargo.toml), a skill volta na mensagem seguinte.
import { detectFacts, readSkillFacts, skillsForFacts } from "./fatos-core.ts";

export default function (pi: any) {
	const factsByFile = new Map<string, string[]>();
	const factsOf = (skill: { filePath: string }) => {
		let facts = factsByFile.get(skill.filePath);
		if (!facts) factsByFile.set(skill.filePath, (facts = readSkillFacts(skill.filePath)));
		return facts;
	};

	pi.on("session_start", () => factsByFile.clear());

	pi.on("before_agent_start", (event: any, ctx: any) => {
		const options = event.systemPromptOptions;
		if (!options?.skills) return;
		const facts = detectFacts(options.cwd ?? ctx.cwd);
		const kept = skillsForFacts(options.skills, factsOf, facts);
		options.skills.splice(0, options.skills.length, ...kept);
		if (facts.size > 0)
			options.sections.project_facts = `Project facts from its files: ${[...facts].sort().join(", ")}. Skills for other stacks are hidden; they appear on the next message once the project has their files.`;
		else delete options.sections.project_facts;
	});
}
