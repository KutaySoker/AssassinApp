#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ASP.NET surum ifsasi taramasi.  (Windows uyumlu, ek paket gerekmez)

Her hedefe /<>! gonderir, ASP.NET hata sayfasindaki "Version Information"
blogundan .NET Framework / ASP.NET surumunu cikarir.

    python aspnet_version_scan.py domains.txt -o aspnet.csv -t 30

TEK HEDEF TESTI (bulgu var ama script gormuyorsa once bunu calistir):
    python aspnet_version_scan.py --tek obs.mcbu.edu.tr
      -> tum denemeleri adim adim yazar, yanit govdesini yanit_govde.html'e kaydeder
"""

import argparse
import csv
import gzip
import http.client
import io
import re
import socket
import ssl
import sys
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlsplit

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/125.0 Safari/537.36")

MAKS_GOVDE = 400_000
MAKS_YONLENDIRME = 3

# Denenecek yukler — ilki sonuc vermezse digerlerine gecer
YUKLER = ["/<>!", "/%3C%3E!", "/<script>", "/~/<>!", "/default.aspx/<>!"]

NET_SURUM = re.compile(
    r"(?:Microsoft\s*\.?NET\s*Framework)\s*(?:Version|S[uü]r[uü]m[uü]?)\s*:?\s*"
    r"v?([\d][\d.]*)", re.I)
ASPNET_SURUM = re.compile(
    r"ASP\.NET\s*(?:Version|S[uü]r[uü]m[uü]?)\s*:?\s*v?([\d][\d.]*)", re.I)

HATA_IZLERI = [
    ("Request.Path", re.compile(r"potentially dangerous Request\.Path", re.I)),
    ("Request.Path-TR", re.compile(r"tehlikeli.{0,40}Request\.Path", re.I)),
    ("ServerError", re.compile(r"Server Error in .{0,80} Application", re.I)),
    ("SunucuHatasi", re.compile(r"Uygulamas[iı]nda Sunucu Hatas[iı]", re.I)),
    ("VersionInfo", re.compile(r"Version Information|S[uü]r[uü]m Bilgisi", re.I)),
    ("HttpException", re.compile(r"System\.Web\.HttpException", re.I)),
    ("StackTrace", re.compile(r"Stack Trace|Y[iı][gğ][iı]n [Ii]zleme", re.I)),
    ("RuntimeError", re.compile(r"Runtime Error", re.I)),
    ("YSOD-stil", re.compile(r"font-family:\"Verdana\";.{0,200}color:red", re.I)),
]


def govde_coz(ham, resp):
    """gzip/deflate ac, karakter kodlamasini uygula."""
    enc = (resp.getheader("Content-Encoding") or "").lower()
    try:
        if "gzip" in enc:
            ham = gzip.GzipFile(fileobj=io.BytesIO(ham)).read()
        elif "deflate" in enc:
            ham = zlib.decompress(ham, -zlib.MAX_WBITS)
    except Exception:
        pass

    ctype = resp.getheader("Content-Type", "") or ""
    m = re.search(r"charset=([\w-]+)", ctype, re.I)
    kodlama = m.group(1) if m else "utf-8"
    try:
        return ham.decode(kodlama, errors="replace")
    except LookupError:
        return ham.decode("utf-8", errors="replace")


def ham_istek(host, port, tls, yol, timeout):
    """Yolu HAM gonderir (requests'in %3C kodlamasi olmadan)."""
    conn = None
    try:
        if tls:
            ctx = ssl.create_default_context()
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
            conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
        else:
            conn = http.client.HTTPConnection(host, port, timeout=timeout)

        conn.request("GET", yol, headers={
            "Host": host if (tls and port == 443) or (not tls and port == 80)
                    else f"{host}:{port}",
            "User-Agent": UA,
            "Accept": "text/html,application/xhtml+xml,*/*",
            "Accept-Encoding": "identity",
            "Connection": "close",
        })
        resp = conn.getresponse()
        ham = resp.read(MAKS_GOVDE)
        return (govde_coz(ham, resp), resp.status,
                resp.getheader("Server", ""), resp.getheader("Location", ""))
    except Exception as e:
        return None, None, None, str(e)[:80]
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def hedef_coz(hedef):
    """'host', 'https://host', 'https://host/yol' -> (host, port, tls, kok_yol)"""
    if "://" in hedef:
        p = urlsplit(hedef)
        tls = p.scheme == "https"
        host = p.hostname or ""
        port = p.port or (443 if tls else 80)
        kok = p.path.rstrip("/")
        return [(host, port, tls, kok)]
    if ":" in hedef:
        h, _, prt = hedef.partition(":")
        return [(h, int(prt), True, ""), (h, int(prt), False, "")]
    return [(hedef, 443, True, ""), (hedef, 80, False, "")]


def tek_deneme(host, port, tls, yol, timeout, ayrinti=False):
    """Yonlendirmeleri takip ederek istegi atar, (govde, durum) dondurur."""
    for adim in range(MAKS_YONLENDIRME + 1):
        govde, durum, server, loc = ham_istek(host, port, tls, yol, timeout)
        if ayrinti:
            print(f"    -> {'https' if tls else 'http'}://{host}:{port}{yol}  "
                  f"durum={durum} boyut={len(govde) if govde else 0} "
                  f"{'Location=' + loc if loc and durum else ''}"
                  f"{'HATA: ' + loc if durum is None else ''}")
        if govde is None:
            return None, None, None
        if durum in (301, 302, 303, 307, 308) and loc and adim < MAKS_YONLENDIRME:
            p = urlsplit(loc)
            if p.netloc:
                host = p.hostname or host
                tls = (p.scheme == "https") if p.scheme else tls
                port = p.port or (443 if tls else 80)
            yeni = p.path or "/"
            if p.query:
                yeni += "?" + p.query
            yol = yeni
            continue
        return govde, durum, server
    return None, None, None


def incele(hedef, yukler, timeout, ayrinti=False):
    for host, port, tls, kok in hedef_coz(hedef):
        if not host:
            continue
        for yuk in yukler:
            yol = (kok + yuk) if kok else yuk
            govde, durum, server = tek_deneme(host, port, tls, yol, timeout, ayrinti)
            if govde is None:
                break  # bu sema hic cevap vermiyor, digerine gec

            izler = [ad for ad, rx in HATA_IZLERI if rx.search(govde)]
            net = NET_SURUM.search(govde)
            asp = ASPNET_SURUM.search(govde)

            if ayrinti:
                print(f"       izler={izler or '-'}  "
                      f"net={net.group(1) if net else '-'}  "
                      f"asp={asp.group(1) if asp else '-'}")

            if net or asp or izler:
                sema = "https" if tls else "http"
                vp = (tls and port == 443) or (not tls and port == 80)
                adres = f"{sema}://{host}{'' if vp else ':' + str(port)}{yol}"
                return {
                    "durum_tipi": "SURUM_VAR" if (net or asp) else "HATA_VAR",
                    "url": adres,
                    "status": durum,
                    "net_framework": net.group(1) if net else "",
                    "aspnet": asp.group(1) if asp else "",
                    "server": server or "",
                    "izler": ", ".join(izler),
                    "yuk": yuk,
                }
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("girdi", nargs="?", help="host/URL listesi dosyasi")
    ap.add_argument("--tek", help="tek hedefi ayrintili test et")
    ap.add_argument("-o", "--output", default="aspnet_version.csv")
    ap.add_argument("-t", "--threads", type=int, default=30)
    ap.add_argument("--timeout", type=float, default=10.0)
    ap.add_argument("--yol", help="sadece bu yuku dene (varsayilan: hepsi)")
    args = ap.parse_args()

    yukler = [args.yol] if args.yol else YUKLER

    # --- Teshis modu ---
    if args.tek:
        print(f"[*] TEK HEDEF TESTI: {args.tek}")
        print(f"[*] Denenecek yukler: {yukler}\n")
        s = incele(args.tek, yukler, args.timeout, ayrinti=True)
        print()
        if s:
            print(f"[+] SONUC: {s['durum_tipi']}")
            print(f"    url  : {s['url']}")
            print(f"    .NET : {s['net_framework'] or '-'}")
            print(f"    ASP  : {s['aspnet'] or '-'}")
            print(f"    izler: {s['izler'] or '-'}")
        else:
            print("[-] Hicbir yuk hata sayfasi tetiklemedi.")
        # Govdeyi diske yaz ki elle bakabilesin
        for host, port, tls, kok in hedef_coz(args.tek):
            g, d, _ = tek_deneme(host, port, tls, (kok or "") + yukler[0],
                                 args.timeout)
            if g:
                with open("yanit_govde.html", "w", encoding="utf-8") as fh:
                    fh.write(g)
                print(f"\n[i] Yanit govdesi -> yanit_govde.html ({len(g)} bayt)")
                break
        return

    if not args.girdi:
        ap.error("girdi dosyasi veya --tek gerekli")

    with open(args.girdi, encoding="utf-8-sig") as fh:
        hedefler = [l.strip() for l in fh if l.strip() and not l.startswith("#")]

    print(f"[*] {len(hedefler)} hedef, yukler: {yukler}", file=sys.stderr)

    satirlar, bitti = [], 0
    with ThreadPoolExecutor(max_workers=args.threads) as ex:
        futs = {ex.submit(incele, h, yukler, args.timeout): h for h in hedefler}
        for fut in as_completed(futs):
            bitti += 1
            if bitti % 25 == 0:
                print(f"[*] {bitti}/{len(hedefler)}", file=sys.stderr)
            try:
                s = fut.result()
                if s:
                    satirlar.append(s)
            except Exception as e:
                print(f"[!] {futs[fut]}: {e}", file=sys.stderr)

    satirlar.sort(key=lambda s: (0 if s["durum_tipi"] == "SURUM_VAR" else 1, s["url"]))

    kolonlar = ["durum_tipi", "url", "status", "net_framework", "aspnet",
                "server", "izler", "yuk"]
    with open(args.output, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=kolonlar)
        w.writeheader()
        w.writerows(satirlar)

    surumlu = [s for s in satirlar if s["durum_tipi"] == "SURUM_VAR"]
    hatali = [s for s in satirlar if s["durum_tipi"] == "HATA_VAR"]

    print(f"\n[+] SURUM_VAR: {len(surumlu)}   HATA_VAR (surumsuz): {len(hatali)}"
          f"   -> {args.output}\n", file=sys.stderr)

    if surumlu:
        print("=== SURUM IFSA EDENLER ===")
        for s in surumlu:
            print(s["url"])
            d = []
            if s["net_framework"]:
                d.append(f".NET Framework {s['net_framework']}")
            if s["aspnet"]:
                d.append(f"ASP.NET {s['aspnet']}")
            if s["server"]:
                d.append(s["server"])
            print("    " + " | ".join(d))
        print()

    if hatali:
        print("=== HATA SAYFASI VAR, SURUM YOK (elle bak) ===")
        for s in hatali:
            print(f"{s['url']}   [{s['izler']}]")


if __name__ == "__main__":
    main()
