# Wrangler 不读取 Windows 系统代理，这里把它传给当前窗口。已手动设置 HTTPS_PROXY 时不改动。
if (-not $env:HTTPS_PROXY) {
    $internet = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
    $proxy = [string]$internet.ProxyServer
    if ($proxy -match 'https=([^;]+)') { $proxy = $Matches[1] }
    if ($internet.ProxyEnable -and $proxy -and $proxy -notmatch '=') {
        $env:HTTPS_PROXY = 'http://' + ($proxy -replace '^https?://', '')
        $env:HTTP_PROXY = $env:HTTPS_PROXY
        Write-Host "使用系统代理 $env:HTTPS_PROXY"
    }
}
