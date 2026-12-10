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
