<#
Comprueba si Bambu Studio puede laminar desde la línea de órdenes en este PC.

  powershell -ExecutionPolicy Bypass -File probar_laminado.ps1

Usa la carpeta «Revisor 3D\Prueba de laminado» de tu usuario, con dos archivos que guardas tú:
  prueba.3mf        el proyecto (Archivo > Guardar proyecto como)
  gui.gcode.3mf     el mismo, ya laminado en la ventana (exportar la placa laminada)

Lamina una COPIA de prueba.3mf, comprueba que el resultado es nuevo y lo compara con gui.gcode.3mf.
No conecta con la impresora, no envía G-code, no pulsa nada en la ventana y no cambia tus archivos.
#>
param([string]$Carpeta, [string]$Programa, [int]$Placa = 1, [int]$Minutos = 10)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
if (-not $Carpeta) { $Carpeta = Join-Path (Join-Path $HOME 'Revisor 3D') 'Prueba de laminado' }
$EsWindows = [IO.Path]::DirectorySeparatorChar -eq '\'
$Lineas = New-Object Collections.Generic.List[string]

function Decir([string]$Texto) {
    $t = $Texto.Replace($HOME, '~')
    if ($env:USERNAME -and $env:USERNAME.Length -gt 2) { $t = $t -replace [regex]::Escape($env:USERNAME), '<usuario>' }
    $script:Lineas.Add($t); Write-Host $t
}

function Huella([string]$Ruta) { return (Get-FileHash -LiteralPath $Ruta -Algorithm SHA256).Hash.ToLowerInvariant() }

