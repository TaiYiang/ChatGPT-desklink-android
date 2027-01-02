# Synthetic data and loopback only. Run after packaging/prepare.ps1 -Target Android.
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $java = Join-Path $env:JAVA_HOME 'bin'
    $node = '..\node_modules\node-win-x64\bin\node.exe'
    & "$java\javac.exe" -encoding UTF-8 -cp libs/core-3.5.3.jar -d build/interop src/Release.java src/Wire.java src/DirectLan.java src/SendState.java src/Tone.java check/Interop.java check/CheckRoutes.java check/CheckSend.java check/CheckSources.java check/CheckAppearance.java check/CheckRelease.java
    if ($LASTEXITCODE) {throw 'Local checks failed to compile'}
    foreach ($check in 'CheckSend','CheckSources','CheckAppearance') {
        & "$java\java.exe" -cp build/interop "app.desklink.mobile.$check"
        if ($LASTEXITCODE) {throw $check}
    }
    foreach ($file in 'check/routes.mjs','check/interop.mjs') {
        & $node $file
        if ($LASTEXITCODE) {throw $file}
    }
} finally {
    Pop-Location
}
