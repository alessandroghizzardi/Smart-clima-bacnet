"""Lettura della centrale Bentel Absoluta (ITv2), SOLO LETTURA.

Una sessione breve: collega, legge settori, zone e problemi, scollega. Nessun comando alla centrale
(niente inserimento, disinserimento, esclusioni o uscite): di questa libreria si usano solo connect,
le proprietà di stato e disconnect.

Ingresso (stdin, JSON): {"host": "...", "porta": 3064, "pin": "....", "nomi": true|false}
Uscita (stdout, JSON):  {"ok": true, ...} oppure {"ok": false, "errore": "pin"|"occupata"|"rete"|"altro", ...}
Il PIN arriva solo da stdin: non compare tra gli argomenti del processo né nell'uscita.

Libreria ITv2: itv2/ (MIT, vedi itv2/LICENSE).
"""
import asyncio
import json
import logging
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from itv2.client import AbsolutaClient, AuthenticationFailed, HandshakeFailed, TcpConnectFailed  # noqa: E402
from itv2.troubles import describe_trouble  # noqa: E402

logging.disable(logging.CRITICAL)   # la libreria non deve scrivere su stdout/stderr (e mai il PIN)

SETTORE = ("armed", "stay", "away", "night", "exit_delay", "entry_delay", "ready", "alarm", "alarm_in_memory", "troubles", "bypassed_zones", "fire_alarm")
ZONA = ("open", "tamper", "fault", "low_battery", "alarm", "alarm_in_memory", "bypassed")


def problemi(attivi):
    """{(dispositivo, guasto, numero): "trouble"|"memory"} -> testi in italiano, es. «Comunicatore IP: Guasto comunicazioni»."""
    return sorted({describe_trouble(d, t, n, True) + (" (in memoria)" if v == "memory" else "") for (d, t, n), v in attivi.items()})


def flags(s, nomi):
    return {n: bool(getattr(s, n, False)) for n in nomi}


async def leggi(r):
    c = AbsolutaClient(r["host"], str(r["pin"]), int(r.get("porta") or 3064), load_labels=bool(r.get("nomi")))
    t0 = time.monotonic()
    try:
        await c.connect(discover=True)
        out = {
            "ok": True,
            "modello": c.info.model, "firmware": c.info.firmware,
            "settori": {str(p): flags(s, SETTORE) for p, s in c.partitions.items()},
            "zone": {str(z): flags(s, ZONA) for z, s in c.zones.items() if z not in c.invalid_zones},
            "settori_zone": {str(p): sorted(z) for p, z in c.partition_zones.items()},
            "problemi": problemi(c.active_troubles),
        }
        if r.get("nomi"):
            out["nomi"] = {"zone": {str(k): v for k, v in c.zone_labels.items() if v},
                           "settori": {str(k): v for k, v in c.partition_labels.items() if v}}
    except AuthenticationFailed:
        out = {"ok": False, "errore": "pin"}
    except TcpConnectFailed:
        out = {"ok": False, "errore": "rete"}
    except HandshakeFailed as e:
        out = {"ok": False, "errore": "occupata" if getattr(e, "busy", False) else "altro", "stadio": e.stage}
    except Exception as e:  # noqa: BLE001
        out = {"ok": False, "errore": "altro", "stadio": c.stage, "messaggio": type(e).__name__}
    finally:
        await c.disconnect()
    out["durata"] = round(time.monotonic() - t0, 1)
    return out


if __name__ == "__main__":
    richiesta = json.loads(sys.stdin.read())
    print(json.dumps(asyncio.run(leggi(richiesta)), ensure_ascii=False))
