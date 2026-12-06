// Rode na raiz do clone: node perfil/extensions/plan.check.ts
import assert from "node:assert/strict";
import { checkPlan, planLines, planResult } from "./plan-core.ts";

const steps = checkPlan([{ step: " A ", status: "completed" }, { step: "B", status: "in_progress" }, { step: "C", status: "pending" }]);
assert.equal(planResult(steps), "Plan updated: 1/3 steps completed.");
assert.deepEqual(planLines(steps).slice(1), ["[x] A", "[>] B", "[ ] C"]);
assert.throws(() => checkPlan([{ step: "A", status: "in_progress" }, { step: "B", status: "in_progress" }]), /at most one/);
assert.throws(() => checkPlan([{ step: "  ", status: "pending" }]), /blank/);
console.log("plan: ok");
