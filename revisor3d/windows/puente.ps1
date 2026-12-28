<#
Puente entre este PC y el Revisor 3D.

  powershell -ExecutionPolicy Bypass -File puente.ps1 -Instalar   # carpetas y arranque con Windows
  powershell -ExecutionPolicy Bypass -File puente.ps1 -Quitar     # lo deshace; no borra tus carpetas

Crea «Revisor 3D» en tu carpeta de usuario:
  1. Para revisar   Lo que guardes aquí (.3mf o .stl) se envía solo. El nombre del archivo es el pedido:
                    un nombre nuevo crea el pedido, y el mismo nombre con cambios sube una revisión.
  2. Aprobados      El archivo exacto que has aprobado, comprobado por su SHA-256 y de solo lectura.
     Ya no vigentes Los que dejan de valer porque hay otra versión o has retirado la aprobación.
  3. Copias de seguridad   Una vez al día, y solo si hay algo nuevo, lo que falte de los pedidos del Debian.
  Estado.txt        Cómo va cada pedido y qué cambios has pedido.

Habla con el Revisor por Tailscale. No abre puertos, no guarda contraseñas, no modifica modelos y no
se conecta a Bambu Studio ni a la impresora. Nunca borra tus archivos.
#>
param([switch]$Instalar, [switch]$Quitar, [switch]$UnaVez, [string]$Direccion, [string]$Carpeta, [int]$Reposo = 15)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http

$Datos = Join-Path $(if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME '.local' }) 'Revisor3D'
$Config = Join-Path $Datos 'puente.json'
$Puerto = 8093
$EsWindows = [IO.Path]::DirectorySeparatorChar -eq '\'

# ---------------------------------------------------------------- Revisor

$Cliente = $null
function Iniciar-Cliente {
    $manejador = New-Object System.Net.Http.HttpClientHandler
    $manejador.UseProxy = $false
    $script:Cliente = New-Object System.Net.Http.HttpClient($manejador)
    $script:Cliente.Timeout = [TimeSpan]::FromMinutes(15)
    $script:Cliente.DefaultRequestHeaders.ExpectContinue = $false
}

# Un rechazo del Revisor (400-499) lleva Codigo; un fallo de conexión, no.
function Pedir([string]$Ruta, [byte[]]$Cuerpo, [switch]$Bytes) {
    $codigo = 0; $texto = ''
    try {
        if ($null -ne $Cuerpo) {
            $contenido = New-Object System.Net.Http.ByteArrayContent(, $Cuerpo)
            $contenido.Headers.ContentType = New-Object System.Net.Http.Headers.MediaTypeHeaderValue('application/octet-stream')
            $r = $script:Cliente.PostAsync("$script:Url$Ruta", $contenido).GetAwaiter().GetResult()
        } else {
            $r = $script:Cliente.GetAsync("$script:Url$Ruta").GetAwaiter().GetResult()
        }
        $codigo = [int]$r.StatusCode
        $datos = $r.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    } catch {
        throw 'No hay conexión con el Revisor'
    }
    if ($codigo -ge 200 -and $codigo -lt 300) {
        if ($Bytes) { return , $datos }
        return [Text.Encoding]::UTF8.GetString($datos) | ConvertFrom-Json
    }
    try { $texto = ([Text.Encoding]::UTF8.GetString($datos) | ConvertFrom-Json).error } catch { $texto = "error $codigo" }
    $e = New-Object System.Exception($texto)
    $e.Data['Codigo'] = $codigo
    throw $e
}

function Huella([byte[]]$Datos) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($Datos)) -replace '-', '').ToLowerInvariant() } finally { $sha.Dispose() }
}

function Escribir-Texto([string]$Ruta, [string]$Texto) {
    # Con marca UTF-8, para que el Bloc de notas muestre bien los acentos.
    [IO.File]::WriteAllText($Ruta, $Texto, (New-Object Text.UTF8Encoding($true)))
}

# «Boda  Marta.3mf» y «boda marta» son el mismo pedido.
function Clave([string]$Nombre) {
    $n = ($Nombre -replace '\s+', ' ').Trim() -replace '(?i)\.(3mf|stl)$', ''
    if ($n.Length -gt 110) { $n = $n.Substring(0, 110) }
    return $n.Trim().ToLowerInvariant()
}

# ---------------------------------------------------------------- 1. Para revisar

