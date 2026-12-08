#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Teknoloji / surum bilgisi ifsa eden HTTP yanit basliklarini tespit eder.
(Windows uyumlu)

    pip install requests
    python info_disclosure_scan.py domains.txt -o ifsa.csv -t 30

Kriter: yanit basliklarinda kullanilan urun (web sunucusu, framework, CMS)
veya surum bilgisi aciga cikiyor mu.

Seviye:
    SURUMLU : urun + surum numarasi aciga cikiyor   (orn. Apache/2.4.29, ASP.NET 4.0.30319)
    URUN    : sadece urun adi aciga cikiyor         (orn. nginx, Microsoft-IIS)
    -       : ifsa yok

Girdi: her satirda bir host (obs.mcbu.edu.tr) veya tam URL.
Cikti: Excel'de duzgun acilan UTF-8 BOM'lu CSV.
"""

import argparse
import csv
import re
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

# Windows konsolunda Turkce karakter patlamasin
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/125.0 Safari/537.36")
HEADERS = {"User-Agent": UA, "Accept": "*/*"}

# CSV'de kendi kolonunu alan ana basliklar
ANA_BASLIKLAR = [
    "server",
    "x-powered-by",
    "x-aspnet-version",
    "x-aspnetmvc-version",
]

# Ayni bulguya giren, "diger" kolonunda toplanan basliklar
DIGER_BASLIKLAR = [
    "x-generator",                      # CMS adi/surumu
    "x-drupal-cache",
    "x-drupal-dynamic-cache",
    "x-runtime",                        # Rails
    "x-rack-cache",
    "x-varnish",
    "via",                              # vekil sunucu urun/surum
    "liferay-portal",
    "microsoftsharepointteamservices",
    "x-owa-version",
    "x-sharepointhealthscore",
    "x-mod-pagespeed",
    "x-page-speed",
    "x-content-powered-by",
    "x-backside-transport",
    "x-pingback",                       # WordPress ele verir
    "x-redirect-by",                    # WordPress/eklenti adi
    "x-application-context",            # Spring Boot
]

TUM_BASLIKLAR = ANA_BASLIKLAR + DIGER_BASLIKLAR

# Surum numarasi: 2.4, 2.4.29, 4.0.30319, 10.0 ...
SURUM = re.compile(r"\d+\.\d+(\.\d+)*")


def istek(url, timeout):
    try:
        return requests.get(url, headers=HEADERS, timeout=timeout,
                            verify=False, allow_redirects=True)
    except requests.RequestException:
        return None


def incele(hedef, timeout):
    if hedef.startswith(("http://", "https://")):
        adresler = [hedef]
    else:
        adresler = [f"https://{hedef}/", f"http://{hedef}/"]

    for url in adresler:
        r = istek(url, timeout)
        if r is None:
            continue

        h = {k.lower(): v.strip() for k, v in r.headers.items()}

        satir = {
            "seviye": "-",
            "url": r.url,
            "status": r.status_code,
            "server": h.get("server", ""),
            "x_powered_by": h.get("x-powered-by", ""),
            "x_aspnet_version": h.get("x-aspnet-version", ""),
            "x_aspnetmvc_version": h.get("x-aspnetmvc-version", ""),
            "diger": "",
            "surumler": "",
        }

        diger = []
        for ad in DIGER_BASLIKLAR:
            deger = h.get(ad)
            if deger:
                diger.append(f"{ad}: {deger}")
        satir["diger"] = " | ".join(diger)

        # Ifsa var mi, surum iceriyor mu
        ifsa_var = False
        surumler = []
        for ad in TUM_BASLIKLAR:
            deger = h.get(ad)
            if not deger:
                continue
            ifsa_var = True
            for m in SURUM.finditer(deger):
                surumler.append(f"{ad}={m.group(0)}")

        if surumler:
            satir["seviye"] = "SURUMLU"
        elif ifsa_var:
            satir["seviye"] = "URUN"

        satir["surumler"] = ", ".join(dict.fromkeys(surumler))
        return satir
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("girdi", help="host veya URL listesi (satir basina bir tane)")
    ap.add_argument("-o", "--output", default="info_disclosure.csv")
    ap.add_argument("-t", "--threads", type=int, default=30)
    ap.add_argument("--timeout", type=float, default=10.0)
    ap.add_argument("--all", action="store_true",
                    help="ifsa bulunmayan hostlari da CSV'ye yaz")
    args = ap.parse_args()

    with open(args.girdi, encoding="utf-8-sig") as fh:
        hedefler = [l.strip() for l in fh if l.strip() and not l.startswith("#")]

    print(f"[*] {len(hedefler)} hedef taraniyor...", file=sys.stderr)

    satirlar, bitti = [], 0
    with ThreadPoolExecutor(max_workers=args.threads) as ex:
        futs = {ex.submit(incele, h, args.timeout): h for h in hedefler}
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

    if not args.all:
        satirlar = [s for s in satirlar if s["seviye"] != "-"]

    oncelik = {"SURUMLU": 0, "URUN": 1, "-": 2}
    satirlar.sort(key=lambda s: (oncelik[s["seviye"]], s["url"]))

    kolonlar = ["seviye", "url", "status", "server", "x_powered_by",
                "x_aspnet_version", "x_aspnetmvc_version", "diger", "surumler"]
    with open(args.output, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=kolonlar)
        w.writeheader()
        w.writerows(satirlar)

    surumlu = [s for s in satirlar if s["seviye"] == "SURUMLU"]
    urun = [s for s in satirlar if s["seviye"] == "URUN"]

    print(f"\n[+] {len(satirlar)} kayit -> {args.output}", file=sys.stderr)
    print(f"    SURUMLU: {len(surumlu)}   URUN: {len(urun)}\n", file=sys.stderr)

    def yaz(baslik, grup):
        if not grup:
            return
        print(f"=== {baslik}  ({len(grup)}) ===")
        for s in grup:
            print(f"  {s['url']}  [{s['status']}]")
            parcalar = []
            for etiket, anahtar in (("Server", "server"),
                                    ("X-Powered-By", "x_powered_by"),
                                    ("X-AspNet-Version", "x_aspnet_version"),
                                    ("X-AspNetMvc-Version", "x_aspnetmvc_version")):
                if s[anahtar]:
                    parcalar.append(f"{etiket}: {s[anahtar]}")
            if parcalar:
                print("      " + " | ".join(parcalar))
            if s["diger"]:
                print(f"      {s['diger']}")
        print()

    yaz("URUN + SURUM IFSASI", surumlu)
    yaz("SADECE URUN ADI", urun)


if __name__ == "__main__":
    main()
