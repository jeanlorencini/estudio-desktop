# Mede a memória da árvore de processos do Estúdio Desktop, separando o app do estúdio.
# App     = estudio-desktop.exe + WebView2 (msedgewebview2) + OpenConsole (o console do terminal).
# Estúdio = cmd.exe que roda estudio.cmd e tudo abaixo dele (pi, servidores MCP...).
# Colunas: WS = working set total (inclui páginas compartilhadas de DLLs, contadas em cada processo);
#          WSPriv = working set privado (a coluna "Memória" do Gerenciador de Tarefas);
#          Commit = bytes privados confirmados.
# -ProcId mede só uma instância (por exemplo, a de teste ao lado do app instalado).
# Com abas, cada cmd.exe é o estúdio de uma aba: a soma do grupo "estudio" é a de todas as abas.
param([string]$Nome = "estudio-desktop", [int]$ProcId = 0)

$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name
$byParent = $all | Group-Object ParentProcessId -AsHashTable -AsString
$ws = @{}; $priv = @{}; $wsp = @{}
Get-Process | ForEach-Object { $ws[$_.Id] = $_.WorkingSet64; $priv[$_.Id] = $_.PrivateMemorySize64 }
Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { $wsp[[int]$_.IDProcess] = [double]$_.WorkingSetPrivate }

function Get-Tree([int]$id) {
    $out = @($id)
    $kids = $byParent["$id"]
    if ($kids) { foreach ($k in $kids) { $out += Get-Tree $k.ProcessId } }
    return $out
}

$roots = if ($ProcId) { $all | Where-Object ProcessId -eq $ProcId } else { $all | Where-Object { $_.Name -eq "$Nome.exe" } }
if (-not $roots) { Write-Output "Processo $Nome.exe não encontrado."; exit 1 }
foreach ($root in $roots) {
    $tree = Get-Tree $root.ProcessId
    $estudio = @()
    foreach ($p in $all | Where-Object { $tree -contains $_.ProcessId -and $_.Name -eq "cmd.exe" }) {
        $estudio += Get-Tree $p.ProcessId
    }
    $rows = foreach ($id in $tree) {
        $p = $all | Where-Object ProcessId -eq $id
        [pscustomobject]@{
            Grupo = $(if ($estudio -contains $id) { "estudio" } else { "app" })
            PID = $id; Nome = $p.Name
            WS_MB = [math]::Round($ws[[int]$id] / 1MB, 1)
            WSPriv_MB = [math]::Round($wsp[[int]$id] / 1MB, 1)
            Commit_MB = [math]::Round($priv[[int]$id] / 1MB, 1)
        }
    }
    $rows | Sort-Object Grupo, Nome | Format-Table -AutoSize | Out-String -Width 200 | Write-Output
    $abas = @($all | Where-Object { $tree -contains $_.ProcessId -and $_.Name -eq "cmd.exe" }).Count
    Write-Output ("Abas com estudio rodando: {0}" -f $abas)
    foreach ($g in "app", "estudio") {
        $r = @($rows | Where-Object Grupo -eq $g)
        $s = { param($f) [math]::Round((($r | Measure-Object $f -Sum).Sum), 1) }
        Write-Output ("{0,-8} WS {1} MB | WS privado {2} MB | commit {3} MB | {4} processos" -f $g.ToUpper(), (& $s "WS_MB"), (& $s "WSPriv_MB"), (& $s "Commit_MB"), $r.Count)
    }
}
