#!/usr/bin/env python3
"""
Login sayfalarinda CAPTCHA / bot korumasi var mi kontrol eder.

Parola alani iceren sayfalari bulur, ardindan sayfada bilinen CAPTCHA
saglayicilarinin izlerini arar. Bulgu, CAPTCHA'si OLMAYAN login sayfalaridir.

Tespit edilen saglayicilar:
  reCAPTCHA (v2/v3/Enterprise), hCaptcha, Cloudflare Turnstile,
  Friendly Captcha, GeeTest, Arkose/FunCaptcha, BotDetect,
  ve genel (ozel yazilmis) captcha alanlari

Kullanim:
    pip install requests beautifulsoup4 lxml
    python3 captcha_login_scan.py domains.txt -o captcha.csv -t 30
    python3 captcha_login_scan.py domains.txt --js      # JS paketlerini de tara (yavas)
"""

import argparse
import csv
import re
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urljoin, urlparse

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

# (saglayici adi, regex) — hem HTML hem JS icinde aranir
IMZALAR = [
    ("reCAPTCHA",          re.compile(r"(google\.com/recaptcha|gstatic\.com/recaptcha|"
                                      r"g-recaptcha|grecaptcha|recaptcha/api\.js|"
                                      r"recaptcha/enterprise\.js)", re.I)),
    ("hCaptcha",           re.compile(r"(hcaptcha\.com|h-captcha|hcaptcha\.execute)", re.I)),
    ("Turnstile",          re.compile(r"(challenges\.cloudflare\.com/turnstile|"
                                      r"cf-turnstile|turnstile\.render)", re.I)),
    ("Friendly Captcha",   re.compile(r"(friendlycaptcha|frc-captcha)", re.I)),
    ("GeeTest",            re.compile(r"(geetest|gt_captcha|initGeetest)", re.I)),
    ("Arkose/FunCaptcha",  re.compile(r"(arkoselabs|funcaptcha)", re.I)),
    ("BotDetect",          re.compile(r"(BotDetect|CaptchaInputText|BDC_)", re.I)),
    ("AWS WAF Captcha",    re.compile(r"(awswaf|captcha\.awswaf)", re.I)),
]

# Ozel yazilmis captcha izleri (HTML uzerinde)
GENEL_INPUT = re.compile(
    r"<input[^>]+(name|id)=[\"']?[^\"'>]*"
    r"(captcha|guvenlikkodu|guvenlik_kodu|securitycode|dogrulamakodu|"
    r"dogrulama_kodu|verifycode|kodu)", re.I)
GENEL_IMG = re.compile(
    r"<img[^>]+src=[\"'][^\"']*(captcha|guvenlik|dogrulama|verifyimage)", re.I)
GENEL_METIN = re.compile(
    r"(robot de[gğ]ilim|ben robot de[gğ]ilim|g[uü]venlik kodu|"
    r"do[gğ]rulama kodu|resimdeki kod|i am not a robot)", re.I)


def get(url, timeout):
    try:
        return requests.get(url, headers=HEADERS, timeout=timeout,
                            verify=False, allow_redirects=True)
    except requests.RequestException:
        return None


def parola_alani(soup):
    for inp in soup.find_all("input"):
        if (inp.get("type") or "").strip().lower() == "password":
            return inp.get("name") or inp.get("id") or "(isimsiz)"
    return None


def captcha_ara(metin):
    """Bilinen saglayicilari dondur: [(ad, eslesen_parca)]"""
    bulunan = []
    for ad, rx in IMZALAR:
        m = rx.search(metin)
        if m:
            bulunan.append((ad, m.group(0)[:60]))
    return bulunan


def genel_captcha_ara(html):
    for ad, rx in (("captcha input", GENEL_INPUT),
                   ("captcha gorseli", GENEL_IMG),
                   ("captcha metni", GENEL_METIN)):
        m = rx.search(html)
        if m:
            return ad, m.group(0)[:80].replace("\n", " ")
    return None, ""


