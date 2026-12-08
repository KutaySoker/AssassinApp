#!/usr/bin/env python3
"""
Password alanlarinda autocomplete attribute'u bulunan (ve degeri "off" olmayan)
login sayfalarini tespit eder.

Kullanim:
    pip install requests beautifulsoup4 lxml
    python3 pwd_autocomplete_scan.py domains.txt -o sonuc.csv -t 30

domains.txt: her satirda bir host (sema yazma, script https->http dener)
"""

import argparse
import csv
import sys
import urllib3
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests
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


def fetch(url, timeout):
    try:
        r = requests.get(url, headers=HEADERS, timeout=timeout,
                         verify=False, allow_redirects=True)
        return r
    except requests.RequestException:
        return None


def find_password_inputs(html):
    """password tipindeki inputlari ve autocomplete degerlerini dondurur."""
    out = []
    try:
        soup = BeautifulSoup(html, "lxml")
    except Exception:
        soup = BeautifulSoup(html, "html.parser")

    for inp in soup.find_all("input"):
        itype = (inp.get("type") or "").strip().lower()
        if itype != "password":
            continue

        has_attr = "autocomplete" in inp.attrs
        raw = inp.get("autocomplete")
        value = (raw or "").strip()

        # form seviyesindeki autocomplete de onemli
        form = inp.find_parent("form")
        form_ac = ""
        form_action = ""
        if form is not None:
            form_ac = (form.get("autocomplete") or "").strip()
            form_action = (form.get("action") or "").strip()

        out.append({
            "name": inp.get("name") or inp.get("id") or "",
            "has_attr": has_attr,
            "autocomplete": value,
            "form_autocomplete": form_ac,
            "form_action": form_action,
        })
    return out


def scan_host(host, paths, timeout):
    """Bir host icin: once https, cevap yoksa http. Bulunan tum hitleri dondurur."""
    results = []
    for scheme in ("https", "http"):
        base_alive = False
        for path in paths:
            url = f"{scheme}://{host}{path}"
            r = fetch(url, timeout)
            if r is None:
                continue
            base_alive = True
            ctype = r.headers.get("Content-Type", "")
            if "html" not in ctype.lower():
                continue
            if r.status_code >= 400:
                continue

            for f in find_password_inputs(r.text):
                # Kriter: attribute VAR ve degeri "off" DEGIL
                ac = f["autocomplete"].lower()
                flagged = f["has_attr"] and ac != "off"
                results.append({
                    "host": host,
                    "url": r.url,
                    "status": r.status_code,
                    "input": f["name"],
                    "autocomplete": f["autocomplete"] if f["has_attr"] else "<yok>",
                    "form_autocomplete": f["form_autocomplete"] or "<yok>",
                    "form_action": f["form_action"],
                    "flagged": "EVET" if flagged else "hayir",
                })
        if base_alive:
            break  # https cevap verdiyse http'yi tekrar tarama
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("domains", help="her satirda bir host iceren dosya")
    ap.add_argument("-o", "--output", default="pwd_autocomplete.csv")
    ap.add_argument("-t", "--threads", type=int, default=30)
    ap.add_argument("--timeout", type=float, default=8.0)
    ap.add_argument("--paths", help="ozel path listesi dosyasi (satir basina bir path)")
    ap.add_argument("--all", action="store_true",
                    help="sadece flagged degil, bulunan tum password alanlarini yaz")
    args = ap.parse_args()

    with open(args.domains, encoding="utf-8") as fh:
        hosts = [ln.strip() for ln in fh if ln.strip() and not ln.startswith("#")]

    paths = DEFAULT_PATHS
    if args.paths:
        with open(args.paths, encoding="utf-8") as fh:
            paths = [ln.strip() for ln in fh if ln.strip()]

    print(f"[*] {len(hosts)} host, host basina {len(paths)} path, "
          f"{args.threads} thread", file=sys.stderr)

    rows = []
    done = 0
    with ThreadPoolExecutor(max_workers=args.threads) as ex:
        futures = {ex.submit(scan_host, h, paths, args.timeout): h for h in hosts}
        for fut in as_completed(futures):
            done += 1
            if done % 25 == 0:
                print(f"[*] {done}/{len(hosts)}", file=sys.stderr)
            try:
                rows.extend(fut.result())
            except Exception as e:
                print(f"[!] {futures[fut]}: {e}", file=sys.stderr)

    if not args.all:
        rows = [r for r in rows if r["flagged"] == "EVET"]

    rows.sort(key=lambda r: (r["host"], r["url"]))

    cols = ["host", "url", "status", "input", "autocomplete",
            "form_autocomplete", "form_action", "flagged"]
    with open(args.output, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)

    print(f"\n[+] {len(rows)} kayit -> {args.output}", file=sys.stderr)
    seen = set()
    for r in rows:
        if r["url"] not in seen:
            seen.add(r["url"])
            print(f"{r['url']}  [autocomplete={r['autocomplete']}]")


if __name__ == "__main__":
    main()
