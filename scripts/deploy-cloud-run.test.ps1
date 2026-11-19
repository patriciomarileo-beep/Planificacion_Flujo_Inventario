# Offline deployment checks: gcloud is replaced by a function; no GCP resources are accessed.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$deployScript = Join-Path $PSScriptRoot 'deploy-cloud-run.ps1'
$testEnvFile = [System.IO.Path]::GetTempFileName()
$global:cloudRunDeploymentTest = $null

function Assert-Deployment($Condition, [string]$Message) {
    if (-not $Condition) { throw "Fallo: $Message" }
}

function global:gcloud.cmd {
    $arguments = @($args)
    $state = $global:cloudRunDeploymentTest
    $call = @{ Arguments = $arguments; Environment = $null; EnvFile = $null }
    $envArgument = @($arguments | Where-Object { $_ -like '--env-vars-file=*' })
    if ($envArgument.Count) {
        $call.EnvFile = $envArgument[0].Substring('--env-vars-file='.Length)
        $call.Environment = Get-Content -LiteralPath $call.EnvFile -Raw | ConvertFrom-Json
    }
    $state.Calls.Add($call)
    $command = ($arguments | Select-Object -First 3) -join ' '
    $global:LASTEXITCODE = 0
    if ($state.Fail -and $command.StartsWith($state.Fail)) {
        $global:LASTEXITCODE = 1
        return
    }
    if ($command -eq 'run services list' -and $state.ExistingUrl) { return $state.ExistingUrl }
    if ($command -eq 'run services describe') { return 'https://plan-flujo-test.run.app' }
}

function New-DeploymentFixture([string]$ExistingUrl = '', [string]$Fail = '') {
    $global:cloudRunDeploymentTest = @{
        ExistingUrl = $ExistingUrl
        Fail = $Fail
        Calls = [System.Collections.Generic.List[object]]::new()
    }
    [System.IO.File]::WriteAllText($testEnvFile, (@{
        GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com'
        GOOGLE_CLOUD_PROJECT = 'bigquery-test-project'
        BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT = 'data@deployment-test-project.iam.gserviceaccount.com'
        ALLOWED_EMAIL_DOMAIN = 'forus.cl'
    } | ConvertTo-Json))
}

$options = @{
    ProjectId = 'deployment-test-project'
    ServiceAccount = 'runtime@deployment-test-project.iam.gserviceaccount.com'
    EnvFile = $testEnvFile
}