$Rechazados = @{}      # huella -> motivo; no se reintenta hasta que cambie el archivo
$Conocidos = @{}       # ruta|tamaño|fecha -> huella ya atendida

function Enviar-Nuevos($Pedidos, $Detalles) {
    $avisos = @()
    foreach ($f in @(Get-ChildItem -LiteralPath $script:Entrada -File | Where-Object { $_.Extension -match '(?i)^\.(3mf|stl)$' -and $_.Name -notmatch '^[~.]' } | Sort-Object LastWriteTime)) {
        $sello = "$($f.FullName)|$($f.Length)|$($f.LastWriteTimeUtc.Ticks)"
        if ($script:Conocidos.ContainsKey($sello)) {
            $motivo = $script:Rechazados[$script:Conocidos[$sello]]
            if ($motivo) { $avisos += "$($f.Name): $motivo" }
            continue
        }
        # Se espera a que el programa que lo guarda haya terminado.
        if (((Get-Date).ToUniversalTime() - $f.LastWriteTimeUtc).TotalSeconds -lt $Reposo -or $f.Length -eq 0) { continue }
        try {
            $abierto = [IO.File]::Open($f.FullName, 'Open', 'Read', 'Read')
            try {
                $datos = New-Object byte[] $abierto.Length
                $leido = 0
                while ($leido -lt $datos.Length) {
                    $n = $abierto.Read($datos, $leido, $datos.Length - $leido)
                    if ($n -le 0) { break }
                    $leido += $n
                }
            } finally { $abierto.Dispose() }
            if ($leido -ne $datos.Length) { continue }
        } catch { continue }                       # todavía se está guardando
        $huella = Huella $datos
        $clave = Clave $f.Name
        $mismos = @($Pedidos | Where-Object { (Clave $_.referencia) -eq $clave })

        # ¿Ya está en alguno de los pedidos con ese nombre, aunque sea antiguo o esté archivado?
        $ya = $false
        foreach ($p in $mismos) {
            if (-not $Detalles.ContainsKey($p.id)) { $Detalles[$p.id] = Pedir "/api/pedidos/$($p.id)" }
            if (@($Detalles[$p.id].versions | ForEach-Object { $_.sha256 }) -contains $huella) { $ya = $true }
        }
        if (-not $ya -and -not $script:Rechazados.ContainsKey($huella)) {
            $nombre = [Uri]::EscapeDataString($f.Name)
            $activo = $mismos | Where-Object { -not $_.archivado } | Select-Object -First 1
            try {
                if ($activo) {
                    $r = Pedir "/api/pedidos/$($activo.id)/revisiones?nombre=$nombre" $datos
                    Avisar "$($f.BaseName): enviada la $($r.version.id). Queda pendiente de tu aprobación."
                } else {
                    $ref = [Uri]::EscapeDataString((($f.BaseName -replace '\s+', ' ').Trim()))
                    $null = Pedir "/api/pedidos?nombre=$nombre&referencia=$ref" $datos
                    Avisar "$($f.BaseName): pedido nuevo enviado. Queda pendiente de tu aprobación."
                }
                $script:Cambios = $true
            } catch {
                $codigo = $_.Exception.Data['Codigo']
                if (-not $codigo -or $codigo -ge 500) { throw }
                $script:Rechazados[$huella] = $_.Exception.Message
                $avisos += "$($f.Name): $($_.Exception.Message)"
                Avisar "$($f.Name) no se ha podido enviar: $($_.Exception.Message)"
            }
        }
        $script:Conocidos[$sello] = $huella
        if ($script:Cambios) { break }             # vuelve a leer los pedidos antes de seguir
    }
    return , $avisos
}

# ---------------------------------------------------------------- 2. Aprobados

function Nombre-Aprobado($Pedido, $Version) {
    $base = (Clave-Visible $Pedido.referencia) -replace '[<>:"/\\|?*\x00-\x1f]', '_'
    if ($base.Length -gt 80) { $base = $base.Substring(0, 80) }
    $base = $base.Trim().TrimEnd('.')
    if (-not $base) { $base = 'Pedido' }
    return "$base - $($Version.id) ($($Pedido.id.Substring($Pedido.id.Length - 6)))$([IO.Path]::GetExtension($Version.archivo))"
}
function Clave-Visible([string]$Nombre) { return ($Nombre -replace '\s+', ' ').Trim() -replace '(?i)\.(3mf|stl)$', '' }

