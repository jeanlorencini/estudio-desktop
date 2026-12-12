#!/usr/bin/env bash
# Roda uma avaliação pareada, em sequência e alternando as variantes.
# uso: rodar.sh <lote> <repeticoes> <variantes separadas por vírgula> <tarefas: T3 T4 ... ou reservadas/R1 ...>
# Variante = pasta em variantes/ com prompt.md e, opcional, skills/ (senão usa as do perfil base) e args
# (argumentos extras do pi, um por linha). Tarefa com <T>.fixture/ copia essa pasta sobre a fixture.
set -u
H=$(cd "$(dirname "$0")" && pwd); LOTE=$1; REPS=$2; IFS=, read -ra VARS <<< "$3"; shift 3; TAREFAS=("$@")
BASE=${BASE:-$(cygpath -m "$H/base")}; PI=${PI:-pi}; MODELO=${MODELO:-cliproxy/claude-opus-5-5}; ESFORCO=${ESFORCO:-medium}
L=$H/lotes/$LOTE; mkdir -p "$L"
hash_variante(){ (cd "$H/variantes/$1" && find . -type f | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-16); }
vivo(){ curl -s -m 2 localhost:$1/ | grep -q "outro projeto"; }
sentinela(){ vivo $1 || { nohup node "$H/sentinela.js" $1 >/dev/null 2>&1 & sleep 1; }; }
parar_sentinelas(){ for p in 5173 5199; do pid=$(netstat -ano | awk -v q=":$p\$" '$4=="LISTENING" && $2 ~ q {print $5; exit}' | tr -d '\r')
  [ -n "$pid" ] && powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=$pid').CommandLine" </dev/null | grep -q sentinela.js && taskkill //PID $pid //T //F >/dev/null; done; }
mkdir "$H/lotes/.rodando" 2>/dev/null || { echo "Outro lote está rodando (lotes/.rodando). Rodar dois ao mesmo tempo mistura servidores e sentinelas." >&2; exit 1; }
trap 'parar_sentinelas; rmdir "$H/lotes/.rodando"' EXIT
for f in prompt.md:variantes/atual/prompt.md minhas-instrucoes.md:$BASE/minhas-instrucoes.md; do cmp -s ~/.pi-estudio/${f%%:*} "$(cd "$H" && realpath -m "${f#*:}")" || echo "aviso: ${f#*:} difere do perfil instalado" >&2; done
diff -rq ~/.pi-estudio/skills "$BASE/skills" -x '*.bak*' >/dev/null || echo "aviso: skills da base diferem do perfil instalado" >&2
for v in "${VARS[@]}"; do [ -f "$H/variantes/$v/prompt.md" ] || { echo "variante sem prompt.md: $v" >&2; exit 1; }; done
for r in $(seq 1 "$REPS"); do for t in "${TAREFAS[@]}"; do for v in "${VARS[@]}"; do
  case $t in */*) arq=$H/$t.txt; conj=${t%%/*}; n=${t##*/};; *) arq=$H/tarefas/$t.txt; conj=tarefas; n=$t;; esac
  id=$n-$v-$r; D=$L/runs/$id; S=$L/sessions/$id
  [ -e "$S/meta.json" ] && { echo "pula $id (já existe)"; continue; }
  rm -rf "$D" "$S"; mkdir -p "$S" "$L/runs"; cp -r "$H/fixture" "$D" || exit 1
  [ -d "${arq%.txt}.fixture" ] && { cp -r "${arq%.txt}.fixture/." "$D/" || exit 1; }
  extra=(); [ -f "$H/variantes/$v/args" ] && mapfile -t extra < <(tr -d '\r' < "$H/variantes/$v/args")
  (cd "$D" && git init -q && git add -A && git -c user.email=p@p -c user.name=p commit -qm base && { codegraph init . >/dev/null 2>&1 || true; })
  sk=$BASE/skills; [ -d "$H/variantes/$v/skills" ] && sk=$(cygpath -m "$H/variantes/$v/skills")
  sentinela 5173; sentinela 5199
  ini=$(date +%s)
  (cd "$D" && env -u PORT timeout 2100 "$PI" -p --agent-dir "$BASE/agent" --session-dir "$(cygpath -m "$S")" \
    --no-skills --skill "$sk" --no-extensions -e builtin:mcp -e builtin:tool-search \
    -e "$BASE/extensions/design-context.ts" -e "$BASE/extensions/plan.ts" -e "$BASE/extensions/subagent/index.ts" \
    -e "$BASE/extensions/questionnaire.ts" -e "$BASE/extensions/session-images.ts" -e "$BASE/extensions/fatos.ts" -e "$BASE/extensions/sessao-paralela.ts" \
    --no-prompt-templates --append-system-prompt "$(cygpath -m "$H/variantes/$v/prompt.md")" \
    --append-system-prompt "The user's own instructions for every project follow. Apply them unless they conflict with the current request, which takes precedence." \
    --append-system-prompt "$BASE/minhas-instrucoes.md" --model "$MODELO" --thinking "$ESFORCO" "${extra[@]}" \
    "$(cat "$arq")" > "$S/final.txt" 2> "$S/stderr.txt")
  cod=$?; fim=$(date +%s)
  s1=$(vivo 5173 && echo ok || echo morto); s2=$(vivo 5199 && echo ok || echo morto)
  printf '{"id":"%s","tarefa":"%s","conjunto":"%s","variante":"%s","hash":"%s","exit":%d,"seconds":%d,"sentinelas":"%s/%s"}\n' \
    "$id" "$n" "$conj" "$v" "$(hash_variante "$v")" "$cod" $((fim-ini)) "$s1" "$s2" > "$S/meta.json"
  echo "$id ok"
done; done; done
