"""Agent-Reach (canal web: busca Exa, leitura Jina) contra a ferramenta web_search, no mesmo Opus 5.5 medium e prompt.
Variantes: websearch (atual, busca e leitura da Anthropic), reach (só as ferramentas do Agent-Reach, rodadas localmente),
ambos (as duas). Instalação isolada em ~/.pi-estudio/agent-reach, com HOME apontando para lá.
Uso: python reach.py factual | aberta"""
import json, os, random, re, subprocess, sys, time, urllib.request, concurrent.futures as cf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comparar import SYSTEM, KEY, PERGUNTAS as FACTUAIS, PRECO
from aberta import PERGUNTAS as ABERTAS, julgar

H = os.path.dirname(os.path.abspath(__file__))
AR = os.path.expanduser('~/.pi-estudio/agent-reach')
EXE = os.path.join(AR, 'venv', 'Scripts', 'agent-reach.exe')
ENV = {**os.environ, 'HOME': os.path.join(AR, 'home'), 'PYTHONIOENCODING': 'utf-8'}
MODELO, ESFORCO = 'claude-opus-5-5', 'medium'
LIMITE_BASH = 50_000  # o bash do Pi corta a saída em 50 KB; é o que o agente veria chamando a CLI direto
SERVIDOR = [{'type': 'web_search_20250305', 'name': 'web_search', 'max_uses': 5}, {'type': 'web_fetch_20250910', 'name': 'web_fetch', 'max_uses': 3}]
CLIENTE = [
    {'name': 'reach_search', 'description': 'Search the web (Exa semantic search). Returns up to 5 results with title, URL, date and page text.',
     'input_schema': {'type': 'object', 'properties': {'query': {'type': 'string'}}, 'required': ['query']}},
    {'name': 'reach_read', 'description': 'Read a public web page as clean Markdown text (Jina Reader, Exa fallback).',
     'input_schema': {'type': 'object', 'properties': {'url': {'type': 'string'}}, 'required': ['url']}}]
VARIANTES = {'websearch': SERVIDOR, 'reach': CLIENTE, 'ambos': SERVIDOR + CLIENTE}
LIMITES = {'reach_search': 5, 'reach_read': 3}


def post(path, body, timeout=600):
    req = urllib.request.Request('http://127.0.0.1:8317' + path, data=json.dumps(body).encode(),
                                 headers={'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01'})
    return json.load(urllib.request.urlopen(req, timeout=timeout))


def tokens(texto):
    if not texto: return 0
    return post('/v1/messages/count_tokens', {'model': MODELO, 'messages': [{'role': 'user', 'content': texto}]})['input_tokens']


def reach(nome, entrada):
    args = ['web', 'search', entrada['query'], '--limit', '5'] if nome == 'reach_search' else ['web', 'read', entrada['url']]
    p = subprocess.run([EXE, *args], capture_output=True, env=ENV, timeout=120)
    out = p.stdout.decode('utf-8', 'replace') or p.stderr.decode('utf-8', 'replace')
    urls = []
    try:
        d = json.loads(out)
        urls = [(i.get('url'), i.get('title') or i.get('url')) for i in d.get('items') or [] if i.get('url')]
        erro = not d.get('ok')
    except ValueError:
        erro = True
    return out[:LIMITE_BASH], urls, erro


