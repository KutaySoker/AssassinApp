#!/usr/bin/env python3
"""
Tarayicida SSL uyarisi verecek login sayfalarini bulur.

Tek kriter: kullanici bu login sayfasini actiginda tarayici "Guvenli degil"
uyarisi gosterir mi?

Iki durum ayni kefeye konur:
  HTTP_ONLY        : Calisan HTTPS yok, login sayfasi duz HTTP uzerinden aciliyor
  SERTIFIKA_HATASI : HTTPS var ama sertifika gecersiz (hostname uyusmazligi,
                     suresi dolmus, kendinden imzali, zincir eksik) -> tarayici uyarir

Kullanim:
    pip install requests beautifulsoup4 lxml
    python3 ssl_login_scan.py domains.txt -o ssl_login.csv -t 30
"""

import argparse
import csv
import socket
import ssl
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests
import urllib3
from bs4 import BeautifulSoup

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

DEFAULT_PATHS = [
    "/",
    "/login",
    "/Login",
    "/Auth/Login",
    "/account/login",
    "/Account/Login",
    "/user/login",
    "/giris",
    "/wp-login.php",
    "/admin",
]

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/125.0 Safari/537.36")
HEADERS = {"User-Agent": UA, "Accept": "text/html,application/xhtml+xml,*/*"}


def tls_durumu(host, timeout=6.0):
    """
    Tarayici gozuyle 443 kontrolu.
    Doner: ("GECERLI"|"GECERSIZ"|"YOK", detay)
    """
    # 1) Tarayici gibi tam dogrulama
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((host, 443), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=host):
                return "GECERLI", ""
    except ssl.SSLCertVerificationError as e:
        return "GECERSIZ", e.verify_message or str(e)
    except ssl.SSLError as e:
        return "GECERSIZ", f"TLS hatasi: {e}"
    except (socket.timeout, ConnectionRefusedError, socket.gaierror, OSError):
        return "YOK", "443 cevap vermiyor"


def sertifika_ozeti(host, timeout=6.0):
    """Gecersiz sertifikanin kime kesildigi / ne zamana kadar gecerli oldugu."""
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    try:
        with socket.create_connection((host, 443), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as s:
                cert = s.getpeercert()
                if not cert:
                    return ""
                cn = ""
                for alan in cert.get("subject", ()):
                    for k, v in alan:
                        if k == "commonName":
                            cn = v
                san = ",".join(v for k, v in cert.get("subjectAltName", ())
                               if k == "DNS")
                return f"CN={cn}; SAN={san}; bitis={cert.get('notAfter', '')}"
    except Exception:
        return ""


def get(url, timeout):
    try:
        return requests.get(url, headers=HEADERS, timeout=timeout,
                            verify=False, allow_redirects=True)
    except requests.RequestException:
        return None


def parola_alani_var(html):
    """Sayfada input[type=password] var mi, varsa name/id dondur."""
    try:
        soup = BeautifulSoup(html, "lxml")
    except Exception:
        soup = BeautifulSoup(html, "html.parser")
    for inp in soup.find_all("input"):
        if (inp.get("type") or "").strip().lower() == "password":
            return inp.get("name") or inp.get("id") or "(isimsiz)"
    return None


def tara(host, paths, timeout):
    sonuc = []
    durum, detay = tls_durumu(host, timeout)

    if durum == "GECERLI":
        return sonuc  # tarayici uyari vermez, bizi ilgilendirmiyor

    if durum == "GECERSIZ":
        kategori = "SERTIFIKA_HATASI"
        sema = "https"
        cert = sertifika_ozeti(host, timeout)
    else:  # YOK
        kategori = "HTTP_ONLY"
        sema = "http"
        cert = ""

    for path in paths:
        r = get(f"{sema}://{host}{path}", timeout)
        if r is None or r.status_code >= 400:
            continue
        if "html" not in r.headers.get("Content-Type", "").lower():
            continue
        alan = parola_alani_var(r.text)
        if not alan:
            continue
        sonuc.append({
            "kategori": kategori,
            "host": host,
            "url": r.url,
            "parola_alani": alan,
            "detay": detay,
            "sertifika": cert,
        })
    return sonuc


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("domains")
    ap.add_argument("-o", "--output", default="ssl_login.csv")
    ap.add_argument("-t", "--threads", type=int, default=30)
    ap.add_argument("--timeout", type=float, default=8.0)
    ap.add_argument("--paths")
    args = ap.parse_args()

    with open(args.domains, encoding="utf-8") as fh:
        hosts = [l.strip() for l in fh if l.strip() and not l.startswith("#")]

    paths = DEFAULT_PATHS
    if args.paths:
        with open(args.paths, encoding="utf-8") as fh:
            paths = [l.strip() for l in fh if l.strip()]

    print(f"[*] {len(hosts)} host taraniyor...", file=sys.stderr)

    rows, done = [], 0
    with ThreadPoolExecutor(max_workers=args.threads) as ex:
        futs = {ex.submit(tara, h, paths, args.timeout): h for h in hosts}
        for fut in as_completed(futs):
            done += 1
            if done % 25 == 0:
                print(f"[*] {done}/{len(hosts)}", file=sys.stderr)
            try:
                rows.extend(fut.result())
            except Exception as e:
                print(f"[!] {futs[fut]}: {e}", file=sys.stderr)

    gorulen, tekil = set(), []
    for r in rows:
        if r["url"] not in gorulen:
            gorulen.add(r["url"])
            tekil.append(r)
    tekil.sort(key=lambda r: (r["kategori"], r["host"]))

    cols = ["kategori", "host", "url", "parola_alani", "detay", "sertifika"]
    with open(args.output, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        w.writerows(tekil)

    print(f"\n[+] {len(tekil)} kayit -> {args.output}\n", file=sys.stderr)
    for kat in ("HTTP_ONLY", "SERTIFIKA_HATASI"):
        grup = [r for r in tekil if r["kategori"] == kat]
        if grup:
            print(f"=== {kat}  ({len(grup)}) ===")
            for r in grup:
                ek = f"   [{r['detay']}]" if r["detay"] else ""
                print(f"  {r['url']}{ek}")
            print()


if __name__ == "__main__":
    main()
