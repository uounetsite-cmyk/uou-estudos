$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$output = Join-Path $root "google-apps-script\Index.html"

function Read-Source([string] $relativePath) {
  return [System.IO.File]::ReadAllText((Join-Path $root $relativePath), [System.Text.Encoding]::UTF8)
}

$css = Read-Source "styles.css"
$passwords = Read-Source "services\passwords.js"
$ranking = Read-Source "services\ranking.js"
$app = Read-Source "app.js"
$adminKeyDeclaration = 'const ADMIN_ACCESS_KEY = "UOUNET";'
if (-not $app.Contains($adminKeyDeclaration)) {
  throw "The local administrator key declaration was not found in app.js."
}
$app = $app.Replace($adminKeyDeclaration, 'const ADMIN_ACCESS_KEY = "";')

# REDRANGON 
function Inline-Png([string] $cssText, [string] $filename) {
  $url = "url(`"$filename`")"
  $assetPath = Join-Path $root $filename
  if (-not (Test-Path -LiteralPath $assetPath -PathType Leaf)) {
    throw "Required image asset not found: $assetPath"
  }
  if (-not $cssText.Contains($url)) {
    throw "Expected image reference not found in styles.css: $filename"
  }
  $base64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($assetPath))
  return $cssText.Replace($url, "url(`"data:image/png;base64,$base64`")")
}

$css = Inline-Png $css "Captura de tela 2026-12-02 1523590.png"
$css = Inline-Png $css "Entrada do Centro Educa Mais Jacira de Oliveira e Silva.png"

foreach ($source in @($passwords, $ranking, $app)) {
  if ($source -match "(?i)</script") {
    throw "A fonte contém um fechamento de script que precisa ser escapado."
  }
}

$html = @'
<!doctype html>
<html lang="pt-BR">
<head>
  <base target="_top">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0b0920">
  <meta name="description" content="Uouestudos — comunidade escolar">
  <title>Uouestudos</title>
  <style>
__CSS__
  </style>
  <script>
    window.UOU_SHEETS_MODE = true;
    window.UOU_SHEETS_INITIAL_DB = <?!= initialDbJson ?>;
  </script>
</head>
<body>
  <div id="app" class="app-shell" aria-live="polite"></div>
  <div id="modal-root"></div>
  <script>
__PASSWORDS__
  </script>
  <script>
__RANKING__
  </script>
  <script>
__APP__
  </script>
</body>
</html>
'@

$html = $html.Replace("__CSS__", $css)
$html = $html.Replace("__PASSWORDS__", $passwords)
$html = $html.Replace("__RANKING__", $ranking)
$html = $html.Replace("__APP__", $app)
[System.IO.Directory]::CreateDirectory((Split-Path -Parent $output)) | Out-Null
[System.IO.File]::WriteAllText($output, $html, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "Apps Script interface generated at: $output"
