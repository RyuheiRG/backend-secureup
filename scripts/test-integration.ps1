$ErrorActionPreference = 'Stop'

$docker = Get-Command docker -ErrorAction SilentlyContinue
if ($null -eq $docker) {
    $docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
}

$exitCode = 0

try {
    & $docker compose exec -T -u root api rm -rf /app/test
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo limpiar /app/test en el contenedor.' }

    & $docker compose cp .\test api:/app/test
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo copiar test/ al contenedor.' }

    & $docker compose exec -T api node --test "test/integration/*.test.js"
    if ($LASTEXITCODE -ne 0) { $exitCode = $LASTEXITCODE }
} finally {
    & $docker compose restart api | Out-Null
}

exit $exitCode
