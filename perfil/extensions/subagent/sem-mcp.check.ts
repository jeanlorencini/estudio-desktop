// Rode na raiz do clone: node perfil/extensions/subagent/sem-mcp.check.ts
import assert from "node:assert/strict";
import { mcpInalcancavel } from "./sem-mcp.ts";

assert.equal(mcpInalcancavel(["read", "grep", "find", "ls"]), true); // planner, scout, reviewer
assert.equal(mcpInalcancavel(undefined), false); // worker e juízes: ferramentas padrão, MCP incluído
assert.equal(mcpInalcancavel([]), false);
assert.equal(mcpInalcancavel(["read", "mcp__codegraph__*"]), false);
assert.equal(mcpInalcancavel(["read", "tool_search"]), false);
assert.equal(mcpInalcancavel(["read", "codemode"]), false);
assert.equal(mcpInalcancavel(["+codemode", "-write"]), false);
console.log("sem-mcp: ok");
