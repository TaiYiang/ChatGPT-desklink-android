param([switch]$WithoutEnumRules)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try{
 $j=Join-Path $env:JAVA_HOME 'bin'
 $build=Join-Path $pwd ('build\scan-'+[Guid]::NewGuid().ToString('N'))
 $null=New-Item "$build\classes" -ItemType Directory -Force
 $lib="$env:ANDROID_HOME\platforms\android-35\android.jar"
 $jar='libs/core-3.5.3.jar'
 & "$j\javac.exe" '-Xlint:-options' --release 8 -encoding UTF-8 -cp $jar -d "$build\classes" src/ScanDecoder.java src/DirectLan.java src/Wire.java check/CheckScan.java
 if($LASTEXITCODE){throw 'compile scanner'}
 & "$j\jar.exe" cf "$build\input.jar" -C "$build\classes" .
 if($LASTEXITCODE){throw 'package scanner'}
 $rules=@('-dontwarn java.lang.invoke.LambdaMetafactory','-keep class app.desklink.mobile.CheckScan { public static void main(java.lang.String[]); }')
 if(!$WithoutEnumRules){$rules+=Get-Content r8.pro | Where-Object {$_ -match 'com\.google\.zxing'}}
 [IO.File]::WriteAllLines("$build\check.pro",[string[]]$rules)
 & "$j\java.exe" -cp "$env:ANDROID_HOME\build-tools\35.0.1\lib\d8.jar" com.android.tools.r8.R8 --release --classfile --lib $lib --output "$build\scan.jar" --pg-conf "$build\check.pro" "$build\input.jar" $jar
 if($LASTEXITCODE){throw 'R8 scanner'}
 & '..\node_modules\node-win-x64\bin\node.exe' check/scan-frames.mjs | & "$j\java.exe" -cp "$build\scan.jar" app.desklink.mobile.CheckScan
 if($LASTEXITCODE){throw 'R8 scanner test failed'}
}finally{Pop-Location}
