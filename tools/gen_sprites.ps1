# Генерация демо-спрайт-листов для Ragnarok Chronicles (рендерер 2.0)
# Результат: data/sprites/{poring,fabre,hero}.png — листы по 10 кадров 64x64
# Раскладка: 0-3 idle, 4-7 walk, 8-9 attack.
Add-Type -AssemblyName System.Drawing

$outDir = 'F:\Strata\Projects\Ragnarok\data\sprites'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$FW = 64; $FH = 64; $FRAMES = 10
$W = $FW * $FRAMES

function New-Sheet {
  $bmp = New-Object System.Drawing.Bitmap($W, $FH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  return @($bmp, $g)
}

function Brush($r, $gr, $b, $a) {
  if ($a -eq $null) { $a = 255 }
  return New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb($a, $r, $gr, $b))
}

function Pen($r, $gr, $b, $width, $a) {
  if ($a -eq $null) { $a = 255 }
  return New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb($a, $r, $gr, $b)), $width
}

function Draw-Eyes($g, $cx, $cy, $rx, $ry, $col) {
  $brush = Brush $col[0] $col[1] $col[2] 255
  $g.FillEllipse($brush, $cx - $rx * 2.2, $cy, $rx * 2, $ry * 2)
  $g.FillEllipse($brush, $cx + $rx * 1.2, $cy, $rx * 2, $ry * 2)
  $brush.Dispose()
}

