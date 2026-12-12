# Sincroniza los cambios de ..\sistema-web hacia www/ y el proyecto Android
$ErrorActionPreference = "Stop"
$origen = Join-Path $PSScriptRoot "..\sistema-web"
$destino = Join-Path $PSScriptRoot "www"

if (!(Test-Path $origen)) {
  Write-Error "No se encontró la carpeta sistema-web en $origen"
}

Remove-Item -Path $destino -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $destino | Out-Null
Copy-Item -Path "$origen\*" -Destination $destino -Recurse -Force

# Excluir archivos de escritorio (~3 MB) que no se usan en la app Android ni en GitHub Pages
# (se conservan sistema1.bin y sistema2.bin porque GitHub Pages los sirve para OTA sin cable)
$excluir = @(
  "LEEME.md",
  "firmware\sistema1.js",
  "firmware\sistema2.js"
)
foreach ($rel in $excluir) {
  $p = Join-Path $destino $rel
  if (Test-Path $p) { Remove-Item -Path $p -Force }
}

# Revisor de alertas en segundo plano (solo para la app Android)
$runners = Join-Path $destino "runners"
New-Item -ItemType Directory -Force -Path $runners | Out-Null
Copy-Item -Path (Join-Path $PSScriptRoot "nativo\alertas-fondo.js") -Destination $runners -Force

Push-Location $PSScriptRoot
try {
  npx cap sync android
} finally {
  Pop-Location
}

Write-Host "Sincronización completada. Haz git add, commit y push para actualizar la PWA y el APK." -ForegroundColor Green