try {
    New-DeploymentFixture
    & $deployScript @options -ValidateOnly *> $null
    Assert-Deployment ($global:cloudRunDeploymentTest.Calls.Count -eq 0) 'ValidateOnly no debe acceder a GCP.'
    Write-Output 'OK: validacion local sin consultar ni modificar recursos.'

    New-DeploymentFixture
    & $deployScript @options -AllowUnauthenticated *> $null
    $calls = $global:cloudRunDeploymentTest.Calls
    $deploy = $calls[1]
    Assert-Deployment ($deploy.Arguments -contains '--source=.') 'Debe construir desde el Dockerfile local.'
    Assert-Deployment ($deploy.Arguments -contains '--no-allow-unauthenticated') 'El primer arranque debe ser privado.'
    Assert-Deployment ($deploy.Environment.APP_URL -eq 'https://bootstrap.invalid') 'El primer arranque debe usar una URL temporal.'
    Assert-Deployment (-not ($deploy.Environment.PSObject.Properties.Name -contains 'GOOGLE_CLIENT_SECRET')) 'El archivo de variables no debe contener secretos.'
    Assert-Deployment (($calls[3].Arguments -join ' ') -match '--update-env-vars=APP_URL=https://plan-flujo-test.run.app,GOOGLE_REDIRECT_URI=https://plan-flujo-test.run.app/api/auth/google/callback') 'Debe configurar la URL generada antes de publicar.'
    Assert-Deployment (($calls[4].Arguments -join ' ') -match 'add-iam-policy-binding.*--member=allUsers') 'El acceso al navegador debe habilitarse al final.'
    Assert-Deployment (-not (Test-Path -LiteralPath $deploy.EnvFile)) 'Debe limpiar el archivo temporal.'
    Write-Output 'OK: primer despliegue, URL generada, secretos por referencia y acceso publico explicito.'

    New-DeploymentFixture -ExistingUrl 'https://existing.run.app'
    & $deployScript @options *> $null
    $calls = $global:cloudRunDeploymentTest.Calls
    Assert-Deployment ($calls.Count -eq 3) 'Una actualizacion debe conservar IAM y evitar una revision adicional para configurar la URL.'
    Assert-Deployment ($calls[1].Environment.APP_URL -eq 'https://existing.run.app') 'Debe reutilizar la URL existente.'
    Assert-Deployment (-not ($calls[1].Arguments -contains '--no-allow-unauthenticated')) 'Debe conservar IAM del servicio existente.'
    Write-Output 'OK: actualizacion de un servicio existente sin cambios de IAM.'

    New-DeploymentFixture
    & $deployScript @options -AppUrl 'https://finanzas.example.com/' *> $null
    $calls = $global:cloudRunDeploymentTest.Calls
    Assert-Deployment ($calls.Count -eq 3) 'Un dominio conocido no necesita actualizar la URL despues de desplegar.'
    Assert-Deployment ($calls[1].Environment.GOOGLE_REDIRECT_URI -eq 'https://finanzas.example.com/api/auth/google/callback') 'Debe normalizar el origen del dominio propio.'
    Write-Output 'OK: dominio propio y servicio nuevo privado por defecto.'

    foreach ($failure in @('run deploy', 'run services list', 'run services update')) {
        New-DeploymentFixture -Fail $failure
        $failed = $false
        try { & $deployScript @options -AllowUnauthenticated *> $null } catch { $failed = $true }
        Assert-Deployment $failed "Debe detenerse si falla $failure."
        foreach ($call in $global:cloudRunDeploymentTest.Calls) {
            Assert-Deployment (-not ($call.Arguments -contains 'add-iam-policy-binding')) 'No debe publicar un despliegue fallido.'
            if ($call.EnvFile) { Assert-Deployment (-not (Test-Path -LiteralPath $call.EnvFile)) 'Debe limpiar el archivo temporal si falla.' }
        }
    }
    Write-Output 'OK: errores de consulta, construccion o configuracion detienen la publicacion y limpian temporales.'

    foreach ($invalidConfiguration in @(
        @{ GOOGLE_CLOUD_PROJECT = 'query-project'; GOOGLE_CLIENT_ID = 'your-web-client-id.apps.googleusercontent.com' },
        @{ GOOGLE_CLOUD_PROJECT = 'query-project'; GOOGLE_CLIENT_ID = 'test.apps.googleusercontent.com'; GOOGLE_CLIENT_SECRET = 'example-only' }
    )) {
        New-DeploymentFixture
        [System.IO.File]::WriteAllText($testEnvFile, ($invalidConfiguration | ConvertTo-Json))
        $failed = $false
        try { & $deployScript @options *> $null } catch { $failed = $true }
        Assert-Deployment ($failed -and $global:cloudRunDeploymentTest.Calls.Count -eq 0) 'La configuracion invalida debe rechazarse antes de llamar a GCP.'
    }
    Write-Output 'OK: rechaza identificadores de ejemplo y secretos en el archivo de variables.'
    foreach ($invalidDataAccount in @('', 'data@your-gcp-project.iam.gserviceaccount.com', $options.ServiceAccount)) {
        New-DeploymentFixture
        $config = Get-Content -LiteralPath $testEnvFile -Raw | ConvertFrom-Json
        $config.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT = $invalidDataAccount
        [System.IO.File]::WriteAllText($testEnvFile, ($config | ConvertTo-Json))
        $failed = $false
        try { & $deployScript @options *> $null } catch { $failed = $true }
        Assert-Deployment ($failed -and $global:cloudRunDeploymentTest.Calls.Count -eq 0) 'Debe exigir una cuenta de datos real y distinta antes de desplegar.'
    }
    Write-Output 'OK: rechaza configuracion sin Drive y la autoimpersonacion de la cuenta de ejecucion.'
}
finally {
    Remove-Item -LiteralPath $testEnvFile -Force
    Remove-Item Function:\gcloud.cmd
    Remove-Variable cloudRunDeploymentTest -Scope Global
}
