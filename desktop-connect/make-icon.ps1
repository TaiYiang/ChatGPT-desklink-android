# Render the Android vector directly so both launchers use the same artwork.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationCore,WindowsBase
[xml]$icon=Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\android-app\res\drawable\desk.xml') -Raw -Encoding UTF8
$source=$icon.vector
if($source.viewportWidth -ne $source.viewportHeight){throw 'Expected a square launcher icon'}
$art=[Windows.Media.DrawingVisual]::new()
$drawing=$art.RenderOpen()
$convert=[Windows.Media.BrushConverter]::new()
foreach($part in $source.path){
    $fill=$convert.ConvertFromInvariantString($part.fillColor)
    $pen=$null
    if($part.strokeColor){
        $pen=[Windows.Media.Pen]::new($convert.ConvertFromInvariantString($part.strokeColor),[double]$part.strokeWidth)
        $pen.LineJoin=$part.strokeLineJoin
        $pen.StartLineCap=$pen.EndLineCap=$part.strokeLineCap
    }
    $drawing.DrawGeometry($fill,$pen,[Windows.Media.Geometry]::Parse($part.pathData))
}
$drawing.Close()
$sizes=16,20,24,32,40,48,64,96,128,256
$buffer=[IO.MemoryStream]::new()
$writer=[IO.BinaryWriter]::new($buffer)
try{
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$sizes.Count)
    $offset=6+16*$sizes.Count
    $frames=@()
    foreach($n in $sizes){
        $ratio=$n/[double]$source.viewportWidth
        $art.Transform=[Windows.Media.ScaleTransform]::new($ratio,$ratio)
        $bitmap=[Windows.Media.Imaging.RenderTargetBitmap]::new($n,$n,96,96,[Windows.Media.PixelFormats]::Pbgra32)
        $bitmap.Render($art)
        $png=[Windows.Media.Imaging.PngBitmapEncoder]::new()
        $png.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
        $stream=[IO.MemoryStream]::new()
        $png.Save($stream)
        $bytes=$stream.ToArray()
        $stream.Dispose()
        if($n -eq 96){[IO.File]::WriteAllBytes((Join-Path $PSScriptRoot 'desk.png'),$bytes)}
        $frames+=,$bytes
        $writer.Write([byte]($n%256))
        $writer.Write([byte]($n%256))
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([int]$bytes.Length)
        $writer.Write([int]$offset)
        $offset+=$bytes.Length
    }
    foreach($frame in $frames){$writer.Write([byte[]]$frame)}
    $writer.Flush()
    [IO.File]::WriteAllBytes((Join-Path $PSScriptRoot 'desk.ico'),$buffer.ToArray())
}finally{$writer.Dispose();$buffer.Dispose()}
