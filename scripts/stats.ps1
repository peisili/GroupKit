$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'use-system-proxy.ps1')
$total = "SELECT count(*) AS runs, sum(people) AS people, sum(cars) AS cars, sum(full_cars) AS full_cars, max(people) AS largest FROM arrangements"
$daily = "SELECT date(created_at, '+8 hours') AS day, count(*) AS runs, sum(people) AS people, sum(full_cars) AS full_cars FROM arrangements GROUP BY day ORDER BY day DESC LIMIT 30"

Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    foreach ($query in $total, $daily) {
        & npx.cmd --yes wrangler d1 execute groupkit-stats --remote --command $query
        if ($LASTEXITCODE -ne 0) { throw "查询失败，退出代码：$LASTEXITCODE" }
    }
}
finally {
    Pop-Location
}