$Comprobados = @{}     # ruta|tamaño|fecha -> huella

function Apartar($Archivo, [string]$Marca) {
    $destino = Join-Path $script:Retirados "$($Archivo.BaseName)$Marca$($Archivo.Extension)"
    $n = 2
    while (Test-Path -LiteralPath $destino) { $destino = Join-Path $script:Retirados "$($Archivo.BaseName)$Marca [$n]$($Archivo.Extension)"; $n++ }
    [IO.File]::Move($Archivo.FullName, $destino)
}

function Actualizar-Aprobados($Pedidos, $Detalles) {
    $avisos = @(); $quiero = @{}
    foreach ($p in @($Pedidos | Where-Object { -not $_.archivado -and $_.estado -eq 'aprobado' })) {
        $v = @($Detalles[$p.id].versions)[-1]
        $quiero[(Nombre-Aprobado $p $v)] = @{ Pedido = $p.id; Version = $v }
    }
    # Solo se tocan los archivos que creó el puente: acaban en «(abc123).3mf».
    foreach ($f in @(Get-ChildItem -LiteralPath $script:Aprobados -File | Where-Object { $_.Name -match ' - v\d+ \([0-9a-f]{6}\)\.(3mf|stl)$' })) {
        try {
            if (-not $quiero.ContainsKey($f.Name)) { Apartar $f ''; continue }
            $sello = "$($f.FullName)|$($f.Length)|$($f.LastWriteTimeUtc.Ticks)"
            if (-not $script:Comprobados.ContainsKey($sello)) { $script:Comprobados[$sello] = Huella ([IO.File]::ReadAllBytes($f.FullName)) }
            if ($script:Comprobados[$sello] -eq $quiero[$f.Name].Version.sha256) { $quiero.Remove($f.Name) }
            else { Apartar $f ' MODIFICADO' }      # ya no es lo que aprobaste
        } catch {
            $avisos += "Cierra $($f.Name) en Bambu Studio: ese archivo ya no es el aprobado."
            $quiero.Remove($f.Name)
        }
    }
    foreach ($nombre in @($quiero.Keys)) {
        $q = $quiero[$nombre]
        $datos = Pedir "/archivos/$($q.Pedido)/$($q.Version.id)" -Bytes
        if ((Huella $datos) -ne $q.Version.sha256) { $avisos += "${nombre}: la descarga no coincide con lo aprobado. Se repetirá."; continue }
        $final = Join-Path $script:Aprobados $nombre
        [IO.File]::WriteAllBytes("$final.parte", $datos)
        [IO.File]::Move("$final.parte", $final)
        [IO.File]::SetAttributes($final, 'ReadOnly')
        Avisar "$nombre aprobado. Ya lo tienes en «2. Aprobados»."
    }
    return , $avisos
}

# ---------------------------------------------------------------- 3. Copias de seguridad

$CopiaEstado = Join-Path $Datos 'copia.json'
$CopiaTexto = ''; $CopiaMirada = [DateTime]::MinValue

function Huella-Archivo([string]$Ruta) {
    $sha = [Security.Cryptography.SHA256]::Create(); $f = [IO.File]::OpenRead($Ruta)
    try { return ([BitConverter]::ToString($sha.ComputeHash($f)) -replace '-', '').ToLowerInvariant() } finally { $f.Dispose(); $sha.Dispose() }
}

function Leer-Copia {
    try { return [IO.File]::ReadAllText($CopiaEstado) | ConvertFrom-Json } catch { return $null }
}