function Buscar-Programa {
    $rutas = @()
    if ($EsWindows) {
        $claves = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
        foreach ($k in Get-ItemProperty $claves -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*Bambu Studio*' }) {
            if ($k.InstallLocation) { $rutas += Join-Path $k.InstallLocation.Trim('"') 'bambu-studio.exe' }
            if ($k.DisplayIcon) { $rutas += ($k.DisplayIcon -replace ',\d+$', '').Trim('"') }
        }
        $rutas += @(Get-Process bambu-studio -ErrorAction SilentlyContinue | ForEach-Object { $_.Path })
        foreach ($b in $env:ProgramFiles, ${env:ProgramFiles(x86)}, "$env:LOCALAPPDATA\Programs") { if ($b) { $rutas += Join-Path $b 'Bambu Studio\bambu-studio.exe' } }
    }
    return $rutas | Where-Object { $_ -and $_ -like '*bambu-studio.exe' -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
}

# Ejecuta el programa sin ventana de consola y devuelve lo que ha dicho y cómo ha terminado.
function Ejecutar([string[]]$Opciones, [string]$Donde, [int]$Segundos) {
    $i = New-Object Diagnostics.ProcessStartInfo
    $i.FileName = $script:Programa
    $i.Arguments = ($Opciones | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
    $i.WorkingDirectory = $Donde; $i.UseShellExecute = $false; $i.CreateNoWindow = $true
    $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true
    $reloj = [Diagnostics.Stopwatch]::StartNew()
    $p = [Diagnostics.Process]::Start($i)
    $sal = $p.StandardOutput.ReadToEndAsync(); $err = $p.StandardError.ReadToEndAsync()
    $acabo = $p.WaitForExit($Segundos * 1000)
    if (-not $acabo) { try { $p.Kill() } catch { }; $null = $p.WaitForExit(5000) }
    $texto = ''
    foreach ($t in $sal, $err) { try { if ($t.Wait(5000)) { $texto += $t.Result } } catch { } }
    return @{ Acabo = $acabo; Codigo = $(if ($acabo) { $p.ExitCode } else { $null }); Texto = $texto; Segundos = [Math]::Round($reloj.Elapsed.TotalSeconds, 1); Orden = $i.Arguments }
}

function Leer-Entrada($Zip, [string]$Nombre) {
    $e = $Zip.Entries | Where-Object { $_.FullName -eq $Nombre } | Select-Object -First 1
    if (-not $e) { return $null }
    $r = New-Object IO.StreamReader($e.Open(), [Text.Encoding]::UTF8)
    try { return $r.ReadToEnd() } finally { $r.Dispose() }
}

# Perfiles que pide un proyecto y si están en este PC.
function Mostrar-Perfiles([string]$Ruta) {
    $zip = [IO.Compression.ZipFile]::OpenRead($Ruta)
    try { $texto = Leer-Entrada $zip 'Metadata/project_settings.config' } finally { $zip.Dispose() }
    if (-not $texto) { Decir '  El proyecto no lleva perfiles dentro (no hay project_settings.config).'; return }
    $c = $texto | ConvertFrom-Json
    Decir "  Guardado con Bambu Studio $($c.version). Impresora: $($c.printer_model). Cama: $($c.curr_bed_type)"
    $grupos = @(@('machine', @($c.printer_settings_id)), @('process', @($c.print_settings_id)), @('filament', @($c.filament_settings_id)))
    foreach ($g in $grupos) {
        foreach ($n in $g[1] | Where-Object { $_ } | Select-Object -Unique) {
            $sistema = Join-Path (Split-Path -Parent $script:Programa) "resources\profiles\BBL\$($g[0])\$n.json"
            $donde = 'NO ENCONTRADO en este PC (el proyecto lleva sus valores dentro)'
            if (Test-Path -LiteralPath $sistema) { $donde = 'de Bambu Studio' }
            elseif ($env:APPDATA) {
                $propio = Get-ChildItem -Path (Join-Path $env:APPDATA "BambuStudio\user\*\$($g[0])") -Filter '*.json' -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -eq $n } | Select-Object -First 1
                if ($propio) { $donde = 'tuyo' }
            }
            Decir "  Perfil $($g[0]): $n -> $donde"
        }
    }
}

# Datos de una placa laminada. Solo valen si el archivo lleva G-code: un proyecto normal puede guardar
# tiempos y gramos de un laminado antiguo.
function Leer-Laminado([string]$Ruta, [int]$Indice) {
    $d = @{ Gcode = $false; Ajustes = @{}; Cabecera = @(); Capas = 0; Avisos = @(); Filamentos = @() }
    $zip = [IO.Compression.ZipFile]::OpenRead($Ruta)
    try {
        $d.Entradas = @($zip.Entries | Where-Object { $_.FullName -match '\.gcode|slice_info|plate_\d+\.(json|png)$|/top_|/pick_' } | ForEach-Object { "$($_.FullName) ($($_.Length))" })
        $d.PlacasConGcode = @($zip.Entries | Where-Object { $_.FullName -match '^Metadata/plate_(\d+)\.gcode$' } | ForEach-Object { [int]([regex]::Match($_.FullName, '\d+').Value) })
        $texto = Leer-Entrada $zip 'Metadata/slice_info.config'
        if ($texto) {
            foreach ($pl in @(([xml]$texto).config.plate)) {
                $m = @{}; foreach ($x in @($pl.metadata)) { if ($x) { $m[$x.key] = $x.value } }
                if ([int]$m['index'] -ne $Indice) { continue }
                $d.Resumen = $m
                $d.Filamentos = @($pl.filament | Where-Object { $_ } | ForEach-Object { "$($_.id) $($_.type) $($_.color): $($_.used_g) g, $($_.used_m) m" })
                $d.Avisos = @($pl.warning | Where-Object { $_ } | ForEach-Object { "$($_.msg) (nivel $($_.level), $($_.error_code))" })
            }
        }
        $e = $zip.Entries | Where-Object { $_.FullName -eq "Metadata/plate_$Indice.gcode" } | Select-Object -First 1
        if ($e) {
            $d.Gcode = $true; $d.Bytes = $e.Length; $zona = ''
            $r = New-Object IO.StreamReader($e.Open(), [Text.Encoding]::UTF8)
            try {
                while ($null -ne ($l = $r.ReadLine())) {
                    if ($l.Length -eq 0 -or $l[0] -ne ';') { continue }
                    if ($l -eq '; HEADER_BLOCK_START') { $zona = 'c'; continue }
                    if ($l -eq '; CONFIG_BLOCK_START') { $zona = 'a'; continue }
                    if ($l -like '; *_BLOCK_END') { $zona = ''; continue }
                    if ($l -eq '; CHANGE_LAYER') { $d.Capas++; continue }
                    if ($zona -eq 'c') { $d.Cabecera += $l.Substring(1).Trim() }
                    elseif ($zona -eq 'a') { $k = $l.IndexOf(' = '); if ($k -gt 2) { $d.Ajustes[$l.Substring(2, $k - 2)] = $l.Substring($k + 3) } }
                }
            } finally { $r.Dispose() }
        }
    } finally { $zip.Dispose() }
    return $d
}

function Mostrar-Laminado([string]$Titulo, $D) {
    Decir ''; Decir "== $Titulo"
    Decir "  G-code dentro: $(if ($D.Gcode) { "sí, $($D.Bytes) bytes, $($D.Capas) capas" } else { 'NO' }). Placas con G-code: $($D.PlacasConGcode -join ', ')"
    if (-not $D.Gcode) { Decir '  Sin G-code no hay laminado: si trae tiempos o gramos, son de uno anterior y no los muestro.'; return }
    if ($D.Resumen) { Decir "  Tiempo: $($D.Resumen['prediction']) s. Peso: $($D.Resumen['weight']) g. Soportes: $($D.Resumen['support_used']). Impresora: $($D.Resumen['printer_model_id'])" }
    foreach ($f in $D.Filamentos) { Decir "  Filamento $f" }
    foreach ($a in $D.Avisos) { Decir "  AVISO $a" }
    foreach ($c in $D.Cabecera) { Decir "  | $c" }
}

$viable = $false
try {
    $null = [IO.Directory]::CreateDirectory($Carpeta)
    Decir 'INFORME DE LAMINADO - REVISOR 3D'
    Decir "Fecha: $((Get-Date).ToString('dd/MM/yyyy HH:mm')). Sistema: $([Environment]::OSVersion.VersionString). PowerShell $($PSVersionTable.PSVersion)"
    if (-not $Programa) { $Programa = Buscar-Programa }
    if (-not $Programa) { throw 'No encuentro Bambu Studio en este PC. Repite añadiendo: -Programa "ruta\bambu-studio.exe"' }
    Decir "Programa: $Programa"
    if ($EsWindows) { Decir "Versión: $((Get-Item -LiteralPath $Programa).VersionInfo.ProductVersion) / $((Get-Item -LiteralPath $Programa).VersionInfo.FileVersion)" }

    $origen = Join-Path $Carpeta 'prueba.3mf'
    if (-not (Test-Path -LiteralPath $origen)) { throw "Falta el proyecto. Guárdalo en Bambu Studio como: $origen" }
    $trabajo = Join-Path $Carpeta "resultado $((Get-Date).ToString('yyyyMMdd-HHmmss'))"
    $null = [IO.Directory]::CreateDirectory($trabajo)

    Decir ''; Decir '== Opciones que admite esta versión (--help)'
    $h = Ejecutar @('--help') $trabajo 40
    [IO.File]::WriteAllText((Join-Path $trabajo 'ayuda.txt'), $h.Texto)
    Decir "  Terminó: $($h.Acabo). Código: $($h.Codigo). Texto: $($h.Texto.Length) caracteres"
    foreach ($o in 'slice', 'export-3mf', 'export-slicedata', 'outputdir', 'load-settings', 'load-filaments', 'allow-newer-file', 'no-check', 'min-save', 'debug') {
        $l = $h.Texto -split "`r?`n" | Where-Object { $_ -match "--$o\b" } | Select-Object -First 1
        Decir "  --$o : $(if ($l) { $l.Trim() } else { 'no aparece' })"
    }

    Decir ''; Decir "== Proyecto de prueba"
    $antes = Huella $origen
    Decir "  prueba.3mf, $((Get-Item -LiteralPath $origen).Length) bytes, SHA-256 $antes"
    Mostrar-Perfiles $origen

    # Dos formas de pedir lo mismo, porque no todas las versiones tratan igual la carpeta de salida.
    $copia = Join-Path $trabajo 'copia.3mf'
    Copy-Item -LiteralPath $origen -Destination $copia
    $n = 0; $cli = $null
    $formas = @(@('--slice', "$Placa", '--debug', '2', '--outputdir', $trabajo, '--export-3mf', 'cli.gcode.3mf', $copia),
                @('--slice', "$Placa", '--debug', '2', '--export-3mf', 'cli.gcode.3mf', $copia))
    foreach ($opciones in $formas) {
        $n++
        Decir ''; Decir "== Intento $n"
        $r = Ejecutar $opciones $trabajo ($Minutos * 60)
        [IO.File]::WriteAllText((Join-Path $trabajo "intento$n.txt"), $r.Texto)
        Decir "  bambu-studio.exe $($r.Orden)"
        Decir "  $(if ($r.Acabo) { "Terminó en $($r.Segundos) s con código $($r.Codigo)" } else { "NO TERMINÓ en $Minutos minutos; lo he cerrado" })"
        foreach ($l in @($r.Texto -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 15)) { Decir "  > $l" }
        $json = Join-Path $trabajo 'result.json'
        if (Test-Path -LiteralPath $json) { Decir "  result.json: $([IO.File]::ReadAllText($json))"; [IO.File]::Move($json, (Join-Path $trabajo "result$n.json")) }
        $salida = Join-Path $trabajo 'cli.gcode.3mf'
        if (Test-Path -LiteralPath $salida) {
            $cli = Leer-Laminado $salida $Placa
            if ($r.Codigo -eq 0 -and $cli.Gcode) { break }
        }
        Decir '  No ha generado un laminado válido.'
    }
    Decir ''; Decir "  Archivos creados: $(@(Get-ChildItem -LiteralPath $trabajo -Recurse -File | ForEach-Object { "$($_.Name) ($($_.Length))" }) -join '; ')"
    Decir "  prueba.3mf sin cambios: $(if ((Huella $origen) -eq $antes) { 'sí' } else { 'NO' })"

    if ($cli) {
        Mostrar-Laminado "Resultado por línea de órdenes (placa $Placa)" $cli
        Decir "  Contenido: $($cli.Entradas -join '; ')"
        $viable = $r.Codigo -eq 0 -and $cli.Gcode -and $cli.Capas -gt 0 -and $cli.Resumen -and [double]::Parse($cli.Resumen['prediction'], [Globalization.CultureInfo]::InvariantCulture) -gt 0 -and [double]::Parse($cli.Resumen['weight'], [Globalization.CultureInfo]::InvariantCulture) -gt 0
    }

    $gui = Join-Path $Carpeta 'gui.gcode.3mf'
    if ($cli -and $cli.Gcode -and (Test-Path -LiteralPath $gui)) {
        $g = Leer-Laminado $gui $Placa
        Mostrar-Laminado "Resultado de la ventana (gui.gcode.3mf)" $g
        Decir ''; Decir '== Comparación'
        if (-not $g.Gcode) { Decir '  gui.gcode.3mf no lleva G-code: exporta la placa ya laminada, no el proyecto.' }
        else {
            foreach ($k in @(@('prediction', 'Tiempo (s)'), @('weight', 'Peso (g)'))) {
                $a = $cli.Resumen[$k[0]]; $b = $g.Resumen[$k[0]]
                Decir "  $($k[1]): órdenes $a, ventana $b -> $(if ($a -eq $b) { 'IGUAL' } else { 'DISTINTO' })"
            }
            Decir "  Capas: órdenes $($cli.Capas), ventana $($g.Capas) -> $(if ($cli.Capas -eq $g.Capas) { 'IGUAL' } else { 'DISTINTO' })"
            $dif = @(@($cli.Ajustes.Keys) + @($g.Ajustes.Keys) | Sort-Object -Unique | Where-Object { $cli.Ajustes[$_] -cne $g.Ajustes[$_] })
            Decir "  Ajustes comparados: $($g.Ajustes.Count). Distintos: $($dif.Count)"
            foreach ($k in $dif | Select-Object -First 40) {
                $corta = { param($v) if ($null -eq $v) { '(no está)' } elseif ($v.Length -gt 60) { $v.Substring(0, 60) + '...' } else { $v } }
                Decir "    $k : órdenes [$(& $corta $cli.Ajustes[$k])] ventana [$(& $corta $g.Ajustes[$k])]"
            }
        }
    } elseif (-not (Test-Path -LiteralPath $gui)) { Decir ''; Decir 'Sin comparar: falta gui.gcode.3mf.' }
} catch {
    Decir ''; Decir "NO SE HA COMPLETADO: $($_.Exception.Message)"
}
Decir ''
Decir "CONCLUSIÓN: $(if ($viable) { 'la línea de órdenes ha generado un laminado nuevo, con tiempo y peso.' } else { 'no se ha podido laminar por línea de órdenes.' })"
$informe = Join-Path $Carpeta 'informe.txt'
[IO.File]::WriteAllText($informe, ($Lineas -join "`r`n"), (New-Object Text.UTF8Encoding($true)))
try { Set-Clipboard -Value ($Lineas -join "`r`n"); Write-Host "`nEl informe ya está copiado: pégalo en el chat con Ctrl+V." } catch { }
Write-Host "También está en: $informe"
exit $(if ($viable) { 0 } else { 1 })
