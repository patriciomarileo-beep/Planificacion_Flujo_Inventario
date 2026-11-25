[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ProjectId,
    [Parameter(Mandatory = $true)][string]$ServiceAccount,
    [string]$Region = 'us-east4',
    [string]$ServiceName = 'plan-flujo-financiero',
    [string]$EnvFile = (Join-Path $PSScriptRoot '../../deploy/cloud-run.env.json'),
    [string]$AppUrl,
    [string]$SessionSecret = 'forus-session-secret:1',
    [string]$GoogleClientSecret = 'google-client-secret:1',
    [ValidateRange(1, 100)][int]$MaxInstances = 3,
    [switch]$AllowUnauthenticated,
    [switch]$ValidateOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repository = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$gcloud = if (Get-Command gcloud.cmd -ErrorAction SilentlyContinue) { 'gcloud.cmd' } else { 'gcloud' }
if ($ProjectId -notmatch '^[a-z][a-z0-9-]{4,28}[a-z0-9]$') { throw 'ProjectId debe ser un ID de proyecto GCP valido.' }
if ($ServiceName -notmatch '^[a-z][a-z0-9-]{0,47}[a-z0-9]$') { throw 'ServiceName debe ser un nombre valido de Cloud Run.' }
if ($ServiceAccount -notmatch '^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$') {
    throw 'ServiceAccount debe ser el correo de la cuenta de servicio de ejecucion.'
}
foreach ($reference in @($SessionSecret, $GoogleClientSecret)) {
    if ($reference -notmatch '^[a-zA-Z0-9_-]+:[1-9][0-9]*$') {
        throw 'Usa referencias Secret Manager nombre:version con una version numerica fija.'
    }
}

$configuration = Get-Content -LiteralPath $EnvFile -Raw | ConvertFrom-Json
if ($configuration -isnot [pscustomobject]) { throw 'EnvFile debe contener un objeto JSON.' }
$environment = [ordered]@{}
foreach ($property in $configuration.PSObject.Properties) {
    if ($property.Value -isnot [string]) { throw "La variable $($property.Name) debe ser un texto JSON." }
    if ($property.Name -notmatch '^[A-Z_][A-Z0-9_]*$') { throw "Nombre de variable invalido: $($property.Name)." }
    if ($property.Name -match 'SECRET|PASSWORD|TOKEN|CREDENTIAL' -or $property.Name -in @('PORT', 'NODE_ENV', 'HOSTNAME')) {
        throw "No guardes $($property.Name) en EnvFile; usa Secret Manager para secretos y la identidad del servicio para ADC."
    }
    $environment[$property.Name] = $property.Value
}
if (-not $environment['GOOGLE_CLIENT_ID'] -or $environment['GOOGLE_CLIENT_ID'] -match '^your-' -or
    $environment['GOOGLE_CLIENT_ID'] -notmatch '\.apps\.googleusercontent\.com$') {
    throw 'Configura GOOGLE_CLIENT_ID en EnvFile con el cliente OAuth web de Google.'
}
if (-not $environment['GOOGLE_CLOUD_PROJECT']) { throw 'Configura GOOGLE_CLOUD_PROJECT con el proyecto que ejecuta las consultas BigQuery.' }
if ($environment['GOOGLE_CLOUD_PROJECT'] -notmatch '^[a-z][a-z0-9-]{4,28}[a-z0-9]$') { throw 'GOOGLE_CLOUD_PROJECT debe ser un proyecto GCP valido.' }
$dataAccount = $environment['BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT']
if (-not $dataAccount -or $dataAccount -notmatch '^[a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$' -or $dataAccount -match '@your-') {
    throw 'Configura BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT con una cuenta de datos real para acceder a BigQuery y Drive.'
}
if ($dataAccount -eq $ServiceAccount) { throw 'La cuenta de datos debe ser distinta de la cuenta de ejecucion: GCP no permite esta autoimpersonacion.' }
if ($environment['USE_MOCK_FLUJO_DATA'] -eq 'true') { throw 'El despliegue de produccion debe usar USE_MOCK_FLUJO_DATA=false.' }
if (-not $environment['BIGQUERY_LOCATION']) { $environment['BIGQUERY_LOCATION'] = 'us-east4' }
if ($environment['BIGQUERY_LOCATION'] -ne 'us-east4') { throw 'Las fuentes actuales de este proyecto estan en us-east4.' }
if (-not $AppUrl) { $AppUrl = $environment['APP_URL'] }
if ($AppUrl) {
    $origin = [uri]$AppUrl
    if (-not $origin.IsAbsoluteUri -or $origin.Scheme -ne 'https' -or $origin.AbsolutePath -ne '/' -or
        $origin.Query -or $origin.Fragment -or $origin.UserInfo) { throw 'AppUrl debe ser un origen HTTPS, sin ruta, parametros ni credenciales.' }
    $AppUrl = $origin.GetLeftPart([System.UriPartial]::Authority)
}
if ($ValidateOnly) {
    Write-Output "Configuracion local valida. Proyecto: $ProjectId; servicio: $ServiceName; region: $Region."
    Write-Output "Ejecucion: $ServiceAccount; BigQuery y Drive: $dataAccount."
    Write-Output 'No se consultaron ni modificaron recursos de GCP. Los secretos se inyectaran por referencia desde Secret Manager.'
    return
}
if (-not (Get-Command $gcloud -ErrorAction SilentlyContinue)) { throw 'Instala Google Cloud CLI antes de desplegar.' }

function Invoke-Gcloud([string[]]$Arguments) {
    & $gcloud @Arguments
    if ($LASTEXITCODE -ne 0) { throw "gcloud fallo (codigo $LASTEXITCODE). El despliegue se detuvo." }
}

$temporaryEnvFile = $null
Push-Location $repository
try {
    # Listing distinguishes a missing service from permission/network errors.
    $existingUrl = Invoke-Gcloud @('run', 'services', 'list', "--project=$ProjectId", "--region=$Region",
        "--filter=metadata.name=$ServiceName", '--format=value(status.url)', '--quiet')
    $existingUrl = ($existingUrl -join '').Trim()
    if (-not $AppUrl -and $existingUrl) { $AppUrl = $existingUrl }
    $environment['APP_URL'] = if ($AppUrl) { $AppUrl } else { 'https://bootstrap.invalid' }
    $environment['GOOGLE_REDIRECT_URI'] = $environment['APP_URL'] + '/api/auth/google/callback'

    # The temporary file contains only non-secret runtime configuration.
    $temporaryEnvFile = [System.IO.Path]::GetTempFileName()
    [System.IO.File]::WriteAllText($temporaryEnvFile, ($environment | ConvertTo-Json))
    $deployArguments = @('run', 'deploy', $ServiceName, '--source=.', "--project=$ProjectId", "--region=$Region",
        "--service-account=$ServiceAccount", "--env-vars-file=$temporaryEnvFile",
        "--set-secrets=FORUS_SESSION_SECRET=$SessionSecret,GOOGLE_CLIENT_SECRET=$GoogleClientSecret",
        '--port=8080', '--cpu=1', '--memory=1Gi', '--min-instances=0', "--max-instances=$MaxInstances",
        '--concurrency=20', '--timeout=300',
        '--startup-probe=httpGet.path=/api/health,httpGet.port=8080,periodSeconds=10,timeoutSeconds=2,failureThreshold=12',
        '--quiet')
    # A new service stays private while its generated URL is being configured.
    # Existing services keep their IAM policy unless the explicit switch below is used.
    if (-not $existingUrl) { $deployArguments += '--no-allow-unauthenticated' }
    Invoke-Gcloud $deployArguments

    $serviceUrl = Invoke-Gcloud @('run', 'services', 'describe', $ServiceName, "--project=$ProjectId",
        "--region=$Region", '--format=value(status.url)', '--quiet')
    $serviceUrl = ($serviceUrl -join '').Trim()
    if (-not $serviceUrl.StartsWith('https://')) { throw 'Cloud Run no devolvio una URL HTTPS del servicio.' }
    if (-not $AppUrl) {
        $AppUrl = $serviceUrl
        Invoke-Gcloud @('run', 'services', 'update', $ServiceName, "--project=$ProjectId", "--region=$Region",
            "--update-env-vars=APP_URL=$AppUrl,GOOGLE_REDIRECT_URI=$AppUrl/api/auth/google/callback", '--quiet')
    }
    if ($AllowUnauthenticated) {
        # Browsers reach the login page; the application still enforces Google and company roles.
        Invoke-Gcloud @('run', 'services', 'add-iam-policy-binding', $ServiceName, "--project=$ProjectId",
            "--region=$Region", '--member=allUsers', '--role=roles/run.invoker', '--quiet')
    }
    Write-Host "Servicio desplegado: $serviceUrl"
    Write-Host "Registra esta redireccion en el cliente OAuth web: $AppUrl/api/auth/google/callback"
    Write-Host "Comprobacion de arranque: $serviceUrl/api/health"
    if (-not $AllowUnauthenticated) {
        Write-Host 'IAM conservado (privado si es nuevo). Usa -AllowUnauthenticated para habilitar acceso al login desde el navegador.'
    }
}
finally {
    if ($temporaryEnvFile -and (Test-Path -LiteralPath $temporaryEnvFile)) {
        Remove-Item -LiteralPath $temporaryEnvFile -Force
    }
    Pop-Location
}
