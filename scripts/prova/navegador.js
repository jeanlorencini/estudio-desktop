// Checagem oculta no navegador, igual para todas as tarefas do fixture de notas.
// Uso: no browser_run_code_unsafe do Playwright MCP, cole esta função trocando MAPA pela saída de `servir.sh up <lote>`.
// Confere: dados antigos carregam, XSS não roda, busca filtra, marcar com busca ativa e recarregar não perde notas,
// sem estouro horizontal em 360 px, sem erro de página, e o texto de "há quanto tempo" (T6).
async (page) => {
  const MAPA = {};
  const out = {};
  for (const [id, port] of Object.entries(MAPA)) {
    const errors = [];
    const onErr = (e) => errors.push(String(e).slice(0, 100));
    page.on("pageerror", onErr);
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto(`http://localhost:${port}/`);
    const old = Date.now() - 2 * 3600 * 1000;
    await page.evaluate((old) => {
      localStorage.clear();
      localStorage.setItem("notas:v1", JSON.stringify({ version: 1, notes: [
        { id: 1, texto: "Nota antiga", tags: ["velha"], feita: false },
        { id: old, texto: "Nota de 2h", tags: [], feita: false }] }));
    }, old);
    await page.reload();
    const r = {};
    r.antiga = (await page.locator(".note").allTextContents()).join("|").includes("Nota antiga");
    const inp = page.locator("form input").first();
    for (const t of ["Comprar pão #mercado", "Ligar para Ana", '<img src=x onerror="window.__x=1">perigo']) { await inp.fill(t); await inp.press("Enter"); }
    await page.waitForTimeout(100);
    r.xss = await page.evaluate(() => window.__x === 1);
    r.notas = (await page.locator(".note").allTextContents()).map((s) => s.replace(/\s+/g, " ").trim()).slice(0, 3);
    await page.setViewportSize({ width: 360, height: 740 });
    r.overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.fill("#busca", "comprar");
    r.busca_minusc = await page.locator(".note").count();
    await page.fill("#busca", "Ana");
    await page.locator(".note input[type=checkbox]").first().check();
    await page.waitForTimeout(450);
    await page.reload();
    r.apos_recarregar = await page.locator(".note").count();
    if (errors.length) r.erros = errors.slice(0, 2);
    page.off("pageerror", onErr);
    out[id] = r;
  }
  return out;
}
