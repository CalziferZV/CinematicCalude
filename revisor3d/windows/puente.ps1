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

Cuando pulsas «Laminar» en el iPhone, lamina con el Bambu Studio de este PC una copia del 3MF aprobado y
manda los datos. El G-code no sale de aquí y se borra al terminar.

Habla con el Revisor por Tailscale. No abre puertos, no guarda contraseñas, no modifica modelos y no se
conecta a la impresora ni imprime. Nunca borra tus archivos.
#>
param([switch]$Instalar, [switch]$Quitar, [switch]$UnaVez, [string]$Direccion, [string]$Carpeta, [int]$Reposo = 15)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http, System.IO.Compression, System.IO.Compression.FileSystem
$SinConexion = 'No hay conexión con el Revisor'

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
function Pedir([string]$Ruta, [byte[]]$Cuerpo, [switch]$Bytes, [switch]$Json) {
    $codigo = 0; $texto = ''
    try {
        if ($null -ne $Cuerpo) {
            $contenido = New-Object System.Net.Http.ByteArrayContent(, $Cuerpo)
            $contenido.Headers.ContentType = New-Object System.Net.Http.Headers.MediaTypeHeaderValue($(if ($Json) { 'application/json' } else { 'application/octet-stream' }))
            $r = $script:Cliente.PostAsync("$script:Url$Ruta", $contenido).GetAwaiter().GetResult()
        } else {
            $r = $script:Cliente.GetAsync("$script:Url$Ruta").GetAwaiter().GetResult()
        }
        $codigo = [int]$r.StatusCode
        $datos = $r.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    } catch {
        throw $SinConexion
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

# ---------------------------------------------------------------- Laminado con Bambu Studio

# Lee un G-code y se queda con las trayectorias de cada capa (para verlas) y los ajustes. Lo que
# escribe no es G-code ni sirve para imprimir: tramos de 10 bytes con x0, y0, x1, y1, tipo y ancho.
$LectorGcode = @'
using System; using System.Collections.Generic; using System.IO; using System.Security.Cryptography; using System.Text;
public class LectorGcode {
    public Dictionary<string, string> Ajustes = new Dictionary<string, string>();
    public List<string> Cabecera = new List<string>();
    public int Capas; public int Tramos; public bool Demasiados; public string Sha256;
    static readonly string[] Tipos = { "", "Inner wall", "Outer wall", "Overhang wall", "Sparse infill", "Internal solid infill",
        "Top surface", "Bottom surface", "Ironing", "Bridge", "Gap infill", "Skirt", "Brim", "Support", "Support interface",
        "Support transition", "Prime tower", "Custom", "Floating vertical shell" };
    static double Num(string s, ref int i) {
        bool neg = false; double v = 0, f = 0.1;
        if (i < s.Length && (s[i] == '-' || s[i] == '+')) { neg = s[i] == '-'; i++; }
        while (i < s.Length && s[i] >= '0' && s[i] <= '9') v = v * 10 + (s[i++] - '0');
        if (i < s.Length && s[i] == '.') { i++; while (i < s.Length && s[i] >= '0' && s[i] <= '9') { v += (s[i++] - '0') * f; f *= 0.1; } }
        return neg ? -v : v;
    }
    BinaryWriter w; int max; int tipo; int ancho = 42;
    void Tramo(double x0, double y0, double x1, double y1) {
        if (Demasiados || Capas == 0 || tipo == 17) return;
        double m = Math.Max(Math.Max(Math.Abs(x0), Math.Abs(y0)), Math.Max(Math.Abs(x1), Math.Abs(y1)));
        if (m > 500) return;
        if (Tramos >= max) { Demasiados = true; return; }
        w.Write((short)Math.Round(x0 * 60)); w.Write((short)Math.Round(y0 * 60)); w.Write((short)Math.Round(x1 * 60)); w.Write((short)Math.Round(y1 * 60));
        w.Write((byte)tipo); w.Write((byte)ancho); Tramos++;
    }
    public void Leer(Stream origen, string salida, int maximo) {
        max = maximo;
        List<float> alturas = new List<float>(); List<int> inicios = new List<int>();
        string cuerpo = salida + ".parte"; double x = 0, y = 0, e = 0, z = 0; bool relE = true, relXYZ = false; char zona = ' ';
        using (SHA256 sha = SHA256.Create())
        using (CryptoStream cs = new CryptoStream(origen, sha, CryptoStreamMode.Read))
        using (StreamReader r = new StreamReader(cs, Encoding.UTF8, false, 1 << 16)) {
            using (FileStream f = new FileStream(cuerpo, FileMode.Create)) using (w = new BinaryWriter(new BufferedStream(f, 1 << 16))) {
                string l;
                while ((l = r.ReadLine()) != null) {
                    if (l.Length < 2) continue;
                    if (l[0] == ';') {
                        if (l.StartsWith("; HEADER_BLOCK_START")) zona = 'c';
                        else if (l.StartsWith("; CONFIG_BLOCK_START")) zona = 'a';
                        else if (l.EndsWith("_BLOCK_END")) zona = ' ';
                        else if (zona == 'c') Cabecera.Add(l.Substring(1).Trim());
                        else if (zona == 'a') { int k = l.IndexOf(" = "); if (k > 2) Ajustes[l.Substring(2, k - 2)] = l.Substring(k + 3); }
                        else if (l.StartsWith("; CHANGE_LAYER")) { Capas++; alturas.Add((float)z); inicios.Add(Tramos); }
                        else if (l.StartsWith("; Z_HEIGHT:")) { int i = 11; while (i < l.Length && l[i] == ' ') i++; if (Capas > 0) alturas[Capas - 1] = (float)Num(l, ref i); }
                        else if (l.StartsWith("; LINE_WIDTH:")) { int i = 13; while (i < l.Length && l[i] == ' ') i++; ancho = Math.Max(5, Math.Min(255, (int)Math.Round(Num(l, ref i) * 100))); }
                        else if (l.StartsWith("; FEATURE:")) { tipo = Math.Max(0, Array.IndexOf(Tipos, l.Substring(10).Trim())); }
                        continue;
                    }
                    if (l[0] == 'M') { if (l.StartsWith("M82") && (l.Length == 3 || l[3] == ' ')) relE = false; else if (l.StartsWith("M83") && (l.Length == 3 || l[3] == ' ')) relE = true; continue; }
                    if (l[0] != 'G') continue;
                    int p = 1; int g = (int)Num(l, ref p);
                    if (g == 90) { relXYZ = false; continue; } if (g == 91) { relXYZ = true; continue; }
                    if (g > 3 && g != 92) continue;
                    double nx = x, ny = y, nz = z, ne = relE && g != 92 ? 0 : e, ci = 0, cj = 0; bool hayE = false;
                    while (p < l.Length && l[p] != ';') {
                        char c = l[p++];
                        if (c == ' ' || c == '\t') continue;
                        double v = Num(l, ref p);
                        if (c == 'X') nx = relXYZ && g != 92 ? x + v : v; else if (c == 'Y') ny = relXYZ && g != 92 ? y + v : v;
                        else if (c == 'Z') nz = relXYZ && g != 92 ? z + v : v; else if (c == 'E') { ne = v; hayE = true; } else if (c == 'I') ci = v; else if (c == 'J') cj = v;
                    }
                    if (g != 92) {
                        double de = hayE ? (relE ? ne : ne - e) : 0;
                        if (de > 0 && (nx != x || ny != y || g >= 2)) {
                            if (g < 2) Tramo(x, y, nx, ny);
                            else {
                                double cx = x + ci, cy = y + cj, rad = Math.Sqrt(ci * ci + cj * cj), a0 = Math.Atan2(y - cy, x - cx), a1 = Math.Atan2(ny - cy, nx - cx), giro = a1 - a0;
                                if (g == 2) { while (giro >= -1e-9) giro -= 2 * Math.PI; } else { while (giro <= 1e-9) giro += 2 * Math.PI; }
                                int n = Math.Max(1, Math.Min(200, (int)Math.Ceiling(Math.Max(Math.Abs(giro) * rad / 0.8, Math.Abs(giro) / 0.4)))); double ax = x, ay = y;
                                for (int k = 1; k <= n; k++) {
                                    double bx = k == n ? nx : cx + rad * Math.Cos(a0 + giro * k / n), by = k == n ? ny : cy + rad * Math.Sin(a0 + giro * k / n);
                                    Tramo(ax, ay, bx, by); ax = bx; ay = by;
                                }
                            }
                        }
                    }
                    x = nx; y = ny; z = nz; if (hayE && !relE || g == 92) e = ne;
                }
            }
            Sha256 = BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();
        }
        if (Demasiados || Tramos == 0) { File.Delete(cuerpo); return; }
        using (FileStream f = new FileStream(salida, FileMode.Create)) using (BinaryWriter s = new BinaryWriter(f)) {
            s.Write(Encoding.ASCII.GetBytes("R3DCAPA1")); s.Write((uint)Capas); s.Write((uint)Tramos);
            for (int i = 0; i < Capas; i++) { s.Write(alturas[i]); s.Write((uint)inicios[i]); }
            s.Flush(); using (FileStream c = File.OpenRead(cuerpo)) c.CopyTo(f);
        }
        File.Delete(cuerpo);
    }
}
'@

$Impresora = 'Bambu Lab P1S'
$Bambu = $null
$Taller = Join-Path $Datos 'laminado'

function Buscar-Bambu {
    if ($env:REVISOR3D_BAMBU) { return @{ Ruta = $env:REVISOR3D_BAMBU; Version = $env:REVISOR3D_BAMBU_VERSION } }
    if (-not $EsWindows) { return $null }
    $rutas = @()
    $claves = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
    foreach ($k in Get-ItemProperty $claves -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*Bambu Studio*' }) {
        if ($k.InstallLocation) { $rutas += Join-Path $k.InstallLocation.Trim('"') 'bambu-studio.exe' }
    }
    foreach ($b in $env:ProgramFiles, "$env:LOCALAPPDATA\Programs") { if ($b) { $rutas += Join-Path $b 'Bambu Studio\bambu-studio.exe' } }
    $ruta = $rutas | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $ruta) { return $null }
    return @{ Ruta = $ruta; Version = (Get-Item -LiteralPath $ruta).VersionInfo.FileVersion }
}

function Pedir-Json([string]$Ruta, $Datos) {
    return Pedir $Ruta ([Text.Encoding]::UTF8.GetBytes(($Datos | ConvertTo-Json -Depth 8 -Compress))) -Json
}

function Leer-Zip($Zip, [string]$Nombre) {
    $e = $Zip.Entries | Where-Object { $_.FullName -eq $Nombre } | Select-Object -First 1
    if (-not $e) { return $null }
    $r = New-Object IO.StreamReader($e.Open(), [Text.Encoding]::UTF8)
    try { return $r.ReadToEnd() } finally { $r.Dispose() }
}

function Numero($Texto) {
    $n = 0.0
    if ([double]::TryParse([string]$Texto, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { return $n }
    return $null
}

function A-Segundos([string]$Texto) {
    $s = 0; foreach ($m in [regex]::Matches($Texto, '(\d+)\s*([dhms])')) { $s += [int]$m.Groups[1].Value * @{ d = 86400; h = 3600; m = 60; s = 1 }[$m.Groups[2].Value] }
    return $s
}

# El 3MF guarda listas y el G-code las une con comas o puntos y comas.
function Igualar($Valor) { return ((@($Valor) -join ',') -replace ';', ',' -replace '["\s]', '') }

function Perfil-Existe([string]$Clase, [string]$Nombre) {
    if (Test-Path -LiteralPath (Join-Path (Split-Path -Parent $script:Bambu.Ruta) "resources\profiles\BBL\$Clase\$Nombre.json")) { return $true }
    if (-not $env:APPDATA) { return $false }
    return [bool](Get-ChildItem -Path (Join-Path $env:APPDATA "BambuStudio\user\*\$Clase") -Filter '*.json' -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -eq $Nombre } | Select-Object -First 1)
}

# Lamina una copia del 3MF aprobado, con los ajustes que lleva dentro. Devuelve el resultado, o $null si
# el Revisor dice que ya no hace falta. Los errores que lanza se enseñan en el iPhone.
function Laminar($Trabajo) {
    if (Test-Path -LiteralPath $Taller) { Remove-Item -LiteralPath $Taller -Recurse -Force }
    $null = [IO.Directory]::CreateDirectory($Taller)
    $placa = [int]$Trabajo.placa
    $datos = Pedir "/archivos/$($Trabajo.pedido)/$($Trabajo.version)" -Bytes
    if ((Huella $datos) -ne $Trabajo.sha256) { throw 'El archivo descargado no es el que aprobaste. No se ha laminado.' }
    $entrada = Join-Path $Taller 'proyecto.3mf'
    [IO.File]::WriteAllBytes($entrada, $datos); $datos = $null

    $zip = [IO.Compression.ZipFile]::OpenRead($entrada)
    try { $texto = Leer-Zip $zip 'Metadata/project_settings.config' } finally { $zip.Dispose() }
    if (-not $texto) { throw 'El 3MF no lleva perfiles de laminado. Guárdalo desde Bambu Studio como proyecto.' }
    $proyecto = $texto | ConvertFrom-Json
    if ($proyecto.printer_model -ne $script:Impresora) { throw "El proyecto está preparado para «$($proyecto.printer_model)», no para «$script:Impresora». Cámbialo en Bambu Studio y sube la revisión: no se cambia solo." }
    $avisos = @()
    foreach ($g in @(@('machine', @($proyecto.printer_settings_id)), @('process', @($proyecto.print_settings_id)), @('filament', @($proyecto.filament_settings_id)))) {
        foreach ($n in $g[1] | Where-Object { $_ } | Select-Object -Unique) {
            if (-not (Perfil-Existe $g[0] $n)) { $avisos += "El perfil «$n» no está en este PC. Se han usado los valores guardados en el proyecto, sin cambiarlos." }
        }
    }

    $i = New-Object Diagnostics.ProcessStartInfo
    $i.FileName = $script:Bambu.Ruta
    $i.Arguments = "--slice $placa --debug 2 --outputdir `"$Taller`" --export-3mf resultado.gcode.3mf `"$entrada`""
    $i.WorkingDirectory = $Taller; $i.UseShellExecute = $false; $i.CreateNoWindow = $true
    $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true
    $reloj = [Diagnostics.Stopwatch]::StartNew(); $latido = 0; $vuelta = 0
    $p = [Diagnostics.Process]::Start($i)
    try {
        try { $p.PriorityClass = 'BelowNormal' } catch { }
        $null = $p.StandardOutput.ReadToEndAsync(); $fallos = $p.StandardError.ReadToEndAsync()
        while (-not $p.WaitForExit(1000)) {
            $s = $reloj.Elapsed.TotalSeconds
            if ($s -gt 7200) { throw 'Bambu Studio lleva más de 2 horas con esta placa. Lo he parado.' }
            if ($s - $latido -ge $script:CadaLatido) {
                $latido = $s
                try { if (-not (Pedir-Json '/api/laminador/latido' @{ trabajo = $Trabajo.id }).seguir) { return $null } } catch { }   # sin conexión: se sigue laminando
            }
            if ($s - $vuelta -ge 20 -and -not $UnaVez) { $vuelta = $s; $null = Dar-Vuelta }
        }
    } finally { if (-not $p.HasExited) { try { $p.Kill(); $null = $p.WaitForExit(5000) } catch { } } }

    $informe = $null
    $ruta = Join-Path $Taller 'result.json'
    if (Test-Path -LiteralPath $ruta) { try { $informe = [IO.File]::ReadAllText($ruta) | ConvertFrom-Json } catch { } }
    if ($p.ExitCode -ne 0 -or ($informe -and $informe.return_code -ne 0)) {
        $motivo = if ($informe -and $informe.error_string) { $informe.error_string } else { try { @($fallos.Result -split "`n" | Where-Object { $_.Trim() })[-1] } catch { '' } }
        throw "Bambu Studio no ha podido laminar (código $($p.ExitCode)). $motivo"
    }
    $salida = Join-Path $Taller 'resultado.gcode.3mf'
    if (-not (Test-Path -LiteralPath $salida)) { throw 'Bambu Studio ha terminado sin generar el laminado.' }

    $vista = Join-Path $Taller 'capas.bin'
    $lector = New-Object LectorGcode
    $zip = [IO.Compression.ZipFile]::OpenRead($salida)
    try {
        $conGcode = @($zip.Entries | Where-Object { $_.FullName -match '^Metadata/plate_\d+\.gcode$' })
        # Sin G-code recién hecho, los tiempos y gramos del archivo serían de un laminado antiguo.
        if ($conGcode.Count -ne 1 -or $conGcode[0].FullName -ne "Metadata/plate_$placa.gcode" -or -not $conGcode[0].Length) { throw "El resultado no contiene solo la placa $placa. No lo doy por bueno." }
        $lector.Leer($conGcode[0].Open(), $vista, 6000000)
        $resumen = ([xml](Leer-Zip $zip 'Metadata/slice_info.config')).config.plate
    } finally { $zip.Dispose() }
    $resumen = @($resumen | Where-Object { @($_.metadata | Where-Object { $_.key -eq 'index' -and $_.value -eq "$placa" }).Count })[0]
    if (-not $resumen) { throw 'El resultado no trae los datos de la placa.' }
    $meta = @{}; foreach ($m in $resumen.metadata) { $meta[$m.key] = $m.value }
    $detalle = if ($informe) { @($informe.sliced_plates | Where-Object { $_.id -eq $placa })[0] } else { $null }

    # ¿Ha respetado los ajustes del proyecto? La torre de purga la decide según los colores que use la placa.
    $a = $lector.Ajustes; $mirados = 0
    foreach ($k in 'printer_model', 'printer_settings_id', 'print_settings_id', 'filament_settings_id', 'filament_type', 'filament_colour', 'nozzle_diameter', 'layer_height', 'initial_layer_print_height', 'line_width', 'wall_loops', 'top_shell_layers', 'bottom_shell_layers', 'sparse_infill_density', 'sparse_infill_pattern', 'enable_support', 'support_type', 'support_style', 'support_threshold_angle', 'support_on_build_plate_only', 'support_filament', 'support_interface_filament', 'brim_type', 'brim_width', 'raft_layers', 'seam_position', 'ironing_type', 'fuzzy_skin', 'spiral_mode', 'xy_hole_compensation', 'xy_contour_compensation', 'nozzle_temperature', 'nozzle_temperature_initial_layer', 'outer_wall_speed', 'inner_wall_speed', 'sparse_infill_speed', 'wall_generator') {
        if (-not $a.ContainsKey($k) -or $null -eq $proyecto.$k) { continue }
        $mirados++
        if ((Igualar $a[$k]) -cne (Igualar $proyecto.$k)) { $avisos += "Bambu Studio ha usado $k = $($a[$k]), y el proyecto pedía $(@($proyecto.$k) -join ', ')." }
    }
    foreach ($w in @($resumen.warning | Where-Object { $_ })) { $avisos += "Bambu Studio: $($w.msg)$(if ($w.error_code) { " ($($w.error_code))" })" }
    if ($detalle -and $detalle.warning_message) { $avisos += "Bambu Studio: $($detalle.warning_message)" }
    if ($lector.Demasiados) { $avisos += 'La placa tiene demasiadas trayectorias para enseñar las capas. Los datos sí son completos.' }

    $filamentos = @(foreach ($f in @($resumen.filament | Where-Object { $_ })) {
        $n = [int]$f.id - 1
        $uso = if ($detalle) { @($detalle.filaments | Where-Object { $_.id -eq [int]$f.id })[0] } else { $null }
        @{ id = "$($f.id)"; nombre = @($proyecto.filament_settings_id)[$n]; tipo = $f.type; color = $(if ($f.color) { $f.color.Substring(0, [Math]::Min(7, $f.color.Length)) } else { '' })
           gramos = (Numero $f.used_g); metros = (Numero $f.used_m); gramos_modelo = $(if ($uso) { [Math]::Round([double]$uso.main_used_g, 2) } else { $null }); precio_perfil = (Numero @($proyecto.filament_cost)[$n]) }
    })
    $modelo = @($lector.Cabecera | ForEach-Object { [regex]::Match($_, 'model printing time:\s*([^;]+)') } | Where-Object { $_.Success })[0]
    $orden = [string[]]@($a.Keys); [Array]::Sort($orden, [StringComparer]::Ordinal)
    $resultado = @{
        programa = $script:Bambu.Version; tiempo_s = (Numero $meta['prediction']); gramos = (Numero $meta['weight']); capas = $lector.Capas
        tiempo_modelo_s = $(if ($modelo) { A-Segundos $modelo.Groups[1].Value } else { $null })
        cambios_filamento = $(if ($detalle) { $detalle.filament_change_times } else { $null }); ajustes_comprobados = $mirados
        ajustes_sha256 = (Huella ([Text.Encoding]::UTF8.GetBytes((@($orden | ForEach-Object { "$_=$($a[$_])" }) -join "`n")))); gcode_sha256 = $lector.Sha256
        filamentos = $filamentos; avisos = @($avisos)
        tipos = @(if ($detalle -and $detalle.feature_type_times) { foreach ($t in $detalle.feature_type_times.PSObject.Properties) { @{ nombre = $t.Name; segundos = [Math]::Round([double]$t.Value, 1) } } })
        perfiles = @(foreach ($k in @(@('Impresora', 'printer_settings_id'), @('Proceso', 'print_settings_id'), @('Altura de capa', 'layer_height'), @('Paredes', 'wall_loops'), @('Relleno', 'sparse_infill_density'), @('Patrón de relleno', 'sparse_infill_pattern'), @('Soportes', 'enable_support'), @('Tipo de soporte', 'support_type'), @('Cama', 'curr_bed_type'))) {
            if ($a.ContainsKey($k[1])) { @{ nombre = $k[0]; valor = $(if ($k[1] -eq 'enable_support') { if ($a[$k[1]] -eq '1') { 'Sí' } else { 'No' } } else { $a[$k[1]].Trim('"') }) } } })
    }
    return @{ Datos = $resultado; Vista = $(if (Test-Path -LiteralPath $vista) { $vista } else { $null }) }
}

$CadaLatido = 10
$AvisoBambu = $false
function Atender-Laminados {
    if (-not $script:Bambu) { $script:Bambu = Buscar-Bambu }
    if (-not $script:Bambu) { if (-not $script:AvisoBambu) { Write-Host 'No encuentro Bambu Studio en este PC: no se puede laminar.'; $script:AvisoBambu = $true }; return }
    if ($EsWindows -and (Test-Path -LiteralPath $script:Bambu.Ruta)) { $script:Bambu.Version = (Get-Item -LiteralPath $script:Bambu.Ruta).VersionInfo.FileVersion }   # por si se actualiza
    $t = (Pedir-Json '/api/laminador/siguiente' @{ equipo = [Environment]::MachineName; programa = $script:Bambu.Version }).trabajo
    if (-not $t) { return }
    Avisar "Laminando $(Clave-Visible $t.referencia) · $($t.version) · placa $($t.placa)..."
    try {
        try {
            $r = Laminar $t
            if (-not $r) { Write-Host 'Laminado cancelado.'; return }
        } catch {
            $motivo = $_.Exception.Message
            if ($motivo -eq $SinConexion) { throw }           # se volverá a pedir cuando haya conexión
            Avisar "No se ha podido laminar $(Clave-Visible $t.referencia): $motivo"
            $null = Insistir { Pedir-Json '/api/laminador/error' @{ trabajo = $t.id; error = $motivo } }
            return
        }
        try { if ($r.Vista) { $null = Insistir { Pedir "/api/laminador/capas?trabajo=$($t.id)" ([IO.File]::ReadAllBytes($r.Vista)) } } }
        catch { if ($_.Exception.Message -eq $SinConexion) { throw }; $r.Datos.avisos += 'No se ha podido enviar la vista de las capas.' }
        $null = Insistir { Pedir-Json '/api/laminador/resultado' @{ trabajo = $t.id; resultado = $r.Datos } }
        Avisar "Laminado listo: $(Clave-Visible $t.referencia) · placa $($t.placa). Míralo en el iPhone."
    } finally { if (Test-Path -LiteralPath $Taller) { Remove-Item -LiteralPath $Taller -Recurse -Force -ErrorAction SilentlyContinue } }   # el G-code no se conserva
}

function Insistir([scriptblock]$Que) {
    for ($n = 1; ; $n++) { try { return & $Que } catch { if ($n -ge 20 -or $_.Exception.Message -ne $SinConexion) { throw }; Start-Sleep -Seconds $(if ($UnaVez) { 1 } else { 15 }) } }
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
        if ($v.laminados) {
            foreach ($x in $v.laminados.PSObject.Properties) {
                $j = $x.Value
                $como = switch ($j.estado) {
                    'pendiente' { 'en cola' } 'en_curso' { 'laminando' } 'error' { "no se ha podido: $($j.error)" } 'cancelado' { "cancelado. $($j.motivo)" }
                    'hecho' { if ($j.invalidado) { "ya no vale. $($j.invalidado.motivo)" } else { "$([TimeSpan]::FromSeconds($j.resultado.tiempo_s).ToString()) y $($j.resultado.gramos) g, según Bambu Studio" } }
                }
                $l.Add("  Laminado de la placa $($x.Name): $como")
            }
        }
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
        $Bambu = Buscar-Bambu
        Write-Host "  $(if ($Bambu) { "OK  Bambu Studio $($Bambu.Version), para laminar" } else { 'MAL No encuentro Bambu Studio: todo funciona menos laminar' })"
        if ($EsWindows) { Write-Host '  OK  En marcha, y arrancará solo con Windows' }
        exit $(if ($bien) { 0 } else { 1 })
    }

    if (-not (Test-Path -LiteralPath $Config)) { throw 'El puente no está instalado en este PC. Ejecútalo con -Instalar.' }
    $guardado = [IO.File]::ReadAllText($Config) | ConvertFrom-Json
    $Url = $guardado.url
    Preparar-Rutas $guardado.carpeta
    Add-Type -TypeDefinition $LectorGcode
    if ($UnaVez) { if (Dar-Vuelta) { Atender-Laminados; exit 0 } else { exit 1 } }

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
    while ($true) {
        if (Dar-Vuelta) { try { Atender-Laminados } catch { Write-Host $_.Exception.Message } }
        [GC]::Collect(); Start-Sleep -Seconds 10
    }
} catch {
    Write-Host ''
    Write-Host "NO SE HA COMPLETADO: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