# Deja «pedidos» igual que en el Debian. Cada modelo se guarda una vez; las fichas y los registros que
# cambian se apartan antes en «Versiones anteriores». Lo que falte en el Debian no se borra aquí.
function Copiar-Seguridad {
    $anterior = Leer-Copia
    $pedidos = Join-Path $script:Copias 'pedidos'
    $existe = Test-Path -LiteralPath $pedidos
    $hoy = (Get-Date).ToString('yyyy-MM-dd')
    if ($anterior -and $existe) {
        $script:CopiaTexto = "Copia de seguridad: última el $($anterior.cuando), $($anterior.pedidos) pedidos."
        if ($anterior.dia -eq $hoy) { return }     # la de hoy ya está hecha
    }
    if (-not $UnaVez -and ((Get-Date) - $script:CopiaMirada).TotalMinutes -lt 10) { return }
    $script:CopiaMirada = Get-Date
    $indice = Pedir '/api/copia'
    if (-not $indice.pedidos) { return }
    if ($anterior -and $existe -and $anterior.huella -eq $indice.huella) {
        $script:CopiaTexto += ' No hay nada nuevo desde entonces.'
        return
    }
    $nuevos = 0
    foreach ($a in $indice.archivos) {
        $destino = Join-Path (Join-Path $pedidos $a.pedido) ($a.archivo -replace '/', [IO.Path]::DirectorySeparatorChar)
        $hay = Test-Path -LiteralPath $destino
        if ($hay -and (Huella-Archivo $destino) -eq $a.sha256) { continue }
        $datos = Pedir "/api/copia/$($a.pedido)/$($a.archivo)" -Bytes
        if ((Huella $datos) -ne $a.sha256) { throw "$($a.pedido): $($a.archivo) no coincide con su huella. Se repetirá" }
        $null = [IO.Directory]::CreateDirectory((Split-Path -Parent $destino))
        [IO.File]::WriteAllBytes("$destino.parte", $datos)
        if ($hay) {
            $viejos = Join-Path (Join-Path $script:Copias 'Versiones anteriores') (Join-Path $hoy $a.pedido)
            $null = [IO.Directory]::CreateDirectory($viejos)
            $viejo = Join-Path $viejos (Split-Path -Leaf $destino); $n = 2
            while (Test-Path -LiteralPath $viejo) { $viejo = Join-Path $viejos "[$n] $(Split-Path -Leaf $destino)"; $n++ }
            [IO.File]::Move($destino, $viejo)
        }
        [IO.File]::Move("$destino.parte", $destino)
        $nuevos++
    }
    Escribir-Texto (Join-Path $script:Copias 'LEEME - cómo recuperar.txt') (@(
        'COPIA DE SEGURIDAD DEL REVISOR 3D', '',
        'La carpeta «pedidos» es una copia exacta de los pedidos del Debian, con sus aprobaciones.', '',
        'Para recuperarlos en un Debian con el Revisor ya instalado, desde PowerShell y en esta carpeta:', '',
        '  scp -r -o PubkeyAuthentication=no pedidos atlantis@192.168.1.10:revisor3d-pr3/revisor3d/data/', '',
        'OJO: sustituye las fichas de los pedidos que ya existan allí por las de esta copia.',
        'Después recarga el Revisor.') -join "`r`n")
    $cuando = (Get-Date).ToString('dd/MM/yyyy HH:mm')
    Escribir-Texto $CopiaEstado (@{ dia = $hoy; cuando = $cuando; huella = $indice.huella; pedidos = $indice.pedidos } | ConvertTo-Json)
    $script:CopiaTexto = "Copia de seguridad: última el $cuando, $($indice.pedidos) pedidos."
    Write-Host "Copia de seguridad hecha: $nuevos archivos nuevos."
}

# ---------------------------------------------------------------- Estado y avisos

function Avisar([string]$Texto) {
    Write-Host $Texto
    if ($script:Icono) { try { $script:Icono.ShowBalloonTip(8000, 'Revisor 3D', $Texto, 'Info') } catch { } }
}

function Escribir-Estado($Pedidos, $Detalles, $Avisos, [string]$Problema) {
    $l = New-Object Collections.Generic.List[string]
    $l.Add('REVISOR 3D'); $l.Add("Para revisar o aprobar: $script:Url"); $l.Add('')
    if ($Problema) { $l.Add("ATENCIÓN: $Problema"); $l.Add('Comprueba que Tailscale está conectado. Se reintenta solo.'); $l.Add('') }
    if ($Avisos.Count) { $l.Add('ATENCIÓN'); foreach ($a in $Avisos) { $l.Add("  - $a") }; $l.Add('') }
    foreach ($p in @($Pedidos | Where-Object { -not $_.archivado })) {
        $d = $Detalles[$p.id]; $v = @($d.versions)[-1]
        $l.Add("$(Clave-Visible $p.referencia)  ($($p.id))"); $l.Add("  $($d.resumen.texto_estado)")
        if (-not $v.aprobacion) { foreach ($n in @($v.notas | Where-Object { $_ })) { $l.Add("  CAMBIO PEDIDO$(if ($n.placa) { " en $($n.placa)" }): $($n.texto)") } }
        if ($v.placas_excluidas) { foreach ($x in $v.placas_excluidas.PSObject.Properties) { $l.Add("  $($x.Value.placa.nombre): no se fabrica") } }
        $l.Add('')
    }
    if (-not @($Pedidos | Where-Object { -not $_.archivado }).Count -and -not $Problema) { $l.Add('No hay pedidos. Guarda un .3mf o .stl en «1. Para revisar».') }
    if ($script:CopiaTexto) { $l.Add($script:CopiaTexto) }
    $texto = $l -join "`r`n"
    if ($texto -cne $script:UltimoEstado) { try { Escribir-Texto (Join-Path $script:Raiz 'Estado.txt') $texto; $script:UltimoEstado = $texto } catch { } }
}

