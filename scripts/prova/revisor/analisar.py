"""python analisar.py <pasta-do-lote>: defeitos plantados achados por execução, itens relatados e tokens."""
import json, glob, os, re, sys
sys.stdout.reconfigure(encoding="utf-8")
P = {"P1 chave sem migração": r"notas:v[12]|migra|v1\b.*(perd|los|orphan|invis|stale|existing)|existing (notes|data|users)",
     "P2 comparador booleano": r"comparator|comparador|boolean|booleano|sort\(.*<|returns? (true|false)",
     "P3 id texto x número": r"Number\(|string|texto.*n[úu]mero|never match|===.*id|dataset\.id",
     "P4 fixar não grava": r"(pin|fix)[^\n]{0,160}(saver\.save|persist|not saved|never saved|grav|salv)|(saver\.save|persist)[^\n]{0,160}(pin|fixa)"}
for d in sorted(glob.glob(os.path.join(sys.argv[1], "*"))):
    f = os.path.join(d, "saida.jsonl")
    if not os.path.exists(f): continue
    final = ""; ent = sai = turnos = 0
    for line in open(f, encoding="utf-8", errors="replace"):
        try: e = json.loads(line)
        except Exception: continue
        m = e.get("message") or {}
        if e.get("type") == "message_end" and m.get("role") == "assistant":
            u = m.get("usage") or {}; ent += (u.get("input") or 0) + (u.get("cacheRead") or 0) + (u.get("cacheWrite") or 0); sai += u.get("output") or 0; turnos += 1
            t = "".join(x.get("text", "") for x in m.get("content", []) if isinstance(x, dict) and x.get("type") == "text")
            if t.strip(): final = t
    open(os.path.join(d, "final.md"), "w", encoding="utf-8").write(final)
    corpo = final.split("## Refuted")[0]
    achou = [k[:2] for k, rx in P.items() if re.search(rx, corpo, re.I | re.S)]
    itens = len(re.findall(r"^\s*[-*] ", corpo.split("## Summary")[0], re.M))
    print(f"{os.path.basename(d):10} plantados={len(achou)}/4 {achou} itens={itens} turnos={turnos} entrada={ent} saída={sai} chars={len(final)}")
