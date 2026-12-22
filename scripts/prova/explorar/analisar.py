"""python analisar.py <pasta-do-lote>: por execução, a soma de entrada (custo) e o pico de contexto da conversa
principal, os tokens dos subagentes (lidos de details do resultado da ferramenta) e a checagem."""
import json, glob, os, sys, collections, statistics as st
sys.stdout.reconfigure(encoding="utf-8")
def usos(o):
    if isinstance(o, dict):
        if {"input", "cacheRead"} <= set(o) and "turns" in o: yield o
        else:
            for v in o.values(): yield from usos(v)
    elif isinstance(o, list):
        for v in o: yield from usos(v)
rows = []
for sdir in sorted(glob.glob(os.path.join(sys.argv[1], "sessions", "*"))):
    mp = os.path.join(sdir, "meta.json")
    if not os.path.exists(mp): continue
    m = json.load(open(mp, encoding="utf-8")); tot = pico = saida = sub = subn = turnos = 0; tools = collections.Counter()
    for f in glob.glob(os.path.join(sdir, "*.jsonl")):
        for line in open(f, encoding="utf-8", errors="replace"):
            try: d = json.loads(line)
            except Exception: continue
            if d.get("type") != "message": continue
            x = d["message"]
            if x.get("role") == "assistant":
                u = x.get("usage") or {}; e = (u.get("input") or 0) + (u.get("cacheRead") or 0) + (u.get("cacheWrite") or 0)
                tot += e; pico = max(pico, e); saida += u.get("output") or 0; turnos += 1
                for c in x.get("content", []):
                    if isinstance(c, dict) and c.get("type") == "toolCall": tools[c["name"].split("__")[1] if c["name"].startswith("mcp__") else c["name"]] += 1
            elif x.get("role") == "toolResult" and x.get("toolName") == "subagent":
                for u in usos(x.get("details")):
                    sub += (u.get("input") or 0) + (u.get("cacheRead") or 0) + (u.get("cacheWrite") or 0); subn += 1
    c = m.get("checagem") or {}; ok = all(v for k, v in c.items() if k != "arquivos_mudados") if c else False
    rows.append({**m, "entrada": tot, "pico": pico, "saida": saida, "sub": sub, "subn": subn, "turnos": turnos, "tools": dict(tools), "ok": ok})
    falhas = [k for k, v in c.items() if k != "arquivos_mudados" and not v]
    print(f"{m['id']:16} {m['seconds']:4}s exit={m['exit']} turnos={turnos:3} entrada={tot:>8} pico={pico:>7} sub={sub:>7}({subn}) total={tot+sub:>8} ok={ok} falhou={falhas} {dict(tools)}")
print()
for v in sorted({r["variante"] for r in rows}):
    xs = [r for r in rows if r["variante"] == v]
    print(f"{v}: n={len(xs)} corretas={sum(r['ok'] for r in xs)} entrada+sub mediana={int(st.median(r['entrada']+r['sub'] for r in xs))} pico mediano={int(st.median(r['pico'] for r in xs))} tempo={sum(r['seconds'] for r in xs)}s com subagente={sum(r['subn']>0 for r in xs)}")