$Notas = $null
function Avisar-Cambios($Pedidos, $Detalles) {
    $ahora = @{}
    foreach ($p in $Pedidos) {
        $v = @($Detalles[$p.id].versions)[-1]
        $lista = @($v.notas | Where-Object { $_ })
        $ahora["$($p.id)|$($v.id)"] = $lista.Count
        if ($null -ne $script:Notas) {
            for ($i = [int]$script:Notas["$($p.id)|$($v.id)"]; $i -lt $lista.Count; $i++) { Avisar "Cambio pedido en $(Clave-Visible $p.referencia): $($lista[$i].texto)" }
        }
    }
    $script:Notas = $ahora
}

function Dar-Vuelta {
    foreach ($c in $script:Entrada, $script:Aprobados, $script:Retirados) { $null = [IO.Directory]::CreateDirectory($c) }
    $pedidos = @(); $detalles = @{}
    try {
        for ($i = 0; $i -lt 50; $i++) {
            $script:Cambios = $false
            $pedidos = @((Pedir '/api/pedidos').pedidos | Where-Object { $_.tipo -eq 'real' }); $detalles = @{}
            foreach ($p in @($pedidos | Where-Object { -not $_.archivado })) { $detalles[$p.id] = Pedir "/api/pedidos/$($p.id)" }
            $avisos = Enviar-Nuevos $pedidos $detalles
            if (-not $script:Cambios) { break }
        }
        $avisos += Actualizar-Aprobados $pedidos $detalles
        $activos = @($pedidos | Where-Object { -not $_.archivado })
        Avisar-Cambios $activos $detalles
        # Un problema con la copia no impide enviar ni recibir archivos.
        try { Copiar-Seguridad } catch { $avisos += "La copia de seguridad no se ha completado: $($_.Exception.Message)"; Write-Host $avisos[-1] }
        Escribir-Estado $pedidos $detalles $avisos ''
        return $true
    } catch {
        Escribir-Estado @() @{} @() $_.Exception.Message
        Write-Host $_.Exception.Message
        return $false
    }
}

# ---------------------------------------------------------------- instalación

function Preparar-Rutas([string]$Base) {
    $script:Raiz = $Base
    $script:Entrada = Join-Path $Base '1. Para revisar'
    $script:Aprobados = Join-Path $Base '2. Aprobados'
    $script:Retirados = Join-Path $script:Aprobados 'Ya no vigentes'
    $script:Copias = Join-Path $Base '3. Copias de seguridad'
}

function Buscar-Revisor {
    $ts = @('tailscale', "$env:ProgramFiles\Tailscale\tailscale.exe") | Where-Object { Get-Command $_ -ErrorAction SilentlyContinue } | Select-Object -First 1
    if (-not $ts) { throw 'Este PC no tiene Tailscale. Instálalo desde https://tailscale.com/download/windows, entra con la misma cuenta que en el iPhone y repite.' }
    $red = (& $ts status --json | Out-String) | ConvertFrom-Json
    if ($red.BackendState -ne 'Running') { throw 'Tailscale no está conectado en este PC. Ábrelo, conéctalo y repite.' }
    $denegado = $false
    foreach ($equipo in @($red.Peer.PSObject.Properties | ForEach-Object { $_.Value } | Where-Object { $_.Online -and $_.DNSName })) {
        $script:Url = "http://$($equipo.DNSName.TrimEnd('.')):$Puerto"
        $prueba = New-Object Net.Sockets.TcpClient
        try { if (-not $prueba.ConnectAsync($equipo.DNSName.TrimEnd('.'), $Puerto).Wait(4000)) { continue } } catch { continue } finally { $prueba.Dispose() }
        try { if ((Pedir '/api/pedidos').app) { return $script:Url } } catch { if ($_.Exception.Data['Codigo'] -eq 403) { $denegado = $true } }
    }
    if ($denegado) { throw 'El Revisor no admite la cuenta de Tailscale de este PC. Usa la misma que en el iPhone.' }
    throw 'No encuentro el Revisor en tu red de Tailscale. Comprueba que el Debian está encendido.'
}

