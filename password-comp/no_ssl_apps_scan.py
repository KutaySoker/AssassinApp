#!/usr/bin/env python3
"""
SSL olmadan kullanilan web uygulamalarini bulur.

Tek kriter (oncekiyle ayni mantik): kullanici bu uygulamayi actiginda
tarayici "Guvenli degil" durumunda mi kaliyor?

  HTTP_ONLY        : Calisan HTTPS yok, uygulama duz HTTP uzerinden servis ediliyor
  SERTIFIKA_HATASI : 443 acik ama sertifika gecersiz -> tarayici uyari veriyor

Yonlendirmeyi takip eder: http:// istegi gecerli bir HTTPS adresine
dusuyorsa bulgu sayilmaz (kullanici sonucta guvenli sayfada).

Kullanim:
    pip install requests beautifulsoup4 lxml
    python3 no_ssl_apps_scan.py domains.txt -o ssl_yok.csv -t 30
"""

import argparse
import csv
import re
import socket
import ssl
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlparse

import requests
import urllib3
from bs4 import BeautifulSoup

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/125.0 Safari/537.36")
HEADERS = {"User-Agent": UA, "Accept": "text/html,application/xhtml+xml,*/*"}

# Uygulama mi yoksa bos/park edilmis sayfa mi ayirmak icin ipuclari
UYGULAMA_IZLERI = [
    ("giris formu", re.compile(r"<input[^>]+type=[\"']?password", re.I)),
    ("form", re.compile(r"<form", re.I)),
    ("oturum cerezi", None),          # cookie basligindan bakilir
    ("javascript uygulama", re.compile(r"<script[^>]+src=", re.I)),
]

VARSAYILAN_SAYFA = re.compile(
    r"(welcome to nginx|apache2 .*default page|iis windows server|"
    r"it works!|test page for the apache|default web site page)", re.I)


def tls_durumu(host, timeout=6.0):
    """('GECERLI'|'GECERSIZ'|'YOK', detay)"""
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((host, 443), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=host):
                return "GECERLI", ""
    except ssl.SSLCertVerificationError as e:
        return "GECERSIZ", (e.verify_message or str(e))
    except ssl.SSLError as e:
        return "GECERSIZ", f"TLS hatasi: {e}"
    except OSError:
        return "YOK", "443 cevap vermiyor"


