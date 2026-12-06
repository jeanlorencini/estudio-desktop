// Ferramenta update_plan, adaptada de OhMyGame dist/daemon/agent-tools.js (Apache-2.0; ver ../NOTICE.md).
import { Type } from "typebox";

import { checkPlan, planLines, planResult, type Step } from "./plan-core.ts";

export default function (pi: any) {
	pi.registerTool({
		name: "update_plan",
		label: "Update Plan",
		description: "Create or update a concise implementation plan for multi-step work. Use at most one in_progress step.",
		parameters: Type.Object({
			explanation: Type.Optional(Type.String({ maxLength: 2_000, description: "Optional explanation for this plan update" })),
			plan: Type.Array(
				Type.Object({
					step: Type.String({ minLength: 1, maxLength: 500, description: "Task step" }),
					status: Type.Union([Type.Literal("pending"), Type.Literal("in_progress"), Type.Literal("completed")]),
				}),
				{ minItems: 1, maxItems: 12, description: "The complete list of plan steps" },
			),
		}),
		async execute(_id: string, input: { explanation?: string; plan: Step[] }, _signal: unknown, _onUpdate: unknown, ctx: any) {
			const steps = checkPlan(input.plan);
			if (ctx?.hasUI) ctx.ui.setWidget("estudio-plan", planLines(steps));
			return {
				content: [{ type: "text", text: planResult(steps) }],
				details: { plan: { ...(input.explanation?.trim() ? { explanation: input.explanation.trim() } : {}), steps } },
			};
		},
	});
}
