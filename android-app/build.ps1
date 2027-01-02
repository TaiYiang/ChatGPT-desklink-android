$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$tools=Join-Path $env:ANDROID_HOME 'build-tools\35.0.1'
$android=Join-Path $env:ANDROID_HOME 'platforms\android-35\android.jar'
$java=Join-Path $env:JAVA_HOME 'bin'
$core=Join-Path $root 'libs\core-3.5.3.jar'
if((Get-FileHash -LiteralPath $core).Hash -ne '8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82'){throw 'Unexpected QR library'}
function Assert-DeskLinkTool([string]$step) {
    if($LASTEXITCODE -ne 0){ throw "Android build failed at $step" }
}
$work=Join-Path $root ('build\'+[Guid]::NewGuid().ToString('N'))
$classes=Join-Path $work 'classes'
$gen=Join-Path $work 'gen'
$dex=Join-Path $work 'dex'
$null=New-Item -ItemType Directory -Force -Path $classes,$gen,$dex
$signature=Join-Path $env:LOCALAPPDATA 'DeskLink\android-test-signing'
$null=New-Item -ItemType Directory -Force -Path $signature
$store=Join-Path $signature 'test.p12'
$pass=Join-Path $signature 'test.dpapi'
$tag=(Get-Content -LiteralPath (Join-Path $root '..\desktop-connect\release-tag.txt') -Raw).Trim()
if($tag -notmatch '^v(\d+\.\d+\.\d+)$'){throw 'Invalid release tag'}
$version=$Matches[1]
[xml]$manifest=Get-Content -LiteralPath (Join-Path $root 'AndroidManifest.xml') -Encoding UTF8 -Raw
if($manifest.manifest.versionName -ne $version){throw 'Manifest version differs from release tag'}
$out=Join-Path $root "DeskLink-Android-$version.apk"
[IO.File]::WriteAllText((Join-Path $gen 'BuildInfo.java'),('package app.desklink.mobile; final class BuildInfo { static final String VERSION="'+$version+'"; }'))
Push-Location $root
try {
    & .\check\scan.ps1
    & "$tools\aapt2.exe" compile --dir res -o "$work\res.zip"
    Assert-DeskLinkTool 'compile resources'
    Copy-Item -LiteralPath 'assets' -Destination "$work\assets" -Recurse
    Copy-Item -LiteralPath '..\LICENSE' -Destination "$work\assets\DESKLINK-LICENSE.txt"
    & "$tools\aapt2.exe" link -I $android --manifest AndroidManifest.xml --java $gen -A "$work\assets" -o "$work\app.apk" "$work\res.zip"
    Assert-DeskLinkTool 'link resources'
    $sources=@(Get-ChildItem -Path 'src',$gen -Recurse -Filter '*.java' | ForEach-Object FullName)
    & "$java\javac.exe" '-J-Duser.language=en' '-Xlint:-options' -encoding UTF-8 --release 8 -cp "$android;$core" -d $classes @sources
    Assert-DeskLinkTool 'javac'
    & "$java\jar.exe" cf "$work\app.jar" -C $classes .
    Assert-DeskLinkTool 'jar'
    $mapping=Join-Path $work 'mapping.txt'
    & "$java\java.exe" -cp "$tools\lib\d8.jar" com.android.tools.r8.R8 --release --min-api 26 --lib $android --output $dex --pg-conf 'r8.pro' --pg-map-output $mapping "$work\app.jar" $core
    Assert-DeskLinkTool 'R8'
    if(!(Select-String -Path $mapping -Pattern '^app\.desklink\.mobile\.Wire -> app\.desklink\.mobile\.[A-Za-z]\d*:')){throw 'Missing obfuscation map'}
    $dump=(& "$tools\dexdump.exe" "$dex\classes.dex" | Out-String)
    Assert-DeskLinkTool 'scanner DEX'
    if($dump -notmatch "(?s)Class descriptor\s+: 'Lcom/google/zxing/ResultMetadataType;'(?:(?!Class descriptor).)*name\s+: 'values'"){throw 'ZXing metadata enum missing from APK'}
    Write-Output "Local R8 mapping: $mapping"
    & "$java\jar.exe" uf "$work\app.apk" -C $dex classes.dex
    Assert-DeskLinkTool 'add dex'
    & "$tools\zipalign.exe" -f -p 4 "$work\app.apk" "$work\aligned.apk"
    Assert-DeskLinkTool 'zipalign'
    if(!(Test-Path -LiteralPath $pass)){
        if(Test-Path -LiteralPath $store){throw 'Cannot unlock existing test signing identity'}
        $random=New-Object byte[] 32
        $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($random)
        $rng.Dispose()
        [Convert]::ToBase64String($random) | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $pass -Encoding ascii
    }
    $secure=Get-Content -LiteralPath $pass -Raw | ForEach-Object {ConvertTo-SecureString $_.Trim()}
    $env:DESKLINK_APK_TEST_PASSWORD=[Net.NetworkCredential]::new('', $secure).Password
    if(!(Test-Path -LiteralPath $store)){
        & "$java\keytool.exe" -genkeypair -alias desklink-test -keystore $store -storetype PKCS12 '-storepass:env' DESKLINK_APK_TEST_PASSWORD -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=DeskLink Local Test"
        Assert-DeskLinkTool 'create local test identity'
    }
    & "$tools\apksigner.bat" sign --ks $store --ks-key-alias desklink-test --ks-pass env:DESKLINK_APK_TEST_PASSWORD --out "$work\signed.apk" "$work\aligned.apk"
    Assert-DeskLinkTool 'sign'
    & "$tools\apksigner.bat" verify --verbose "$work\signed.apk"
    Assert-DeskLinkTool 'verify'
    & "$tools\zipalign.exe" -c -p 4 "$work\signed.apk"
    Assert-DeskLinkTool 'verify alignment'
    Copy-Item -LiteralPath "$work\signed.apk" -Destination $out -Force
    Get-FileHash $out | Format-List
}finally{
    Remove-Item -LiteralPath Env:DESKLINK_APK_TEST_PASSWORD -ErrorAction SilentlyContinue
    Pop-Location
}