def sertifika_ozeti(host, timeout=6.0):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    try:
        with socket.create_connection((host, 443), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as s:
                cert = s.getpeercert() or {}
                cn = ""
                for alan in cert.get("subject", ()):
                    for k, v in alan:
                        if k == "commonName":
                            cn = v
                return f"CN={cn}; bitis={cert.get('notAfter', '')}"
    except Exception:
        return ""


def get(url, timeout, redirect=True):
    try:
        return requests.get(url, headers=HEADERS, timeout=timeout,
                            verify=False, allow_redirects=redirect)
    except requests.RequestException:
        return None


def sayfa_bilgisi(resp):
    """Baslik, teknoloji ipuclari ve uygulama olup olmadigi."""
    html = resp.text or ""
    baslik = ""
    try:
        soup = BeautifulSoup(html, "lxml")
    except Exception:
        soup = BeautifulSoup(html, "html.parser")
    if soup.title and soup.title.string:
        baslik = soup.title.string.strip()[:120]

    izler = []
    if re.search(r"<input[^>]+type=[\"']?password", html, re.I):
        izler.append("parola alani")
    if re.search(r"<form", html, re.I):
        izler.append("form")
    if resp.cookies:
        izler.append("cerez")
    if re.search(r"<script[^>]+src=", html, re.I):
        izler.append("js")

    varsayilan = bool(VARSAYILAN_SAYFA.search(html))

    return {
        "baslik": baslik,
        "izler": "|".join(izler) if izler else "-",
        "varsayilan_sayfa": varsayilan,
        "server": resp.headers.get("Server", "")[:60],
        "powered": resp.headers.get("X-Powered-By", "")[:60],
        "boyut": len(resp.content or b""),
    }


def tara(host, timeout, varsayilanlari_dahil_et):
    durum, detay = tls_durumu(host, timeout)

    if durum == "GECERLI":
        return None  # tarayici uyari vermiyor

    if durum == "GECERSIZ":
        kategori, sema = "SERTIFIKA_HATASI", "https"
        cert = sertifika_ozeti(host, timeout)
    else:
        kategori, sema = "HTTP_ONLY", "http"
        cert = ""

    r = get(f"{sema}://{host}/", timeout)
    if r is None:
        return None

    # Yonlendirme gecerli bir HTTPS adresine dustuyse bulgu degil
    if urlparse(r.url).scheme == "https" and kategori == "HTTP_ONLY":
        hedef = urlparse(r.url).hostname
        if hedef and tls_durumu(hedef, timeout)[0] == "GECERLI":
            return None

    if r.status_code >= 400:
        return None
    if "html" not in r.headers.get("Content-Type", "").lower():
        return None

    bilgi = sayfa_bilgisi(r)

    # Sunucunun varsayilan karsilama sayfasi -> uygulama degil
    if bilgi["varsayilan_sayfa"] and not varsayilanlari_dahil_et:
        return None
    # Iceriksiz sayfa -> uygulama degil
    if bilgi["boyut"] < 300 and bilgi["izler"] == "-" and not varsayilanlari_dahil_et:
        return None

    return {
        "kategori": kategori,
        "host": host,
        "url": r.url,
        "status": r.status_code,
        "baslik": bilgi["baslik"],
        "izler": bilgi["izler"],
        "server": bilgi["server"],
        "powered": bilgi["powered"],
        "boyut": bilgi["boyut"],
        "detay": detay,
        "sertifika": cert,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("domains")
    ap.add_argument("-o", "--output", default="ssl_yok.csv")
    ap.add_argument("-t", "--threads", type=int, default=30)
    ap.add_argument("--timeout", type=float, default=8.0)
    ap.add_argument("--hepsi", action="store_true",
                    help="varsayilan sunucu sayfalarini ve bos sayfalari da dahil et")
    args = ap.parse_args()

    with open(args.domains, encoding="utf-8") as fh:
        hosts = [l.strip() for l in fh if l.strip() and not l.startswith("#")]

    print(f"[*] {len(hosts)} host taraniyor...", file=sys.stderr)

    rows, done = [], 0
    with ThreadPoolExecutor(max_workers=args.threads) as ex:
        futs = {ex.submit(tara, h, args.timeout, args.hepsi): h for h in hosts}
        for fut in as_completed(futs):
            done += 1
            if done % 25 == 0:
                print(f"[*] {done}/{len(hosts)}", file=sys.stderr)
            try:
                r = fut.result()
                if r:
                    rows.append(r)
            except Exception as e:
                print(f"[!] {futs[fut]}: {e}", file=sys.stderr)

    # Parola alani olanlar en uste
    def oncelik(r):
        return (0 if "parola alani" in r["izler"] else
                1 if "form" in r["izler"] else 2,
                r["kategori"], r["host"])

    rows.sort(key=oncelik)

    cols = ["kategori", "host", "url", "status", "baslik", "izler",
            "server", "powered", "boyut", "detay", "sertifika"]
    with open(args.output, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)

    print(f"\n[+] {len(rows)} uygulama -> {args.output}\n", file=sys.stderr)

    for kat in ("HTTP_ONLY", "SERTIFIKA_HATASI"):
        grup = [r for r in rows if r["kategori"] == kat]
        if not grup:
            continue
        print(f"=== {kat}  ({len(grup)}) ===")
        for r in grup:
            etiket = " [PAROLA ALANI]" if "parola alani" in r["izler"] else ""
            print(f"  {r['url']}{etiket}")
            if r["baslik"]:
                print(f"      {r['baslik']}")
        print()


if __name__ == "__main__":
    main()
