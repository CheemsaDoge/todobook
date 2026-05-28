param(
  [Parameter(Mandatory = $true)]
  [string]$WorkspaceRoot
)

$ErrorActionPreference = 'Stop'

$portOwners = @()
try {
  $portOwners = Get-NetTCPConnection -State Listen -LocalPort 5173 -ErrorAction Stop |
    Select-Object -ExpandProperty OwningProcess -Unique
} catch {
  $portOwners = @()
}

$staleVite = foreach ($procId in $portOwners) {
  Get-CimInstance Win32_Process | Where-Object {
    $_.ProcessId -eq $procId -and
    $_.Name -eq 'node.exe' -and
    (
      $_.CommandLine -like "*$WorkspaceRoot*vite*" -or
      $_.CommandLine -like "*vite\\bin\\vite.js*" -or
      $_.CommandLine -like "*vite/bin/vite.js*"
    )
  }
}

$staleElectron = Get-CimInstance Win32_Process | Where-Object {
  $_.Name -match '^electron(\.exe)?$' -and
  $_.CommandLine -like "*$WorkspaceRoot*apps\desktop-shell\dist\main.cjs*"
}

$targets = @($staleVite) + @($staleElectron) |
  Where-Object { $_ } |
  Group-Object ProcessId |
  ForEach-Object { $_.Group[0] }

foreach ($proc in $targets) {
  Stop-Process -Id $proc.ProcessId -Force
  Write-Output ("cleaned:" + $proc.ProcessId + ":" + $proc.Name)
}

$remaining = @()
try {
  $remaining = Get-NetTCPConnection -State Listen -LocalPort 5173 -ErrorAction Stop |
    Select-Object -ExpandProperty OwningProcess -Unique
} catch {
  $remaining = @()
}

if ($remaining.Count -gt 0) {
  $foreign = foreach ($procId in $remaining) {
    Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq $procId }
  }

  foreach ($proc in $foreign) {
    if ($proc) {
      Write-Error ("Port 5173 still occupied by PID " + $proc.ProcessId + ": " + $proc.CommandLine)
    }
  }

  exit 2
}
