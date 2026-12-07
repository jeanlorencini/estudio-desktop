#!/usr/bin/env bash
# Sobe ou derruba um servidor por execução do lote, para a checagem no navegador.
# uso: servir.sh up <lote> [porta-inicial]  -> imprime o mapa {"T3-A-1":6101,...} para colar em navegador.js
#      servir.sh down <lote>                -> só encerra os PIDs gravados que ainda têm a mesma hora de início
H=$(cd "$(dirname "$0")" && pwd); L=$H/lotes/$2; R=$L/servidores.txt
ticks(){ powershell -NoProfile -Command "(Get-Process -Id $1 -ErrorAction SilentlyContinue).StartTime.Ticks" </dev/null | tr -d '\r'; }
if [ "$1" = up ]; then
  p=${3:-6101}; : > "$R"; mapa=""
  for d in "$L"/runs/*/; do id=$(basename "$d"); [ "${id##*-}" = 0 ] && continue
    (cd "$d" && PORT=$p nohup node server.js > "$L/servidor-$p.log" 2>&1 &) </dev/null >/dev/null 2>&1
    for i in 1 2 3 4 5 6; do grep -q "localhost:$p" "$L/servidor-$p.log" 2>/dev/null && break; sleep 0.5; done
    pid=$(netstat -ano | awk -v q=":$p\$" '$4=="LISTENING" && $2 ~ q {print $5; exit}' | tr -d '\r')
    [ -n "$pid" ] && echo "$pid $(ticks $pid) $p" >> "$R" && mapa="$mapa\"$id\":$p,"
    p=$((p+1)); done
  echo "{${mapa%,}}"
else
  while read pid t p; do [ "$(ticks $pid)" = "$t" ] && taskkill //PID $pid //T //F >/dev/null; rm -f "$L/servidor-$p.log"; done < "$R"; rm -f "$R"; echo parado
fi