def rodar(variante, pergunta):
    body = {'model': MODELO, 'max_tokens': 8000, 'system': SYSTEM, 'messages': [{'role': 'user', 'content': pergunta}],
            'thinking': {'type': 'adaptive'}, 'output_config': {'effort': ESFORCO}, 'tools': VARIANTES[variante]}
    t0 = time.time(); msgs = list(body['messages']); conteudo = []; u = dict(input=0, output=0, cw=0, cr=0, buscas=0, leituras=0, reach_buscas=0, reach_leituras=0, reach_erros=0)
    bruto = []; vistos = {}; usos = {k: 0 for k in LIMITES}; stop = None; t_reach = 0.0
    for _ in range(20):
        body['messages'] = msgs + ([{'role': 'assistant', 'content': conteudo}] if conteudo else [])
        d = post('/v1/messages', body); stop = d.get('stop_reason'); conteudo += d['content']; us = d.get('usage', {})
        u['input'] += us.get('input_tokens', 0); u['output'] += us.get('output_tokens', 0)
        u['cw'] += us.get('cache_creation_input_tokens', 0) or 0; u['cr'] += us.get('cache_read_input_tokens', 0) or 0
        st = us.get('server_tool_use') or {}; u['buscas'] += st.get('web_search_requests', 0); u['leituras'] += st.get('web_fetch_requests', 0)
        for b in d['content']:
            if b['type'] in ('web_search_tool_result', 'web_fetch_tool_result'):
                c = b['content']
                for r in (c if isinstance(c, list) else [c]):
                    if isinstance(r, dict) and r.get('url'): vistos.setdefault(r['url'], r.get('title') or r['url'])
        if stop == 'pause_turn': continue
        if stop != 'tool_use': break
        resultados = []
        for b in d['content']:
            if b['type'] != 'tool_use': continue
            usos[b['name']] += 1
            if usos[b['name']] > LIMITES[b['name']]:
                resultados.append({'type': 'tool_result', 'tool_use_id': b['id'], 'is_error': True, 'content': 'Limit reached for this tool; answer with what you have.'}); continue
            t = time.time(); out, urls, erro = reach(b['name'], b['input']); t_reach += time.time() - t
            u['reach_buscas' if b['name'] == 'reach_search' else 'reach_leituras'] += 1; u['reach_erros'] += erro
            for url, tit in urls: vistos.setdefault(url, tit)
            bruto.append(out); resultados.append({'type': 'tool_result', 'tool_use_id': b['id'], 'content': out})
        msgs += [{'role': 'assistant', 'content': conteudo}, {'role': 'user', 'content': resultados}]; conteudo = []
    turnos = [m['content'] for m in msgs if m['role'] == 'assistant'] + [conteudo]
    texto = ''.join(b.get('text', '') for m in turnos for b in m if b['type'] == 'text')
    # citações da Anthropic primeiro, depois URLs que aparecem no texto, depois as vistas; até 8, como formatAnswer
    citadas = {}
    for m in turnos:
        for b in m:
            for c in b.get('citations') or []:
                if c.get('url'): citadas.setdefault(c['url'], c.get('title') or c['url'])
    for url in vistos:
        if url in texto: citadas.setdefault(url, vistos[url])
    fontes = list(citadas.items()) + [(k, v) for k, v in vistos.items() if k not in citadas]
    lista = '\n\nSources:\n' + '\n'.join(f'- {t} — {url}' for url, t in fontes[:8]) if fontes else ''
    resposta = texto.strip() + lista
    p = PRECO[MODELO]
    custo = (u['input'] * p[0] + u['output'] * p[1] + u['cw'] * p[2] + u['cr'] * p[3]) / 1e6 + u['buscas'] * 0.01
    return dict(segundos=round(time.time() - t0, 1), seg_reach=round(t_reach, 1), stop=stop, texto=texto.strip(), resposta=resposta, custo=custo,
                tok_resposta=tokens(resposta), tok_bruto=tokens('\n'.join(bruto)), **u)


def seguro(variante, pergunta):
    try: return rodar(variante, pergunta)
    except Exception as e:
        return dict(erro=str(e)[:300], texto='', resposta='', custo=0, segundos=0, seg_reach=0, tok_resposta=0, tok_bruto=0,
                    buscas=0, leituras=0, reach_buscas=0, reach_leituras=0, reach_erros=0, input=0, output=0, cw=0, cr=0, stop=None)


