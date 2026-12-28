#!/usr/bin/env python3
"""Deja el Revisor 3D arrancado siempre y accesible en privado por Tailscale.

    python3 instalar.py            # instala o actualiza
    python3 instalar.py --estado   # muestra cómo está
    python3 instalar.py --quitar   # lo deshace (los pedidos no se tocan)

Qué hace:
  1. Crea un servicio de systemd de TU usuario (~/.config/systemd/user/revisor3d.service). El Revisor
     sigue escuchando solo en 127.0.0.1.
  2. Pide que los servicios de tu usuario arranquen con la máquina (loginctl enable-linger).
  3. Añade a Tailscale UN puerto propio (tailscale serve) que lleva al Revisor. Solo entra la cuenta
     dueña de este equipo en Tailscale. No usa Funnel: no se publica en Internet.

No toca Apache, Nginx, Docker, el cortafuegos ni los demás puertos de Tailscale. Si el puerto ya lo
usa otra cosa, se detiene antes de cambiar nada.
"""
import argparse
import getpass
import ipaddress
import json
import os
import shlex
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = Path(__file__).resolve().parent
UNIT = "revisor3d.service"
TAILSCALE_NETS = [ipaddress.ip_network(n) for n in ("100.64.0.0/10", "fd7a:115c:a1e0::/48")]
UNIT_PATH = Path.home() / ".config" / "systemd" / "user" / UNIT


class Fallo(Exception):
    """Algo impide seguir (mensaje para mostrar)."""


