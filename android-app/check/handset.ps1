param([string]$Address)
$ErrorActionPreference='Stop'
$android=Join-Path $env:ANDROID_HOME 'platforms\android-35\android.jar'
$java=Join-Path $env:JAVA_HOME 'bin'
$work=Join-Path $PSScriptRoot ('..\build\handset-'+[Guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path "$work\classes" -Force
& "$java\javac.exe" -Xlint:-options -encoding UTF-8 --release 8 -cp $android -d "$work\classes" "$PSScriptRoot\..\src\Wire.java" "$PSScriptRoot\..\src\DirectLan.java" "$PSScriptRoot\Handset.java" "$PSScriptRoot\..\src\Directory.java"
if($LASTEXITCODE -ne 0){throw 'javac'}
& "$java\jar.exe" cf "$work\test.jar" -C "$work\classes" .
if($LASTEXITCODE -ne 0){throw 'jar'}
& "$env:ANDROID_HOME\build-tools\35.0.1\d8.bat" --min-api 26 --lib $android --output $work "$work\test.jar"
if($LASTEXITCODE -ne 0){throw 'dex'}
if($Address.StartsWith('https://')){
    $input | & "$PSScriptRoot\..\..\node_modules\node-win-x64\bin\node.exe" "$PSScriptRoot\handset.mjs" $Address "$work\classes.dex"
}else{
    & "$PSScriptRoot\..\..\node_modules\node-win-x64\bin\node.exe" "$PSScriptRoot\handset.mjs" $Address "$work\classes.dex"
}
if($LASTEXITCODE -ne 0){throw 'handset'}
