// Lógica pura do update_plan (texto do OhMyGame), separada para o teste rodar fora do pi.
export type Step = { step: string; status: "pending" | "in_progress" | "completed" };
const MARK = { completed: "[x]", in_progress: "[>]", pending: "[ ]" } as const;

export function checkPlan(plan: Step[]): Step[] {
	const steps = plan.map((item) => ({ step: item.step.trim(), status: item.status }));
	if (steps.some((item) => !item.step)) throw new Error("Plan steps cannot be blank");
	if (steps.filter((item) => item.status === "in_progress").length > 1) throw new Error("A plan can have at most one in_progress step");
	return steps;
}

export function planResult(steps: Step[]): string {
	return `Plan updated: ${steps.filter((item) => item.status === "completed").length}/${steps.length} steps completed.`;
}

// Só para o painel do terminal; o modelo recebe planResult, como no OhMyGame.
export function planLines(steps: Step[]): string[] {
	return [planResult(steps), ...steps.map((item) => `${MARK[item.status]} ${item.step}`)];
}