function Parar-Anterior {
    if (-not $EsWindows) { return }
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" |
        Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*Revisor3D\puente.ps1*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Ruta-Arranque { return Join-Path ([Environment]::GetFolderPath('Startup')) 'Revisor 3D.lnk' }

function Crear-Acceso([string]$Donde, [string]$Programa, [string]$Argumentos) {
    $a = (New-Object -ComObject WScript.Shell).CreateShortcut($Donde)
    $a.TargetPath = $Programa; $a.Arguments = $Argumentos; $a.WindowStyle = $(if ($Argumentos) { 7 } else { 1 })
    $a.Save()
}

try {
    Iniciar-Cliente
    if ($Quitar) {
        Parar-Anterior
        foreach ($f in @($(if ($EsWindows) { Ruta-Arranque }), $Config)) { if ($f -and (Test-Path -LiteralPath $f)) { Remove-Item -LiteralPath $f } }
        Write-Host 'Puente quitado. Tus carpetas y archivos siguen donde estaban.'
        exit 0
    }
    if ($Instalar) {
        Write-Host 'Buscando el Revisor en tu red de Tailscale...'
        $Url = if ($Direccion) { $Direccion.TrimEnd('/') } else { Buscar-Revisor }
        $total = @((Pedir '/api/pedidos').pedidos | Where-Object { $_.tipo -eq 'real' }).Count
        Preparar-Rutas $(if ($Carpeta) { $Carpeta } else { Join-Path $HOME 'Revisor 3D' })
        Parar-Anterior
        $null = [IO.Directory]::CreateDirectory($Datos)
        $destino = Join-Path $Datos 'puente.ps1'
        if ($PSCommandPath -ne $destino) { Copy-Item -LiteralPath $PSCommandPath -Destination $destino -Force }
        Escribir-Texto $Config (@{ url = $Url; carpeta = $Raiz } | ConvertTo-Json)
        $bien = Dar-Vuelta
        if ($EsWindows) {
            $ps = Join-Path $PSHOME 'powershell.exe'
            $argumentos = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$destino`""
            Crear-Acceso (Ruta-Arranque) $ps $argumentos
            Crear-Acceso (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Revisor 3D.lnk') $Raiz ''
            Start-Process -FilePath $ps -ArgumentList $argumentos -WindowStyle Hidden
        }
        Write-Host ''
        Write-Host "  $(if ($bien) { 'OK ' } else { 'MAL' }) Conectado al Revisor: $Url ($total pedidos)"
        Write-Host "  OK  Carpeta: $Raiz"
        if ($EsWindows) { Write-Host '  OK  En marcha, y arrancará solo con Windows' }
        exit $(if ($bien) { 0 } else { 1 })
    }

    if (-not (Test-Path -LiteralPath $Config)) { throw 'El puente no está instalado en este PC. Ejecútalo con -Instalar.' }
    $guardado = [IO.File]::ReadAllText($Config) | ConvertFrom-Json
    $Url = $guardado.url
    Preparar-Rutas $guardado.carpeta
    if ($UnaVez) { if (Dar-Vuelta) { exit 0 } else { exit 1 } }

    $creado = $false
    $unico = New-Object Threading.Mutex($true, 'Revisor3D-puente', [ref]$creado)
    if (-not $creado) { exit 0 }                   # ya hay uno en marcha
    if ($EsWindows) {
        try {
            Add-Type -AssemblyName System.Windows.Forms, System.Drawing
            $Icono = New-Object System.Windows.Forms.NotifyIcon
            $Icono.Icon = [System.Drawing.SystemIcons]::Information
            $Icono.Text = 'Revisor 3D'; $Icono.Visible = $true
        } catch { $Icono = $null }
    }
    while ($true) { $null = Dar-Vuelta; [GC]::Collect(); Start-Sleep -Seconds 20 }
} catch {
    Write-Host ''
    Write-Host "NO SE HA COMPLETADO: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
