"""Resume um lote: python analisar.py <pasta-do-lote> [--sem-checagem] [--filtro REGEX-do-id] [--json saida.json]
Cada execução: tokens, tempo, turnos, ferramentas, skills lidas, MCP usado, falhas de comando de servidor,
npm test/build e a checagem oculta da tarefa (<conjunto>/<T>.check.mjs). Por variante: somas e pares."""
import json, glob, os, re, subprocess, sys, statistics as st, collections, math

H = os.path.dirname(os.path.abspath(__file__))
SERVIDOR = r'server\.js|npm run dev|netstat|taskkill|Stop-Process|Start-Process|pkill|kill |Get-NetTCP'
FALHA = r'command not found|ambiguous redirect|No such process|PI_BASH_COMMAND|N.o . poss.vel'

def sh(cmd, cwd):
    p = subprocess.run(cmd, cwd=cwd, shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return p.returncode, p.stdout + p.stderr

def sessao(sdir):
    u = collections.Counter(); tools = collections.Counter(); skills = set(); mcp = set()
    calls = {}; srv = falhou = inuse = 0; turnos = 0
    for f in glob.glob(os.path.join(sdir, "*.jsonl")):
        for line in open(f, encoding="utf-8"):
            d = json.loads(line)
            if d.get("type") != "message": continue
            m = d["message"]
            if m.get("role") == "assistant":
                turnos += 1
                for k in ("input", "output", "cacheRead", "cacheWrite"): u[k] += (m.get("usage") or {}).get(k, 0) or 0
                for c in m.get("content", []):
                    if c.get("type") != "toolCall": continue
                    n = c["name"]; tools[n] += 1
                    a = json.dumps(c.get("arguments") or {}, ensure_ascii=False).replace("\\\\", "/")
                    skills.update(re.findall(r"skills/([a-z-]+)/SKILL\.md", a))
                    if n.startswith("mcp__"): mcp.add(n.split("__")[1])
                    if n == "bash" and re.search(SERVIDOR, (c.get("arguments") or {}).get("command", "")):
                        calls[c["id"]] = 1; srv += 1
            elif m.get("role") == "toolResult" and m.get("toolCallId") in calls:
                t = "".join(x.get("text", "") for x in m.get("content", []) if x.get("type") == "text")
                falhou |= bool(re.search(FALHA, t)); inuse |= "EADDRINUSE" in t
    return dict(turns=turnos, input_total=u["input"] + u["cacheRead"] + u["cacheWrite"], output=u["output"],
                tool_calls=sum(tools.values()), skills=sorted(skills), mcp=sorted(mcp),
                srv_cmds=srv, srv_falhou=int(falhou), eaddrinuse=int(inuse))

def checar(rdir, tarefa, conjunto):
    out = {"npm_test": sh("npm test --silent", rdir)[0] == 0, "build": sh("npm run build --silent", rdir)[0] == 0}
    chk = os.path.join(H, conjunto, tarefa + ".check.mjs")
    if os.path.exists(chk):
        tmp = os.path.join(rdir, "_oculta.mjs"); open(tmp, "w", encoding="utf-8").write(open(chk, encoding="utf-8").read())
        _, o = sh("node _oculta.mjs", rdir); os.remove(tmp)
        try: out["oculta"] = json.loads(o.strip().splitlines()[-1])
        except Exception: out["oculta"] = {"erro": o[-200:]}
    return out

def main():
    lote = sys.argv[1]; checa = "--sem-checagem" not in sys.argv
    rows = []
    for sdir in sorted(glob.glob(os.path.join(lote, "sessions", "*"))):
        if not os.path.exists(os.path.join(sdir, "meta.json")) or sdir.endswith("-0"): continue
        if "--filtro" in sys.argv and not re.fullmatch(sys.argv[sys.argv.index("--filtro") + 1], os.path.basename(sdir)): continue
        meta = json.load(open(os.path.join(sdir, "meta.json")))
        t, v, r = meta["id"].split("-")
        meta.setdefault("tarefa", t); meta.setdefault("variante", v); meta.setdefault("conjunto", "tarefas"); meta.setdefault("hash", "?")
        row = {**meta, "rep": r, **sessao(sdir)}
        rdir = os.path.join(lote, "runs", meta["id"])
        if checa and os.path.isdir(rdir): row.update(checar(rdir, meta["tarefa"], meta["conjunto"]))
        rows.append(row)
    if "--json" in sys.argv: json.dump(rows, open(sys.argv[sys.argv.index("--json") + 1], "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    print(f"{'execução':10} {'s':>4} {'turnos':>6} {'entrada':>8} {'saída':>6} {'ferr':>4} srv falha  skills / mcp / checagens")
    for x in rows:
        ok = "" if not checa else f" test={x.get('npm_test')} build={x.get('build')} oculta={x.get('oculta', '-')}"
        print(f"{x['id']:10} {x['seconds']:4} {x['turns']:6} {x['input_total']:8} {x['output']:6} {x['tool_calls']:4} {x['srv_cmds']:3} {x['srv_falhou']:5}  {','.join(x['skills']) or '-'} / {','.join(x['mcp']) or '-'}{ok}")
    print("\nPor variante (hash do prompt + skills):")
    por = collections.defaultdict(list)
    for x in rows: por[x["variante"]].append(x)
    for v, xs in por.items():
        s = lambda k: sum(x[k] for x in xs)
        oculta_ok = sum(1 for x in xs if all(x.get("oculta", {}).values() or [True]) and x.get("npm_test", True))
        print(f"  {v}: n={len(xs)} hash={','.join(sorted({x['hash'] for x in xs}))} entrada={s('input_total')} saída={s('output')} "
              f"tempo={s('seconds')}s turnos={s('turns')} ferramentas={s('tool_calls')} | execuções com comando de servidor falho={s('srv_falhou')} "
              f"EADDRINUSE={s('eaddrinuse')} | com skill lida={sum(1 for x in xs if x['skills'])} | {'corretas=' + str(oculta_ok) if checa else ''}")
    vs = list(por)
    if len(vs) >= 2:
        a, b = vs[0], vs[1]; ia = {(x["tarefa"], x["rep"]): x for x in por[a]}
        d = [x["input_total"] - ia[(x["tarefa"], x["rep"])]["input_total"] for x in por[b] if (x["tarefa"], x["rep"]) in ia]
        if len(d) > 2 and st.stdev(d):
            print(f"\nPares {b}−{a} (mesma tarefa e repetição): n={len(d)} média={int(st.mean(d))} tokens, "
                  f"t={st.mean(d) / (st.stdev(d) / math.sqrt(len(d))):.2f}, {b} menor em {sum(x < 0 for x in d)}")
    print("\nMediana de entrada por tarefa (mil tokens):")
    for t in sorted({x["tarefa"] for x in rows}):
        print("  " + t + "  " + "  ".join(f"{v} {st.median([x['input_total'] for x in por[v] if x['tarefa'] == t]) // 1000:.0f}" for v in vs if any(x["tarefa"] == t for x in por[v])))

if __name__ == "__main__":
    main()
