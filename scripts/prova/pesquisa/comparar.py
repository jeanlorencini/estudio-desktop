"""Compara modelos na ferramenta web_search: mesmo prompt de sistema e ferramentas do pesquisa-web-core.ts.
Opus 5.5 em esforço medium; Sonnet 5.5 e Haiku 5.5 em high (thinking adaptive + output_config.effort, como o Pi)."""
import json, os, re, sys, time, urllib.request, concurrent.futures as cf

H = os.path.dirname(os.path.abspath(__file__))
KEY = json.load(open(os.path.expanduser('~/.pi-estudio/agent/auth.json')))['cliproxy']['key']
core = open(os.path.expanduser('~/.pi-estudio/extensions/pesquisa-web-core.ts'), encoding='utf-8').read()
SYSTEM = ' '.join(re.findall(r'^\t"(.*)",?$', core[core.index('const SYSTEM'):core.index('].join(" ")')], re.M))
assert SYSTEM.startswith('You are a research assistant'), SYSTEM

MODELOS = {'opus-medium': ('claude-opus-5-5', 'medium'), 'sonnet-high': ('claude-sonnet-5-5', 'high'), 'haiku-high': ('claude-haiku-5-5', 'high')}
PRECO = {  # US$ por milhão: entrada, saída, escrita de cache 5 min, leitura de cache (página oficial de preços)
    'claude-opus-5-5': (4, 20, 5, 0.20), 'claude-sonnet-5-5': (2, 10, 2.5, 0.10), 'claude-haiku-5-5': (0.10, 0.50, 0.125, 0.01)}
PERGUNTAS = [
    ('node', 'What is the latest Node.js LTS release (exact version number) and its release date?', [r'26\.15\.0', r'(2026-12-0[79]|December [79],? 2026|[79] December 2026|Dec\.? 0?[79]\b)']),
    ('rust', 'What is the current stable Rust version (exact, including any point release) and when was it released?', [r'1\.100\.1']),
    ('tauri', 'What is the latest stable version of the tauri crate on crates.io and when was it published?', [r'2\.13\.0', r'(2026-11-28|November 28|28 November|Nov\.? 28)']),
    ('ts', 'Qual é a versão mais recente do TypeScript publicada no npm (tag latest) e em que data ela saiu?', [r'7\.0\.2', r'(2026-07-08|8 de julho|08/07/2026|July 8)']),
    ('python', 'What is the latest Python release (exact patch version) and its release date?', [r'3\.15\.3', r'(2026-12-08|December 8|8 December|Dec\.? 8)']),
    ('contexture', 'In the Contexture paper on runtime context eviction for agent serving (arXiv 2611.26980), what share of recorded final-history tokens did it identify as removal candidates, and how much did it improve throughput under SLO over the best baseline?', [r'64\s?%', r'20\s?(-|–|to|a)\s?73\s?%']),
    ('preco', 'How much does the web search tool cost per 1,000 searches on the Claude API?', [r'\$\s?10\b|10 (USD|dollars|dólares)']),
]

def chamar(modelo, esforco, pergunta):
    body = {'model': modelo, 'max_tokens': 8000, 'system': SYSTEM, 'messages': [{'role': 'user', 'content': pergunta}],
            'thinking': {'type': 'adaptive'}, 'output_config': {'effort': esforco},
            'tools': [{'type': 'web_search_20250305', 'name': 'web_search', 'max_uses': 5}, {'type': 'web_fetch_20250910', 'name': 'web_fetch', 'max_uses': 3}]}
    t = time.time(); conteudo = []; u = {'input': 0, 'output': 0, 'cw': 0, 'cr': 0, 'buscas': 0, 'leituras': 0}; stop = None
    for _ in range(3):
        req = urllib.request.Request('http://127.0.0.1:8317/v1/messages', data=json.dumps(body).encode(),
                                     headers={'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01'})
        d = json.load(urllib.request.urlopen(req, timeout=600))
        conteudo += d['content']; us = d.get('usage', {}); stop = d.get('stop_reason')
        u['input'] += us.get('input_tokens', 0); u['output'] += us.get('output_tokens', 0)
        u['cw'] += us.get('cache_creation_input_tokens', 0) or 0; u['cr'] += us.get('cache_read_input_tokens', 0) or 0
        st = us.get('server_tool_use') or {}; u['buscas'] += st.get('web_search_requests', 0); u['leituras'] += st.get('web_fetch_requests', 0)
        if stop != 'pause_turn': break
        body['messages'] = [body['messages'][0], {'role': 'assistant', 'content': conteudo}]
    texto = ''.join(b.get('text', '') for b in conteudo if b['type'] == 'text')
    p = PRECO[modelo]
    custo = (u['input'] * p[0] + u['output'] * p[1] + u['cw'] * p[2] + u['cr'] * p[3]) / 1e6 + u['buscas'] * 0.01
    return dict(segundos=round(time.time() - t, 1), stop=stop, texto=texto, custo=custo, **u)

def tarefa(args):
    nome, (modelo, esforco), (qid, q, gabarito), rep = args
    try: r = chamar(modelo, esforco, q)
    except Exception as e: r = dict(erro=str(e)[:200], texto='', custo=0, segundos=0, buscas=0, leituras=0, input=0, output=0, cw=0, cr=0, stop=None)
    r['certo'] = bool(r['texto']) and all(re.search(g, r['texto'], re.I) for g in gabarito)
    r.update(variante=nome, pergunta=qid, rep=rep)
    print(f"{nome:12s} {qid:10s} r{rep} {'OK ' if r['certo'] else 'ERR'} {r['segundos']:5.1f}s US${r['custo']:.4f} buscas={r['buscas']} {r.get('erro','')}", flush=True)
    return r

if __name__ == '__main__':
    jobs = [(n, m, q, rep) for rep in (1, 2) for q in PERGUNTAS for n, m in MODELOS.items()]
    with cf.ThreadPoolExecutor(4) as ex: res = list(ex.map(tarefa, jobs))
    json.dump(res, open(os.path.join(H, 'resultado.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('\nvariante      acertos  tempo médio  custo médio  buscas  saída média')
    for n in MODELOS:
        xs = [r for r in res if r['variante'] == n]
        print(f"{n:12s} {sum(r['certo'] for r in xs):3d}/{len(xs)}  {sum(r['segundos'] for r in xs)/len(xs):8.1f}s   US$ {sum(r['custo'] for r in xs)/len(xs):.4f}   {sum(r['buscas'] for r in xs)/len(xs):.1f}   {sum(r['output'] for r in xs)/len(xs):6.0f}")
