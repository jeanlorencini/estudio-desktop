#!/usr/bin/env bash
# Compara definições do subagente reviewer na mesma mudança com defeitos plantados.
# uso: rodar.sh <lote> <repeticoes> <nome=caminho-do-reviewer.md> [<nome=caminho> ...]
set -u
H=$(cd "$(dirname "$0")/.." && pwd); LOTE=$1; REPS=$2; shift 2
CLI=$(cygpath -m ~/.pi-estudio/runtime/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js)
L=$H/lotes/$LOTE; mkdir -p "$L"
TAREFA='Review the uncommitted changes in this project (git diff). The change adds pinning notes to the top and editing a note text by double-click.'
for r in $(seq 1 "$REPS"); do for par in "$@"; do
  v=${par%%=*}; def=${par#*=}; id=$v-$r; D=$L/$id
  [ -e "$D/saida.jsonl" ] && { echo "pula $id"; continue; }
  rm -rf "$D"; mkdir -p "$D/proj"; cp -r "$H/fixture/." "$D/proj/"
  (cd "$D/proj" && git init -q && git add -A 2>/dev/null && git -c user.email=p@p -c user.name=p commit -qm base && python "$(cygpath -m "$H/revisor/plantar.py")") || exit 1
  awk 'f>=2{print} /^---$/{f++}' "$def" > "$D/corpo.md"
  (cd "$D/proj" && env -u NODE_OPTIONS -u ESTUDIO_ADDON_PROJECT -u ESTUDIO_ADDON_STORE -u ESTUDIO_CELULAR_TOKEN -u ESTUDIO_CELULAR_URL -u ESTUDIO_BGDESK_SESSION \
    -u PI_SESSION_FILE -u PI_SESSION_ID -u PI_MODEL -u PI_PROVIDER -u PI_REASONING_LEVEL \
    timeout 600 node "$CLI" --mode json -p --no-session --agent-dir "$(cygpath -m ~/.pi-estudio/agent)" --no-skills --no-extensions --no-prompt-templates \
    --tools read,grep,find,ls,bash --model "${MODELO:-cliproxy/claude-opus-5-5}" --thinking "${ESFORCO:-medium}" \
    --append-system-prompt "$(cygpath -m "$D/corpo.md")" "Task: $TAREFA" > "$D/saida.jsonl" 2> "$D/stderr.txt")
  echo "$id exit=$?"
done; done