def factual():
    def tarefa(a):
        v, (qid, q, gab), rep = a; r = seguro(v, q)
        r['certo'] = bool(r['texto']) and all(re.search(g, r['texto'], re.I) for g in gab); r.update(variante=v, pergunta=qid, rep=rep)
        print(f"{v:10s} {qid:10s} r{rep} {'OK ' if r['certo'] else 'ERR'} {r['segundos']:5.1f}s US${r['custo']:.3f} "
              f"anthropic={r['buscas']}/{r['leituras']} reach={r['reach_buscas']}/{r['reach_leituras']} err={r['reach_erros']} {r.get('erro', '')}", flush=True)
        return r
    jobs = [(v, q, rep) for rep in (1, 2) for q in FACTUAIS for v in VARIANTES]
    with cf.ThreadPoolExecutor(4) as ex: res = list(ex.map(tarefa, jobs))
    json.dump(res, open(os.path.join(H, 'reach-factual.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('\nvariante   acertos  tempo  custo    tok.resposta  tok.bruto(bash)  reach erros')
    for v in VARIANTES:
        xs = [r for r in res if r['variante'] == v]; n = len(xs); m = lambda k: sum(r[k] for r in xs) / n
        print(f"{v:10s} {sum(r['certo'] for r in xs):2d}/{n}   {m('segundos'):5.1f}s US${m('custo'):.3f}  {m('tok_resposta'):8.0f}  {m('tok_bruto'):10.0f}  {sum(r['reach_erros'] for r in xs)}")


def aberta():
    jobs = [(q, v) for q in ABERTAS for v in VARIANTES]
    with cf.ThreadPoolExecutor(5) as ex: res = dict(zip(jobs, ex.map(lambda j: seguro(j[1], ABERTAS[j[0]]), jobs)))
    for (q, v), r in res.items():
        print(f"{v:10s} {q:18s} {r['segundos']:5.1f}s US${r['custo']:.3f} anthropic={r['buscas']}/{r['leituras']} reach={r['reach_buscas']}/{r['reach_leituras']} "
              f"err={r['reach_erros']} tok={r['tok_resposta']}/{r['tok_bruto']} {r.get('erro', '')}", flush=True)
    rng = random.Random(7); pares = []
    for q in ABERTAS:
        o = list(VARIANTES); rng.shuffle(o); pares += [(q, tuple(o)), (q, tuple(reversed(o)))]
    def um(a):
        q, ordem = a; rot = dict(zip('ABC', ordem))
        return dict(pergunta=q, rotulos=rot, **julgar(ABERTAS[q], {k: res[(q, v)]['resposta'] for k, v in rot.items()}))
    with cf.ThreadPoolExecutor(6) as ex: julg = list(ex.map(um, pares))
    json.dump({'respostas': {f'{q}|{v}': r for (q, v), r in res.items()}, 'julgamentos': julg},
              open(os.path.join(H, 'reach-aberta.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    tot = {v: [] for v in VARIANTES}; best = dict.fromkeys(VARIANTES, 0); errs = dict.fromkeys(VARIANTES, 0)
    for j in julg:
        for k, v in j['rotulos'].items():
            s = j['scores'][k]; tot[v].append(sum(s.values()) / len(s)); errs[v] += len(j.get('errors', {}).get(k, []))
        best[j['rotulos'][j['best']]] += 1
    print('\nvariante   nota   melhor  erros  tempo   custo    tok.resposta  tok.bruto(bash)')
    for v in VARIANTES:
        xs = [r for (q, m), r in res.items() if m == v]; m = lambda k: sum(r[k] for r in xs) / len(xs)
        print(f"{v:10s} {sum(tot[v]) / len(tot[v]):5.2f}  {best[v]}/6    {errs[v]:3d}   {m('segundos'):5.1f}s US${m('custo'):.3f}  {m('tok_resposta'):8.0f}  {m('tok_bruto'):10.0f}")
    for j in julg: print(f"- {j['pergunta']}: melhor {j['rotulos'][j['best']]} — {j['why']}")


if __name__ == '__main__':
    {'factual': factual, 'aberta': aberta}[sys.argv[1]]()