# ---------- Poring (синий слизь) ----------
$pair = New-Sheet; $sheet = $pair[0]; $g = $pair[1]
for ($f = 0; $f -lt $FRAMES; $f++) {
  $ox = $f * $FW
  $cx = [float]($ox + $FW / 2.0)
  if ($f -lt 4) { $phase = [Math]::Sin($f / 4.0 * [Math]::PI * 2) }
  elseif ($f -lt 8) { $phase = [Math]::Sin(($f - 4) / 4.0 * [Math]::PI * 2) }
  else { $phase = 0 }
  $squish = 1 + $phase * 0.12
  $bw = [float](40 / $squish); $bh = [float](34 * $squish)
  $by = [float](50 - $bh)
  # тело: тёмная основа + светлый верх (имитация градиента)
  $base = Brush 60 130 220 255
  $g.FillEllipse($base, $cx - $bw / 2, $by, $bw, $bh)
  $base.Dispose()
  $top = Brush 140 200 255 200
  $g.FillEllipse($top, $cx - $bw / 2 + 3, $by + 2, $bw - 6, $bh * 0.55)
  $top.Dispose()
  # блик
  $hl = Brush 255 255 255 150
  $g.FillEllipse($hl, $cx - 12, $by + 5, 10, 6)
  $hl.Dispose()
  # глаза
  Draw-Eyes $g $cx ($by + $bh * 0.35) 4 5 @(20, 30, 60)
  # рот при атаке
  if ($f -ge 8) {
    $mouth = Brush 30 60 120 255
    $g.FillEllipse($mouth, $cx - 5, $by + $bh * 0.6, 10, 7)
    $mouth.Dispose()
  }
  # при ходьбе — «ножки»
  if ($f -ge 4 -and $f -lt 8) {
    $foot = Brush 60 130 220 255
    $lift = 0; if ($f % 2 -eq 0) { $lift = 2 }
    $g.FillEllipse($foot, $cx - 14, [float](48 - $lift), 8, 6)
    $g.FillEllipse($foot, $cx + 6, [float](46 + $lift - 2), 8, 6)
    $foot.Dispose()
  }
}
$g.Dispose()
$sheet.Save((Join-Path $outDir 'poring.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$sheet.Dispose()
Write-Host 'poring.png OK'

# ---------- Fabre (красный жук) ----------
$pair = New-Sheet; $sheet = $pair[0]; $g = $pair[1]
for ($f = 0; $f -lt $FRAMES; $f++) {
  $ox = $f * $FW
  $cx = [float]($ox + $FW / 2.0)
  if ($f -lt 4) { $phase = [Math]::Sin($f / 4.0 * [Math]::PI * 2) } else { $phase = [Math]::Sin(($f - 4) / 4.0 * [Math]::PI * 2) }
  $by = [float](22 + $phase * 2)
  # лапы
  $leg = Pen 90 30 20 3
  for ($i = -1; $i -le 1; $i += 2) {
    $sway = 0.0
    if ($f -ge 4 -and $f -lt 8) { $sway = [Math]::Sin(($f + ($i + 1)) * 1.5) * 4 }
    $g.DrawLine($leg, [float]($cx + $i * 14), [float]($by + 20), [float]($cx + $i * 22 + $sway), [float]($by + 30))
    $g.DrawLine($leg, [float]($cx + $i * 10), [float]($by + 24), [float]($cx + $i * 16 - $sway), [float]($by + 32))
  }
  $leg.Dispose()
  # усики
  $ant = Pen 90 30 20 2
  $g.DrawLine($ant, [float]($cx - 6), [float]($by + 4), [float]($cx - 12), [float]($by - 8))
  $g.DrawLine($ant, [float]($cx + 6), [float]($by + 4), [float]($cx + 12), [float]($by - 8))
  $ant.Dispose()
  # тело
  $base = Brush 190 50 35 255
  $g.FillEllipse($base, [float]($cx - 18), $by, 36, 32)
  $base.Dispose()
  $top = Brush 240 110 80 220
  $g.FillEllipse($top, [float]($cx - 15), [float]($by + 2), 30, 16)
  $top.Dispose()
  # полоса-панцирь
  $stripe = Pen 90 20 15 3 120
  $g.DrawLine($stripe, $cx, [float]($by + 3), $cx, [float]($by + 29))
  $stripe.Dispose()
  # глаза
  Draw-Eyes $g $cx ($by + 10) 3.5 5 @(25, 10, 10)
  if ($f -ge 8) { # мандибулы при атаке
    $m = Pen 60 15 10 3
    $g.DrawLine($m, [float]($cx - 8), [float]($by + 26), [float]($cx - 3), [float]($by + 31))
    $g.DrawLine($m, [float]($cx + 8), [float]($by + 26), [float]($cx + 3), [float]($by + 31))
    $m.Dispose()
  }
}
$g.Dispose()
$sheet.Save((Join-Path $outDir 'fabre.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$sheet.Dispose()
Write-Host 'fabre.png OK'

# ---------- Hero (рыцарь) ----------
$pair = New-Sheet; $sheet = $pair[0]; $g = $pair[1]
for ($f = 0; $f -lt $FRAMES; $f++) {
  $ox = $f * $FW
  $cx = [float]($ox + $FW / 2.0)
  $walk = ($f -ge 4 -and $f -lt 8)
  $legOff = 0.0; if ($walk) { if ($f % 2 -eq 0) { $legOff = 3 } else { $legOff = -3 } }
  $bobY = 0.0; if ($f -lt 4) { $bobY = [Math]::Sin($f / 4.0 * [Math]::PI * 2) * 1.5 }
  $top = [float](10 + $bobY)
  # ноги
  $legs = Pen 60 60 90 5
  $g.DrawLine($legs, [float]($cx - 6), [float]($top + 34), [float]($cx - 6 - $legOff), [float]($top + 48))
  $g.DrawLine($legs, [float]($cx + 6), [float]($top + 34), [float]($cx + 6 + $legOff), [float]($top + 48))
  $legs.Dispose()
  # тело (туника)
  $torso = Brush 59 91 214 255
  $g.FillRectangle($torso, [float]($cx - 11), [float]($top + 16), 22, 20)
  $torso.Dispose()
  # пояс
  $belt = Brush 201 168 76 255
  $g.FillRectangle($belt, [float]($cx - 11), [float]($top + 30), 22, 4)
  $belt.Dispose()
  # голова
  $head = Brush 240 200 160 255
  $g.FillEllipse($head, [float]($cx - 9), [float]($top - 2), 18, 18)
  $head.Dispose()
  # шлем
  $helm = Brush 150 156 168 255
  $g.FillEllipse($helm, [float]($cx - 10), [float]($top - 5), 20, 12)
  $helm.Dispose()
  # глаза
  $eye = Brush 30 30 30 255
  $g.FillEllipse($eye, [float]($cx - 5), [float]($top + 5), 3, 4)
  $g.FillEllipse($eye, [float]($cx + 2), [float]($top + 5), 3, 4)
  $eye.Dispose()
  # щит
  $shield = Brush 139 90 43 255
  $g.FillEllipse($shield, [float]($cx - 20), [float]($top + 18), 10, 14)
  $shield.Dispose()
  # меч (поворот вокруг руки)
  $swing = 0.6
  $atk = ($f -ge 8)
  if ($atk) { if ($f -eq 8) { $swing = -0.9 } else { $swing = 0.5 } }
  $state = $g.Save()
  $g.TranslateTransform([float]($cx + 12), [float]($top + 22))
  $g.RotateTransform([single]($swing * 57.3))
  $blade = Pen 220 226 236 3
  $g.DrawLine($blade, 0, 0, 0, -20)
  $blade.Dispose()
  $hilt = Pen 201 168 76 4
  $g.DrawLine($hilt, -4, 0, 4, 0)
  $hilt.Dispose()
  $g.Restore($state)
}
$g.Dispose()
$sheet.Save((Join-Path $outDir 'hero.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$sheet.Dispose()
Write-Host 'hero.png OK'
Write-Host "Готово: $outDir"