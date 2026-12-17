# PowerShell 7. Run against a built executable without tools on its PATH.
param([Parameter(Mandatory)][string]$Binary)
$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath $Binary).Path
$root = [System.IO.Directory]::CreateTempSubdirectory('envshelf-smoke-').FullName
$database = Join-Path $root 'envshelf.db'
$keyFile = Join-Path $root 'master.key'
$random = [System.Security.Cryptography.RandomNumberGenerator]
$key = [Convert]::ToBase64String($random::GetBytes(32))
$other = [Convert]::ToBase64String($random::GetBytes(32))
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$password = 'Aa1' + [Convert]::ToBase64String($random::GetBytes(24))
$listener.Start()
$address = $listener.LocalEndpoint.ToString()
$listener.Stop()

function Invoke-EnvShelfSmokeCase([string]$Mode, [string]$Value = '') {
    $info = [Diagnostics.ProcessStartInfo]::new($exe, 'serve')
    $info.WorkingDirectory = $root
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardError = $true
    $info.RedirectStandardOutput = $true
    $info.Environment['PATH'] = ''
    $info.Environment['ENVSHELF_DATA_DIR'] = $root
    $info.Environment['ENVSHELF_LISTEN_ADDR'] = $address
    [void]$info.Environment.Remove('ENVSHELF_MASTER_KEY')
    [void]$info.Environment.Remove('ENVSHELF_MASTER_KEY_FILE')
    foreach ($name in 'ENVSHELF_USERNAME','ENVSHELF_PASSWORD','ENVSHELF_ORIGIN') {
        [void]$info.Environment.Remove($name)
    }
    if ($Mode -eq 'valid') {
        $info.Environment['ENVSHELF_USERNAME'] = 'smoke'
        $info.Environment['ENVSHELF_PASSWORD'] = $password
    }
    if ($Value) {
        $info.Environment['ENVSHELF_MASTER_KEY'] = $Value
    }
    if ($Mode -in 'file','both') {
        $info.Environment['ENVSHELF_MASTER_KEY_FILE'] = $keyFile
    }
    $process = [Diagnostics.Process]::Start($info)
    try {
        if ($Mode -in 'valid','file') {
            $ready = $false
            for ($attempt = 0; $attempt -lt 60 -and !$process.HasExited; $attempt++) {
                try {
                    $response = Invoke-WebRequest "http://$address/healthz" -TimeoutSec 2 -NoProxy
                    $ready = $response.StatusCode -eq 200 -and $response.Content -ceq '{"status":"ok"}'
                    break
                } catch {
                    Start-Sleep -Milliseconds 100
                }
            }
            if (!$ready -or $process.HasExited) {
                throw "Health check failed for $Mode"
            }
            $page = Invoke-WebRequest "http://$address/" -NoProxy
            if ($page.Content -notmatch 'src="(/assets/[^"]+\.js)"') {
                throw 'Missing embedded UI'
            }
            $script = Invoke-WebRequest "http://$address$($Matches[1])" -NoProxy
            if ($script.Headers['Content-Type'] -notmatch 'javascript') {
                throw 'Wrong asset type'
            }
        } elseif (!$process.WaitForExit(5000) -or $process.ExitCode -ne 1) {
            throw "Expected startup rejection for $Mode"
        }
    } finally {
        if (!$process.HasExited) {
            $process.Kill()
            $process.WaitForExit()
        }
        $log = $process.StandardOutput.ReadToEnd() + $process.StandardError.ReadToEnd()
        $process.Dispose()
        foreach ($marker in @($key, $other, $password, $Value, $root, $address)) {
            if ($marker -and $log.Contains($marker)) {
                throw 'Unexpected data in output'
            }
        }
    }
    Write-Output "Passed $Mode"
}

try {
    [IO.File]::WriteAllText($keyFile, $key)
    Invoke-EnvShelfSmokeCase missing
    Invoke-EnvShelfSmokeCase malformed 'invalid-synthetic-input'
    Invoke-EnvShelfSmokeCase short ([Convert]::ToBase64String($random::GetBytes(31)))
    Invoke-EnvShelfSmokeCase both $key
    if (Test-Path -LiteralPath $database) {
        throw 'Invalid config created a database'
    }
    Invoke-EnvShelfSmokeCase noAccount $key
    Invoke-EnvShelfSmokeCase valid $key
    $before = (Get-FileHash -LiteralPath $database).Hash
    Invoke-EnvShelfSmokeCase wrong $other
    if ($before -ne (Get-FileHash -LiteralPath $database).Hash) {
        throw 'Wrong key changed database'
    }
    Invoke-EnvShelfSmokeCase file
    if ($before -ne (Get-FileHash -LiteralPath $database).Hash) {
        throw 'Restart changed database'
    }
    Write-Output 'Passed database hash and log checks'
} finally {
    $lockFile = Join-Path $root '.envshelf.lock'
    Remove-Item -LiteralPath $keyFile, $database, $lockFile -Force -ErrorAction SilentlyContinue
    [IO.Directory]::Delete($root)
}
