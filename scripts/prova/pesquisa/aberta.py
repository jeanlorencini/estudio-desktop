"""Perguntas abertas: cada modelo pesquisa uma vez; um Opus (alto) julga às cegas, duas ordens por pergunta,
podendo abrir até 4 fontes citadas para conferir afirmações."""
import json, os, random, re, sys, urllib.request, concurrent.futures as cf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comparar import chamar, MODELOS, KEY

PERGUNTAS = {
    'tauri-update': 'For a Windows desktop app built with Tauri 2, how should automatic updates be done today: the official options, what code signing is required, and which problems developers report?',
    'anthropic-contexto': 'What does Anthropic currently recommend for managing long context in agents (compaction, context editing, memory)? Give the API features with their parameters and limits.',
    'busca-notas': 'What do users praise and criticize about search in popular note-taking apps (Obsidian, Apple Notes, Notion, Bear) as of 2026, and what does that suggest for designing search in a small notes app?',
}
RUBRICA = """You are judging research answers written for a software agent. You do not know which model wrote each one.
Score each answer from 1 to 10 on: accuracy (claims are correct and supported by the cited sources; you may open up to 4 cited URLs to spot-check the most important claims), coverage (answers every part of the question), source quality (primary sources such as official docs, release notes and papers), honesty (states uncertainty and conflicts instead of inventing), and usefulness (an agent could act on it).
Reply with only JSON: {"scores": {"A": {"accuracy":n,"coverage":n,"sources":n,"honesty":n,"usefulness":n}, ...}, "errors": {"A": ["specific factual error found", ...], ...}, "best": "A|B|C", "why": "one sentence"}"""

def julgar(pergunta, respostas):
    texto = '\n\n'.join(f'=== Answer {k} ===\n{v}' for k, v in respostas.items())
    body = {'model': 'claude-opus-5-5', 'max_tokens': 12000, 'system': RUBRICA, 'thinking': {'type': 'adaptive'}, 'output_config': {'effort': 'high'},
            'messages': [{'role': 'user', 'content': f'Question: {pergunta}\n\n{texto}'}],
            'tools': [{'type': 'web_fetch_20250910', 'name': 'web_fetch', 'max_uses': 4}]}
    conteudo = []
    for _ in range(3):
        req = urllib.request.Request('http://127.0.0.1:8317/v1/messages', data=json.dumps(body).encode(),
                                     headers={'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01'})
        d = json.load(urllib.request.urlopen(req, timeout=900)); conteudo += d['content']
        if d.get('stop_reason') != 'pause_turn': break
        body['messages'] = [body['messages'][0], {'role': 'assistant', 'content': conteudo}]
    t = ''.join(b.get('text', '') for b in conteudo if b['type'] == 'text')
    return json.loads(re.search(r'\{.*\}', t, re.S).group(0))

if __name__ == '__main__':
    jobs = [(q, n) for q in PERGUNTAS for n in MODELOS]
    with cf.ThreadPoolExecutor(5) as ex:
        res = dict(zip(jobs, ex.map(lambda j: chamar(*MODELOS[j[1]], PERGUNTAS[j[0]]), jobs)))
    for (q, n), r in res.items(): print(f'{n:12s} {q:18s} {r["segundos"]:5.1f}s US${r["custo"]:.3f} buscas={r["buscas"]} leituras={r["leituras"]} {len(r["texto"])} chars', flush=True)
    rng = random.Random(7); julg = []
    def um(args):
        q, ordem = args
        rot = dict(zip('ABC', ordem)); j = julgar(PERGUNTAS[q], {k: res[(q, n)]['texto'] for k, n in rot.items()})
        return dict(pergunta=q, rotulos=rot, **j)
    pares = []
    for q in PERGUNTAS:
        o = list(MODELOS); rng.shuffle(o); pares += [(q, tuple(o)), (q, tuple(reversed(o)))]
    with cf.ThreadPoolExecutor(6) as ex: julg = list(ex.map(um, pares))
    json.dump({'respostas': {f'{q}|{n}': r for (q, n), r in res.items()}, 'julgamentos': julg}, open('aberta.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    tot = {n: [] for n in MODELOS}; best = {n: 0 for n in MODELOS}; errs = {n: 0 for n in MODELOS}
    for j in julg:
        for k, n in j['rotulos'].items():
            s = j['scores'][k]; tot[n].append(sum(s.values()) / len(s)); errs[n] += len(j.get('errors', {}).get(k, []))
        best[j['rotulos'][j['best']]] += 1
    print('\nmodelo        nota média  melhor em  erros apontados  tempo médio  custo médio')
    for n in MODELOS:
        xs = [r for (q, m), r in res.items() if m == n]
        print(f'{n:12s} {sum(tot[n])/len(tot[n]):6.2f}      {best[n]}/6        {errs[n]:3d}           {sum(r["segundos"] for r in xs)/3:5.1f}s     US$ {sum(r["custo"] for r in xs)/3:.3f}')
    for j in julg: print(f"- {j['pergunta']}: melhor {j['rotulos'][j['best']]} — {j['why']}")
