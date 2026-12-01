$ErrorActionPreference = 'Stop'

Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $target = go env GOOS GOARCH
    if ($LASTEXITCODE -ne 0 -or $target[0] -ne 'windows') {
        throw 'The build target must be Windows.'
    }

    $resource = "daybook_windows_$($target[1]).syso"
    New-Item -ItemType Directory -Path 'bin' -Force | Out-Null
    try {
        wails3 generate syso -arch $target[1] -icon 'build/windows/icon.ico' -manifest 'build/windows/wails.exe.manifest' -info 'build/windows/info.json' -out $resource
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $resource)) {
            throw 'Could not generate Windows executable resources.'
        }

        go build -tags production -trimpath -ldflags '-w -s -H windowsgui' -o 'bin/GoblinDaybook.exe' .
        if ($LASTEXITCODE -ne 0) { throw 'Could not build GoblinDaybook.exe.' }
    } finally {
        if (Test-Path -LiteralPath $resource) { Remove-Item -LiteralPath $resource }
    }
} finally {
    Pop-Location
}
