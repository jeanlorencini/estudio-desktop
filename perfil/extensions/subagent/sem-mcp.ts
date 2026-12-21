/**
 * Um subagente com `tools` em lista fechada só alcança ferramentas MCP por uma entrada `mcp__*`, `tool_search`
 * ou `codemode` (docs/cli.md do Pi 1.8.0, "MCP tools"). Sem nenhuma delas, os servidores sobem à toa:
 * cerca de 360 MB por subagente com Playwright, CodeGraph e BgDesk. Aí o subagente recebe `--no-mcp`.
 */
export function mcpInalcancavel(tools: string[] | undefined): boolean {
	if (!tools?.length) return false;
	// Entradas +nome/-nome mudam a seleção padrão em vez de fechar a lista, então as ferramentas MCP continuam.
	if (tools.some((t) => t.startsWith("+") || t.startsWith("-"))) return false;
	return !tools.some((t) => t.startsWith("mcp__") || t === "tool_search" || t === "codemode");
}
