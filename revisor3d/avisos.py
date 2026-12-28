#!/usr/bin/env python3
"""Avisos en el iPhone, con la app ntfy, cuando hay una versión nueva por revisar o termina un laminado.

    python3 avisos.py --configurar   # muestra a qué canal suscribirse, prueba y lo deja en marcha
    python3 avisos.py --probar       # manda un aviso de prueba
    python3 avisos.py --estado
    python3 avisos.py --quitar

El aviso lleva solo el número de pedido, la versión y la dirección privada del Revisor, que no se abre
sin tu Tailscale. Nunca nombres, referencias, notas, imágenes ni archivos. Pasa por ntfy.sh y Apple.
El nombre del canal es aleatorio y hace de contraseña: quien lo sepa puede leer los avisos.
"""
import argparse
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request

import instalar
import telegram_bot as comun
from instalar import Fallo, run

SERVER = os.environ.get("REVISOR3D_NTFY", "https://ntfy.sh")
CONFIG = comun.CONFIG.with_name("avisos.json")
STATE = comun.CONFIG.with_name("avisos-estado.json")
UNIT = "revisor3d-avisos.service"
UNIT_PATH = instalar.UNIT_PATH.with_name(UNIT)
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"      # sin las que se confunden al copiarlas a mano
NEW_VERSION = {"pedido_creado", "nueva_version"}
SLICED = {"laminado_hecho": "Laminado listo", "laminado_error": "No se ha podido laminar"}


class ErrorAviso(Exception):
    def __init__(self, text, final=False):
        super().__init__(text)
        self.final = final                       # no sirve de nada reintentar


def new_topic():
    return "r3d-" + "-".join("".join(secrets.choice(LETTERS) for _ in range(4)) for _ in range(4))


