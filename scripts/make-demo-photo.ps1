# Generates server/assets/demo-photo.jpg (placeholder, no third-party content).
Add-Type -AssemblyName System.Drawing
$W = 1200; $H = 900
$out = Join-Path $PSScriptRoot '..\server\assets\demo-photo.jpg'
$bmp = New-Object System.Drawing.Bitmap $W, $H
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAlias'
$rect = New-Object System.Drawing.Rectangle 0, 0, $W, $H
$grad = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(14, 20, 38)), ([System.Drawing.Color]::FromArgb(58, 24, 30)), 90
$g.FillRectangle($grad, $rect)
$rng = New-Object System.Random 1225
$colors = @('#FFD9A0', '#A8301E', '#A88645')
for ($i = 0; $i -lt 55; $i++) {
  $c = [System.Drawing.ColorTranslator]::FromHtml($colors[$rng.Next(3)])
  $r = $rng.Next(25, 110); $x = $rng.Next(-20, $W); $y = $rng.Next(-20, $H)
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb($rng.Next(30, 95), $c))
  $g.FillEllipse($brush, $x, $y, $r, $r)
  $brush.Dispose()
}
$font = New-Object System.Drawing.Font 'Georgia', 64, ([System.Drawing.FontStyle]::Italic)
$sf = New-Object System.Drawing.StringFormat
$sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
$tr = New-Object System.Drawing.RectangleF 60, 280, ($W - 120), 340
$shadow = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(160, 0, 0, 0))
$g.DrawString("Merry Christmas`nfrom the Elves", $font, $shadow, (New-Object System.Drawing.RectangleF 66, 286, ($W - 120), 340), $sf)
$g.DrawString("Merry Christmas`nfrom the Elves", $font, (New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#FFD9A0'))), $tr, $sf)
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]82)
$bmp.Save((Resolve-Path (Split-Path $out)).Path + '\demo-photo.jpg', $codec, $ep)
$g.Dispose(); $bmp.Dispose()