def run(*cmd, check=True, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if check and r.returncode:
        raise Fallo(f"Ha fallado «{' '.join(cmd)}»:\n{(r.stderr or r.stdout).strip()}")
    return r


def as_root(*cmd):
    """Ejecuta un comando como administrador, dejando que pida la contraseña en pantalla."""
    print(f"  (administrador) {' '.join(cmd)}", flush=True)
    if shutil.which("sudo") and subprocess.run(["sudo", "-v"]).returncode == 0:
        r = subprocess.run(["sudo", *cmd])
    else:
        print("  Este usuario no puede usar sudo: escribe la contraseña de root.", flush=True)
        r = subprocess.run(["su", "-c", shlex.join(cmd), "root"])
    if r.returncode:
        raise Fallo(f"No se pudo ejecutar como administrador: {' '.join(cmd)}")


# ------------------------------------------------------------ Tailscale

def tailscale_json(*args):
    r = run("tailscale", *args, "--json", check=False)
    if r.returncode:
        raise Fallo(f"Tailscale no responde: {(r.stderr or r.stdout).strip()}")
    return json.loads(r.stdout or "{}") or {}


def identity(status):
    """(nombre completo del equipo, cuenta dueña) a partir de `tailscale status --json`."""
    if status.get("BackendState") != "Running":
        raise Fallo("Tailscale está instalado pero no conectado. Ejecuta «sudo tailscale up» y repite.")
    me = status.get("Self") or {}
    name = (me.get("DNSName") or "").rstrip(".")
    user = ((status.get("User") or {}).get(str(me.get("UserID"))) or {}).get("LoginName", "")
    if not name:
        raise Fallo("Este equipo no tiene nombre en Tailscale. Activa MagicDNS en "
                    "https://login.tailscale.com/admin/dns y repite.")
    if me.get("Tags") or "@" not in user:
        user = ""                          # equipo etiquetado: no tiene una persona como dueña
    return name, user


def split_serve(config, port):
    """Separa la configuración de `tailscale serve` en (nuestro puerto, todo lo demás)."""
    mine, others = {}, {}
    for section, content in (config or {}).items():
        if section in ("TCP", "Web", "AllowFunnel") and isinstance(content, dict):
            for key, value in content.items():
                dest = mine if str(key).rsplit(":", 1)[-1] == str(port) else others
                dest.setdefault(section, {})[key] = value
        elif content and section != "ETag":
            others[section] = content
    return mine, others


def check_mine(mine, port):
    """¿Está ya puesto nuestro puerto? Lanza Fallo si lo usa otra cosa o está publicado."""
    if any((mine.get("AllowFunnel") or {}).values()):
        raise Fallo(f"El puerto {port} de Tailscale está publicado en Internet (Funnel). No sigo.")
    if not mine:
        return False
    target = f"http://127.0.0.1:{port}"
    webs = list((mine.get("Web") or {}).values())
    ours = (mine.get("TCP") == {str(port): {"HTTP": True}} and len(webs) == 1
            and webs[0].get("Handlers") == {"/": {"Proxy": target}})
    if not ours:
        raise Fallo(f"Tailscale ya usa el puerto {port} para otra cosa. Repite con otro: --port 8094")
    return True


# ------------------------------------------------------------ servicio

def unit_text(port, users):
    quote = lambda x: '"' + str(x).replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%") + '"'
    cmd = [shutil.which("python3") or sys.executable, BASE / "server.py", "--host", "127.0.0.1", "--port", port]
    for u in users:
        cmd += ["--usuario-tailscale", u]
    return f"""# Creado por {BASE.name}/instalar.py. Para quitarlo: python3 instalar.py --quitar
[Unit]
Description=Revisor 3D

[Service]
WorkingDirectory={str(BASE).replace('%', '%%')}
ExecStart={' '.join(quote(c) for c in cmd)}
Environment=PYTHONUNBUFFERED=1
KillSignal=SIGINT
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes

[Install]
WantedBy=default.target
"""


def listeners(port):
    """Direcciones de esta máquina en las que algún programa escucha en el puerto."""
    found = set()
    for path, family in (("/proc/net/tcp", socket.AF_INET), ("/proc/net/tcp6", socket.AF_INET6)):
        try:
            rows = Path(path).read_text().splitlines()[1:]
        except OSError:
            continue
        for row in rows:
            address, state = row.split()[1], row.split()[3]
            host, _, hex_port = address.partition(":")
            if state == "0A" and int(hex_port, 16) == port:
                # El núcleo escribe la dirección en grupos de 4 bytes, en el orden de la máquina.
                raw = b"".join(int(host[i:i + 8], 16).to_bytes(4, sys.byteorder) for i in range(0, len(host), 8))
                found.add(ipaddress.ip_address(socket.inet_ntop(family, raw)))
    return sorted(found, key=str)


def is_private(ip):
    """Solo esta máquina o la red de Tailscale."""
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return ip.is_loopback or any(ip.version == n.version and ip in n for n in TAILSCALE_NETS)


def fetch(url, timeout=5):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(url, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except OSError as e:
        return None, str(e).encode()


def wait_for(url, seconds=20):
    end = time.time() + seconds
    while True:
        code, body = fetch(url)
        if code == 200 or time.time() > end:
            return code, body
        time.sleep(0.5)


# ------------------------------------------------------------ acciones

def install(port, users):
    if os.geteuid() == 0:
        raise Fallo("Ejecútalo con tu usuario normal, sin sudo.")
    if not shutil.which("tailscale"):
        raise Fallo("Tailscale no está instalado en este servidor: https://tailscale.com/download/linux")
    os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")

    print("1/4 Comprobando, sin cambiar nada…", flush=True)
    name, owner = identity(tailscale_json("status"))
    users = users or ([owner] if owner else [])
    if not users:
        raise Fallo("Este equipo no tiene una cuenta de Tailscale como dueña. Indica quién puede entrar:\n"
                    "  python3 instalar.py --usuario tu-correo@ejemplo.com")
    before = tailscale_json("serve", "status")
    mine, others = split_serve(before, port)
    already = check_mine(mine, port)
    busy = [str(ip) for ip in listeners(port) if not is_private(ip)]
    if busy:
        raise Fallo(f"Otro programa ya escucha en el puerto {port} ({', '.join(busy)}). Repite con otro puerto: --port 8094")
    if run("systemctl", "is-enabled", UNIT, check=False).stdout.strip() == "enabled":
        raise Fallo("Ya existe un servicio revisor3d del sistema. Desactívalo y repite:\n"
                    "  sudo systemctl disable --now revisor3d")
    print(f"    Equipo: {name}\n    Podrá entrar: {', '.join(users)}")
    ports = sorted({str(k).rsplit(':', 1)[-1] for s in others.values() if isinstance(s, dict) for k in s})
    print(f"    Otros puertos en Tailscale (no se tocan): {', '.join(ports) or 'ninguno'}", flush=True)

    print("2/4 Arranque automático…", flush=True)
    me = getpass.getuser()
    linger = lambda: run("loginctl", "show-user", me, "--property=Linger", check=False).stdout.strip() == "Linger=yes"
    if not linger():
        as_root("loginctl", "enable-linger", me)
    for _ in range(20):                    # el gestor de servicios del usuario tarda un momento
        if run("systemctl", "--user", "show-environment", check=False).returncode == 0:
            break
        time.sleep(0.5)
    UNIT_PATH.parent.mkdir(parents=True, exist_ok=True)
    UNIT_PATH.write_text(unit_text(port, users), encoding="utf-8")
    run("systemctl", "--user", "daemon-reload")
    run("systemctl", "--user", "enable", UNIT)

    print("3/4 Copia de seguridad, pruebas y arranque…", flush=True)
    if subprocess.run(["sh", str(BASE / "arrancar.sh"), "--port", str(port)]).returncode:
        raise Fallo("El Revisor no ha arrancado. Detalles: journalctl --user -u revisor3d -n 30")

    print("4/4 Acceso privado por Tailscale…", flush=True)
    if not already:
        as_root("tailscale", "serve", "--bg", f"--http={port}", f"http://127.0.0.1:{port}")
    after_mine, after_others = split_serve(tailscale_json("serve", "status"), port)
    if after_others != others:
        raise Fallo("La configuración de los demás puertos de Tailscale ha cambiado durante la instalación. "
                    "Revísala con «tailscale serve status».")
    if not check_mine(after_mine, port):
        raise Fallo("Tailscale no ha guardado el acceso al Revisor.")
    return report(port, name)


def report(port, name):
    url = f"http://{name}:{port}"
    ok = True

    def line(good, text):
        nonlocal ok
        ok = ok and good
        print(f"  {'OK ' if good else 'MAL'} {text}")

    print("\nComprobaciones:")
    unit = lambda verb: run("systemctl", "--user", verb, UNIT, check=False).stdout.strip()
    line(unit("is-active") == "active" and unit("is-enabled") == "enabled", "El servicio está en marcha y arranca solo")
    line(run("loginctl", "show-user", getpass.getuser(), "--property=Linger", check=False).stdout.strip()
         == "Linger=yes", "Arrancará al encender la máquina, sin iniciar sesión")
    listen = listeners(port)
    line(ipaddress.ip_address("127.0.0.1") in listen and all(map(is_private, listen)),
         f"Solo escucha en direcciones privadas: {', '.join(map(str, listen)) or 'ninguna'}")
    mine, _ = split_serve(tailscale_json("serve", "status"), port)
    line(check_mine(mine, port), "Tailscale lo ofrece solo a tu red privada, sin Funnel (no está en Internet)")
    code, body = fetch(f"http://127.0.0.1:{port}/api/pedidos")
    count = len(json.loads(body)["pedidos"]) if code == 200 else 0
    line(code == 200, f"El Revisor responde y ve {count} pedidos (contando la demo)")
    code, _ = fetch(url + "/api/pedidos", 10)
    if code == 200:
        line(True, "La dirección privada responde a través de Tailscale")
    else:
        print("  ?   No se ha podido abrir la dirección privada desde este mismo equipo; pruébala en el iPhone")
    print(f"\nDirección para el iPhone y el PC (con Tailscale activado):\n\n  {url}\n")
    return 0 if ok else 1


def remove(port):
    os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")
    mine, _ = split_serve(tailscale_json("serve", "status"), port)
    if mine and check_mine(mine, port):
        as_root("tailscale", "serve", f"--http={port}", "off")
    for unit, script in (("revisor3d-telegram.service", "telegram_bot.py"), ("revisor3d-avisos.service", "avisos.py")):
        if (UNIT_PATH.parent / unit).exists():
            run(sys.executable, str(BASE / script), "--quitar")
    run("systemctl", "--user", "disable", "--now", UNIT, check=False)
    UNIT_PATH.unlink(missing_ok=True)
    run("systemctl", "--user", "daemon-reload", check=False)
    print("Quitados el arranque automático y el acceso por Tailscale. Los pedidos siguen en data/.")
    return 0


def main():
    ap = argparse.ArgumentParser(description="Arranque automático y acceso privado del Revisor 3D")
    ap.add_argument("--port", type=int, default=8093)
    ap.add_argument("--usuario", action="append", default=[],
                    help="Cuenta de Tailscale que puede entrar (por defecto, la dueña de este equipo)")
    group = ap.add_mutually_exclusive_group()
    group.add_argument("--estado", action="store_true")
    group.add_argument("--quitar", action="store_true")
    args = ap.parse_args()
    try:
        if args.estado:
            return report(args.port, identity(tailscale_json("status"))[0])
        if args.quitar:
            return remove(args.port)
        return install(args.port, args.usuario)
    except Fallo as e:
        print(f"\nNO SE HA COMPLETADO: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