def send(cfg, title, message, oid=None):
    body = {"topic": cfg["canal"], "title": title, "message": message}
    if cfg.get("url"):
        body["click"] = cfg["url"] + (f"/#{oid}" if oid else "/")
    req = urllib.request.Request(SERVER, json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            r.read()
    except urllib.error.HTTPError as e:
        raise ErrorAviso(f"ntfy ha respondido con un error {e.code}",
                         final=400 <= e.code < 500 and e.code != 429) from None
    except OSError as e:
        raise ErrorAviso(f"sin conexión con ntfy ({type(e).__name__})") from None


class Avisador:
    def __init__(self, cfg, revisor=None):
        self.cfg, self.rv = cfg, revisor or comun.Revisor(cfg["port"])
        try:
            self.seen = json.loads(STATE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.seen = None                     # primera vez: lo que ya hay no se avisa

    def step(self):
        orders = self.rv.orders()
        first, seen = self.seen is None, dict(self.seen or {})
        for o in orders:
            state = self.rv.get(f"/api/pedidos/{o['id']}")
            events = state["eventos"]
            old = seen.get(o["id"], len(events) if first else 0)
            kinds = [e["tipo"] for e in events[old:]]
            texts = ["Hay una versión nueva por revisar"] if NEW_VERSION & set(kinds) else []
            texts += list(dict.fromkeys(SLICED[k] for k in kinds if k in SLICED))
            if texts:
                try:
                    send(self.cfg, "Revisor 3D", f"{'. '.join(texts)}: {o['id']} · "
                                                 f"{state['resumen']['version_vigente']}", o["id"])
                except ErrorAviso as e:
                    if not e.final:
                        raise                    # sin conexión: se avisará más tarde
                    print(f"Aviso no enviado: {e}", flush=True)
            if seen.get(o["id"]) != len(events):
                seen[o["id"]] = len(events)
                self.seen = seen
                comun.write_private(STATE, seen)
        if first:
            self.seen = seen
            comun.write_private(STATE, seen)

    def run(self):
        print("Avisos en marcha.", flush=True)
        pause = 15
        while True:
            try:
                self.step()
                pause = 15
            except comun.ErrorRevisor:
                pause = 15                       # reiniciándose
            except ErrorAviso as e:
                pause = min(pause * 2, 300)
                print(f"{e}. Reintento en {pause} s.", flush=True)
            time.sleep(pause)


def load_config():
    try:
        return json.loads(CONFIG.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise Fallo("Los avisos no están configurados. Ejecuta: python3 avisos.py --configurar")


def test(cfg):
    try:
        send(cfg, "Revisor 3D", "Prueba: los avisos funcionan. Tócame para abrir el Revisor.")
    except ErrorAviso as e:
        raise Fallo(f"No se ha podido enviar el aviso: {e}")


def configure(port):
    if os.geteuid() == 0:
        raise Fallo("Ejecútalo con tu usuario normal, sin sudo.")
    try:
        comun.Revisor(port).orders()
    except comun.ErrorRevisor:
        raise Fallo(f"El Revisor no responde en el puerto {port}. Instálalo antes: python3 instalar.py")
    url = f"http://{instalar.identity(instalar.tailscale_json('status'))[0]}:{port}"
    try:
        topic = load_config()["canal"]           # al repetirlo, no hay que volver a suscribirse
    except (Fallo, KeyError):
        topic = new_topic()
    cfg = {"canal": topic, "port": port, "url": url}
    comun.write_private(CONFIG, cfg)
    print("\nEn el iPhone:\n  1. Instala «ntfy» desde la App Store y permite las notificaciones.\n"
          "  2. Pulsa + y escribe este canal, tal cual:\n\n"
          f"       {topic}\n\n  3. Suscríbete sin cambiar nada más.\n\n"
          "No enseñes el nombre del canal: quien lo sepa puede leer los avisos.\n", flush=True)
    input("Cuando estés suscrito, pulsa Intro y te mando una prueba… ")
    test(cfg)
    UNIT_PATH.parent.mkdir(parents=True, exist_ok=True)
    UNIT_PATH.write_text(comun.unit_text("avisos.py", "Avisos del Revisor 3D"), encoding="utf-8")
    run("systemctl", "--user", "daemon-reload")
    run("systemctl", "--user", "enable", UNIT)
    run("systemctl", "--user", "restart", UNIT)
    print("Prueba enviada. Si no llega en un minuto, revisa el nombre del canal y repite con --probar.\n")
    time.sleep(2)
    return status()


def status():
    cfg = load_config()
    state = lambda verb: run("systemctl", "--user", verb, UNIT, check=False).stdout.strip()
    checks = [(state("is-active") == "active" and state("is-enabled") == "enabled",
               "Los avisos están en marcha y arrancan solos"),
              (CONFIG.stat().st_mode & 0o077 == 0, "El canal solo lo puede leer tu usuario")]
    try:
        checks.append((True, f"El Revisor responde: {len(comun.Revisor(cfg['port']).orders())} pedidos"))
    except comun.ErrorRevisor as e:
        checks.append((False, str(e)))
    for ok, text in checks:
        print(f"  {'OK ' if ok else 'MAL'} {text}")
    return 0 if all(ok for ok, _ in checks) else 1


def remove():
    run("systemctl", "--user", "disable", "--now", UNIT, check=False)
    for path in (UNIT_PATH, CONFIG, STATE):
        path.unlink(missing_ok=True)
    run("systemctl", "--user", "daemon-reload", check=False)
    print("Avisos quitados. En la app ntfy, borra también la suscripción.")
    return 0


def main():
    ap = argparse.ArgumentParser(description="Avisos del Revisor 3D en el iPhone (ntfy)")
    ap.add_argument("--port", type=int, default=8093, help="Puerto local del Revisor")
    group = ap.add_mutually_exclusive_group()
    for name in ("--configurar", "--probar", "--estado", "--quitar"):
        group.add_argument(name, action="store_true")
    args = ap.parse_args()
    os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")
    try:
        if args.configurar:
            return configure(args.port)
        if args.probar:
            test(load_config())
            print("Aviso de prueba enviado.")
            return 0
        if args.estado:
            return status()
        if args.quitar:
            return remove()
        return Avisador(load_config()).run()
    except Fallo as e:
        print(f"\nNO SE HA COMPLETADO: {e}", file=sys.stderr)
        return 1
    except (KeyboardInterrupt, EOFError):
        print("\nInterrumpido. Repite el comando cuando quieras; el canal es el mismo.")
        return 0


if __name__ == "__main__":
    sys.exit(main())