def js_tara(soup, sayfa_url, timeout, limit=5, maks_boyut=400_000):
    """Ayni origin'deki script dosyalarini indirip captcha izi arar (SPA'lar icin)."""
    origin = urlparse(sayfa_url)
    sayac = 0
    for tag in soup.find_all("script", src=True):
        if sayac >= limit:
            break
        src = urljoin(sayfa_url, tag["src"])
        p = urlparse(src)
        if p.hostname != origin.hostname:
            # Uçuncu parti script'in kendisi zaten imzalarda yakalanir
            continue
        sayac += 1
        r = get(src, timeout)
        if r is None or len(r.content or b"") > maks_boyut:
            continue
        bulunan = captcha_ara(r.text or "")
        if bulunan:
            return bulunan, src
    return [], ""


def tara(host, paths, timeout, js_kontrol):
    sonuc = []
    for sema in ("https", "http"):
        canli = False
        for path in paths:
            r = get(f"{sema}://{host}{path}", timeout)
            if r is None:
                continue
            canli = True
            if r.status_code >= 400:
                continue
            if "html" not in r.headers.get("Content-Type", "").lower():
                continue

            html = r.text or ""
            try:
                soup = BeautifulSoup(html, "lxml")
            except Exception:
                soup = BeautifulSoup(html, "html.parser")

            alan = parola_alani(soup)
            if not alan:
                continue

            baslik = ""
            if soup.title and soup.title.string:
                baslik = soup.title.string.strip()[:100]

            bulunan = captcha_ara(html)
            kaynak = "html"
            if not bulunan:
                ad, kanit = genel_captcha_ara(html)
                if ad:
                    bulunan = [(f"ozel ({ad})", kanit)]
            if not bulunan and js_kontrol:
                bulunan, js_url = js_tara(soup, r.url, timeout)
                if bulunan:
                    kaynak = f"js: {js_url}"

            sonuc.append({
                "durum": "VAR" if bulunan else "YOK",
                "host": host,
                "url": r.url,
                "baslik": baslik,
                "parola_alani": alan,
                "captcha_tipi": ", ".join(a for a, _ in bulunan) if bulunan else "-",
                "kanit": (bulunan[0][1] if bulunan else ""),
                "kaynak": kaynak if bulunan else "",
            })
        if canli:
            break
    return sonuc


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("domains")
    ap.add_argument("-o", "--output", default="captcha.csv")
    ap.add_argument("-t", "--threads", type=int, default=30)
    ap.add_argument("--timeout", type=float, default=8.0)
    ap.add_argument("--paths")
    ap.add_argument("--js", action="store_true",
                    help="ayni origin'deki JS paketlerini de tara (SPA login'ler icin)")
    args = ap.parse_args()

    with open(args.domains, encoding="utf-8") as fh:
        hosts = [l.strip() for l in fh if l.strip() and not l.startswith("#")]

    paths = DEFAULT_PATHS
    if args.paths:
        with open(args.paths, encoding="utf-8") as fh:
            paths = [l.strip() for l in fh if l.strip()]

    print(f"[*] {len(hosts)} host taraniyor"
          f"{' (JS dahil)' if args.js else ''}...", file=sys.stderr)

    rows, done = [], 0
    with ThreadPoolExecutor(max_workers=args.threads) as ex:
        futs = {ex.submit(tara, h, paths, args.timeout, args.js): h for h in hosts}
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
    tekil.sort(key=lambda r: (0 if r["durum"] == "YOK" else 1, r["host"]))

    cols = ["durum", "host", "url", "baslik", "parola_alani",
            "captcha_tipi", "kanit", "kaynak"]
    with open(args.output, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        w.writerows(tekil)

    yok = [r for r in tekil if r["durum"] == "YOK"]
    var = [r for r in tekil if r["durum"] == "VAR"]

    print(f"\n[+] {len(tekil)} login sayfasi -> {args.output}", file=sys.stderr)
    print(f"    CAPTCHA YOK: {len(yok)}   VAR: {len(var)}\n", file=sys.stderr)

    print(f"=== CAPTCHA YOK  ({len(yok)}) ===")
    for r in yok:
        ek = f"   {r['baslik']}" if r["baslik"] else ""
        print(f"  {r['url']}{ek}")

    if var:
        print(f"\n=== CAPTCHA VAR  ({len(var)}) ===")
        for r in var:
            print(f"  {r['url']}   [{r['captcha_tipi']}]")


if __name__ == "__main__":
    main()
