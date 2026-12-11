@echo off
setlocal
set "SELF_PATH=%~f0"

net session >nul 2>nul
if errorlevel 1 (
  echo Requesting Administrator privileges for XAMPP and Firewall setup...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath $env:SELF_PATH -Verb RunAs"
  exit /b 0
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$lines = Get-Content -LiteralPath $env:SELF_PATH; $idx = [Array]::IndexOf($lines, '# === PS_START ==='); if ($idx -lt 0) { throw 'Embedded script marker missing.' }; $code = ($lines[($idx + 1)..($lines.Length - 1)]) -join \"`r`n\"; Invoke-Expression $code"
set "PS_EXIT=%errorlevel%"
echo.
pause
exit /b %PS_EXIT%

# === PS_START ===
$ErrorActionPreference = 'Stop'

$xamppDir = 'C:\xampp'
$httpdConf = Join-Path $xamppDir 'apache\conf\httpd.conf'
$vhostsConf = Join-Path $xamppDir 'apache\conf\extra\httpd-vhosts.conf'
$httpdExe = Join-Path $xamppDir 'apache\bin\httpd.exe'

$selfDir = Split-Path -Parent $env:SELF_PATH
$twoUp = Split-Path -Parent (Split-Path -Parent $selfDir)
if (Test-Path (Join-Path $selfDir 'server.js')) {
  $gameDir = $selfDir
} elseif ($twoUp -and (Test-Path (Join-Path $twoUp 'server.js'))) {
  $gameDir = $twoUp
} else {
  $gameDir = 'C:\xampp\htdocs\GAME'
}

$gamePublicDir = ($gameDir -replace '\\', '/') + '/public'
$listenPort = '1111'

Write-Host '===============================================================' -ForegroundColor Cyan
Write-Host '  Echoes Beneath - Automated XAMPP Setup (Port 1111)' -ForegroundColor Cyan
Write-Host '===============================================================' -ForegroundColor Cyan
Write-Host "Game Directory : $gameDir"
Write-Host "Apache Config  : $httpdConf"
Write-Host "VHosts Config  : $vhostsConf"
Write-Host ''

if (-not (Test-Path $httpdConf)) { throw "Missing $httpdConf" }
if (-not (Test-Path $httpdExe)) { throw "Missing $httpdExe" }
if (-not (Test-Path (Join-Path $gameDir 'server.js'))) { throw "Missing server.js in $gameDir" }

if (-not (Test-Path $vhostsConf)) {
  New-Item -ItemType Directory -Path (Split-Path -Parent $vhostsConf) -Force | Out-Null
  Set-Content -LiteralPath $vhostsConf -Value '' -Encoding UTF8
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$httpdBak = "$httpdConf.bak-$stamp"
$vhostsBak = "$vhostsConf.bak-$stamp"
Copy-Item -LiteralPath $httpdConf -Destination $httpdBak -Force
Copy-Item -LiteralPath $vhostsConf -Destination $vhostsBak -Force
Write-Host "[1/6] Backed up configs (*bak-$stamp)"

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

try {
  $httpdText = [System.IO.File]::ReadAllText($httpdConf)

  $requiredDirectives = @(
    @{
      ActivePattern = '^[ \t]*LoadModule[ \t]+proxy_module[ \t]+modules/mod_proxy\.so\b';
      CommentPattern = '^[ \t]*#[ \t]*LoadModule[ \t]+proxy_module[ \t]+modules/mod_proxy\.so[^\r\n]*$';
      Line = 'LoadModule proxy_module modules/mod_proxy.so'
    },
    @{
      ActivePattern = '^[ \t]*LoadModule[ \t]+proxy_http_module[ \t]+modules/mod_proxy_http\.so\b';
      CommentPattern = '^[ \t]*#[ \t]*LoadModule[ \t]+proxy_http_module[ \t]+modules/mod_proxy_http\.so[^\r\n]*$';
      Line = 'LoadModule proxy_http_module modules/mod_proxy_http.so'
    },
    @{
      ActivePattern = '^[ \t]*LoadModule[ \t]+proxy_wstunnel_module[ \t]+modules/mod_proxy_wstunnel\.so\b';
      CommentPattern = '^[ \t]*#[ \t]*LoadModule[ \t]+proxy_wstunnel_module[ \t]+modules/mod_proxy_wstunnel\.so[^\r\n]*$';
      Line = 'LoadModule proxy_wstunnel_module modules/mod_proxy_wstunnel.so'
    },
    @{
      ActivePattern = '^[ \t]*LoadModule[ \t]+rewrite_module[ \t]+modules/mod_rewrite\.so\b';
      CommentPattern = '^[ \t]*#[ \t]*LoadModule[ \t]+rewrite_module[ \t]+modules/mod_rewrite\.so[^\r\n]*$';
      Line = 'LoadModule rewrite_module modules/mod_rewrite.so'
    },
    @{
      ActivePattern = '^[ \t]*Include[ \t]+conf/extra/httpd-vhosts\.conf\b';
      CommentPattern = '^[ \t]*#[ \t]*Include[ \t]+conf/extra/httpd-vhosts\.conf[^\r\n]*$';
      Line = 'Include conf/extra/httpd-vhosts.conf'
    }
  )

  foreach ($item in $requiredDirectives) {
    $activeRx = New-Object System.Text.RegularExpressions.Regex($item.ActivePattern, [System.Text.RegularExpressions.RegexOptions]::Multiline)
    if ($activeRx.IsMatch($httpdText)) {
      continue
    }
    $commentRx = New-Object System.Text.RegularExpressions.Regex($item.CommentPattern, [System.Text.RegularExpressions.RegexOptions]::Multiline)
    if ($commentRx.IsMatch($httpdText)) {
      $httpdText = $commentRx.Replace($httpdText, $item.Line, 1)
    } else {
      $httpdText = $httpdText.TrimEnd() + "`r`n" + $item.Line + "`r`n"
    }
  }

  $listenRx = New-Object System.Text.RegularExpressions.Regex("(?m)^[ \t]*Listen[ \t]+(?:\d+\.\d+\.\d+\.\d+:)?$listenPort\b")
  if (-not $listenRx.IsMatch($httpdText)) {
    $firstListenRx = New-Object System.Text.RegularExpressions.Regex("(?m)^([ \t]*Listen[ \t]+[^\r\n]+)")
    if ($firstListenRx.IsMatch($httpdText)) {
      $httpdText = $firstListenRx.Replace($httpdText, "`$1`r`nListen $listenPort", 1)
    } else {
      $httpdText = "Listen $listenPort`r`n" + $httpdText
    }
  }

  [System.IO.File]::WriteAllText($httpdConf, $httpdText, $utf8NoBom)
  Write-Host "[2/6] Enabled proxy/rewrite modules, vhosts include, and Listen $listenPort in httpd.conf"

  $vhostsText = [System.IO.File]::ReadAllText($vhostsConf)
  $beginTag = '# BEGIN ECHOES BENEATH VHOST 1111'
  $endTag = '# END ECHOES BENEATH VHOST 1111'

  $vhostBlock = @"
$beginTag
<VirtualHost *:$listenPort>
    ServerName 192.168.0.20
    ServerAlias localhost
    DocumentRoot "$gamePublicDir"

    <Directory "$gamePublicDir">
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>

    ProxyPreserveHost On
    ProxyRequests Off

    RewriteEngine On
    RewriteRule ^/GAME`$ /GAME/ [R=301,L]

    RewriteCond %{HTTP:Upgrade} websocket [NC]
    RewriteCond %{HTTP:Connection} upgrade [NC]
    RewriteRule ^/GAME/(.*) ws://127.0.0.1:3000/`$1 [P,L]
    RewriteRule ^/GAME/(.*) http://127.0.0.1:3000/`$1 [P,L]

    RewriteCond %{HTTP:Upgrade} websocket [NC]
    RewriteCond %{HTTP:Connection} upgrade [NC]
    RewriteRule ^/?(.*) ws://127.0.0.1:3000/`$1 [P,L]
    RewriteRule ^/?(.*) http://127.0.0.1:3000/`$1 [P,L]

    ProxyPassReverse /GAME/ http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/

    ErrorLog "logs/echoes-1111-error.log"
    CustomLog "logs/echoes-1111-access.log" common
</VirtualHost>
$endTag
"@

  $blockRx = New-Object System.Text.RegularExpressions.Regex(
    [System.Text.RegularExpressions.Regex]::Escape($beginTag) + '[\s\S]*?' + [System.Text.RegularExpressions.Regex]::Escape($endTag),
    [System.Text.RegularExpressions.RegexOptions]::Multiline
  )
  if ($blockRx.IsMatch($vhostsText)) {
    $vhostsText = $blockRx.Replace($vhostsText, { param($m) $vhostBlock })
  } else {
    $vhostsText = $vhostsText.TrimEnd() + "`r`n`r`n" + $vhostBlock + "`r`n"
  }

  [System.IO.File]::WriteAllText($vhostsConf, $vhostsText, $utf8NoBom)
  Write-Host "[3/6] Added VirtualHost *:$listenPort block to httpd-vhosts.conf"

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $httpdExe
  $psi.Arguments = '-t'
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $proc = [System.Diagnostics.Process]::Start($psi)
  $stdout = $proc.StandardOutput.ReadToEnd()
  $stderr = $proc.StandardError.ReadToEnd()
  $proc.WaitForExit()
  if ($proc.ExitCode -ne 0) {
    throw "Apache config syntax check failed (exit $($proc.ExitCode)):`n$stdout`n$stderr"
  }
  Write-Host "[4/6] Apache config check passed (Syntax OK)"
} catch {
  Copy-Item -LiteralPath $httpdBak -Destination $httpdConf -Force
  Copy-Item -LiteralPath $vhostsBak -Destination $vhostsConf -Force
  Write-Host "[ERROR] Rolled back Apache configs to backup: $_" -ForegroundColor Red
  exit 1
}

$ruleName = "Echoes Beneath XAMPP HTTP (TCP $listenPort)"
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
& netsh advfirewall firewall delete rule name="$ruleName" *> $null
& netsh advfirewall firewall add rule name="$ruleName" dir=in action=allow protocol=TCP localport=$listenPort profile=private,domain *> $null
$ErrorActionPreference = $prevEap
Write-Host "[5/6] Opened Windows Firewall TCP port $listenPort (Private/Domain)"

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodeExe = if ($nodeCmd) { $nodeCmd.Source } elseif (Test-Path "$env:ProgramFiles\nodejs\node.exe") { "$env:ProgramFiles\nodejs\node.exe" } else { $null }
if (-not $nodeExe) {
  Write-Host "[WARN] Node.js not found on this machine. Install Node v22+ or v24 .msi offline, then run start-background.bat" -ForegroundColor Yellow
} else {
  $dataDir = Join-Path $gameDir 'data'
  if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
  $already = netstat -ano | Select-String -Pattern ':3000\s+.*LISTENING'
  if (-not $already) {
    Start-Process -FilePath $nodeExe -ArgumentList '--no-warnings','server.js' -WorkingDirectory $gameDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $dataDir 'server.log') -RedirectStandardError (Join-Path $dataDir 'server.err.log')
    Start-Sleep -Seconds 2
  }
  $listening3000 = netstat -ano | Select-String -Pattern ':3000\s+.*LISTENING'
  if ($listening3000) {
    Write-Host "[6/6] Node backend is running silently on 127.0.0.1:3000" -ForegroundColor Green
  } else {
    Write-Host "[WARN] Node backend did not start on :3000. Check $dataDir\server.err.log" -ForegroundColor Yellow
  }
}

$svc = Get-Service -Name 'Apache2.4' -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq 'Running') {
  Restart-Service -Name 'Apache2.4' -Force
  Write-Host '[DONE] Restarted Apache2.4 service!' -ForegroundColor Green
} else {
  Write-Host ''
  Write-Host 'NEXT ACTION IN XAMPP CONTROL PANEL:' -ForegroundColor Yellow
  Write-Host '  Click STOP then START next to Apache so port 1111 takes effect!' -ForegroundColor Yellow
}

Write-Host ''
Write-Host "Game URLs (port 80 sites remain completely untouched):" -ForegroundColor Green
Write-Host "  http://192.168.0.20:$listenPort/GAME/" -ForegroundColor White
Write-Host "  http://192.168.0.20:$listenPort/" -ForegroundColor White
exit 0
