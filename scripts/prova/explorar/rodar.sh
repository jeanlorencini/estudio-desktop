#!/usr/bin/env bash
# Prova num repositório grande (este, no commit HEAD), onde explorar custa contexto. O fixture das
# tarefas T* tem 15 arquivos e não mostra esse custo. uso: rodar.sh <lote> <repeticoes> <variantes> <E1 E2 ...>
set -u
H=$(cd "$(dirname "$0")/.." && pwd); RAIZ=$(cd "$H/../.." && pwd); LOTE=$1; REPS=$2; IFS=, read -ra VARS <<< "$3"; shift 3
BASE=${BASE:-$(cygpath -m "$H/base")}; MODELO=${MODELO:-cliproxy/claude-opus-5-5}; ESFORCO=${ESFORCO:-medium}
CLI=$(cygpath -m ~/.pi-estudio/runtime/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js)
L=$H/lotes/$LOTE; mkdir -p "$L/runs" "$L/sessions"
mkdir "$H/lotes/.rodando" 2>/dev/null || { echo "Outro lote está rodando." >&2; exit 1; }
trap 'rmdir "$H/lotes/.rodando"' EXIT
for r in $(seq 1 "$REPS"); do for t in "$@"; do for v in "${VARS[@]}"; do
  id=$t-$v-$r; D=$L/runs/$id; S=$L/sessions/$id
  [ -e "$S/meta.json" ] && { echo "pula $id"; continue; }
  rm -rf "$D" "$S"; mkdir -p "$D" "$S"
  (cd "$RAIZ" && git archive HEAD) | tar -x -C "$D" || exit 1
  (cd "$D" && git init -q && git add -A && git -c user.email=p@p -c user.name=p commit -qm base && { codegraph init . >/dev/null 2>&1 || true; })
  ini=$(date +%s)
  (cd "$D" && env -u PORT -u NODE_OPTIONS -u ESTUDIO_ADDON_PROJECT -u ESTUDIO_ADDON_STORE -u ESTUDIO_CELULAR_TOKEN -u ESTUDIO_CELULAR_URL \
    -u ESTUDIO_BGDESK_SESSION -u PI_SESSION_FILE -u PI_SESSION_ID -u PI_MODEL -u PI_PROVIDER -u PI_REASONING_LEVEL -u PI_CODING_AGENT_DIR \
    timeout 1500 node "$CLI" -p --agent-dir "$BASE/agent" --session-dir "$(cygpath -m "$S")" \
    --no-skills --skill "$BASE/skills" --no-extensions -e builtin:mcp -e builtin:tool-search \
    -e "$BASE/extensions/design-context.ts" -e "$BASE/extensions/plan.ts" -e "$BASE/extensions/subagent/index.ts" \
    -e "$BASE/extensions/questionnaire.ts" -e "$BASE/extensions/session-images.ts" -e "$BASE/extensions/fatos.ts" -e "$BASE/extensions/sessao-paralela.ts" \
    --no-prompt-templates --append-system-prompt "$(cygpath -m "$H/variantes/$v/prompt.md")" \
    --append-system-prompt "The user's own instructions for every project follow. Apply them unless they conflict with the current request, which takes precedence." \
    --append-system-prompt "$BASE/minhas-instrucoes.md" --model "$MODELO" --thinking "$ESFORCO" \
    "$(cat "$H/explorar/$t.txt")" > "$S/final.txt" 2> "$S/stderr.txt")
  cod=$?; fim=$(date +%s)
  chk=$(cd "$D" && node "$(cygpath -m "$H/explorar/checar.mjs")" "$t" "$(cygpath -m "$S/final.txt")" 2>&1 | tail -1)
  printf '{"id":"%s","tarefa":"%s","variante":"%s","exit":%d,"seconds":%d,"checagem":%s}\n' "$id" "$t" "$v" "$cod" $((fim-ini)) "${chk:-null}" > "$S/meta.json"
  echo "$id exit=$cod $((fim-ini))s $chk"
done; done; done
