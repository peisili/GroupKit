$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'use-system-proxy.ps1')
$projectRoot = Split-Path -Parent $PSScriptRoot
$projectName = 'groupkit'

Push-Location -LiteralPath $projectRoot
try {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) {
        throw "构建失败，退出代码：$LASTEXITCODE"
    }

    $distPath = Join-Path $projectRoot 'dist'
    if (-not (Test-Path -LiteralPath (Join-Path $distPath 'index.html') -PathType Leaf)) {
        throw "构建结果中找不到 dist\index.html"
    }

    & npx.cmd --yes wrangler pages deploy $distPath --project-name $projectName --branch main
    if ($LASTEXITCODE -ne 0) {
        throw "Cloudflare 部署失败，退出代码：$LASTEXITCODE"
    }
}
finally {
    Pop-Location
}
