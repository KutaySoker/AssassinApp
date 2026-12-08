# AssassinApp — Saldırı Yüzeyi Çıkarıcı

Node.js + React + Electron tabanlı sızma testi uygulaması. Otomatize "Saldırı Yüzeyi" çıkarma yapar.

## Modüller

- **Saldırı Yüzeyi Çıkarma (Recon)** — OSINT (8 kaynak: crt.sh, HackerTarget, AlienVault, CertSpotter, Anubis, Wayback, URLScan, ThreatMiner) + saf Node.js DNS brute-force + permütasyon + ffuf-stili VHost fuzzing + naabu-stili port tarama
- **Zafiyet Taraması** — Yüklü uygulamaları CPE eşleştirmesi ile NIST/NVD CVE veritabanına karşı kontrol
- **Yazılım Güncelleme** — Winget üzerinden eski uygulamaları tespit edip yükselt
- **Geçmiş Raporlar** — Tüm operasyonların kayıtları

## Teknolojiler

- **Backend**: Node.js + Express (port 3000), SSE canlı yayın, saf JS DNS resolver (Google/Cloudflare/Quad9/OpenDNS yedekli)
- **Frontend**: React + Vite + TailwindCSS (cyberpunk tema)
- **Desktop**: Electron
- **Saklama**: Cloud DB veya ORM yok — tüm raporlar `Attack Surfaces/` klasöründe `.txt` + `_history.json` olarak

## Klasör Yapısı

```
AssassinApp/
├── Attack Surfaces/        # Tarama raporları (txt) ve geçmiş (json) buraya yazılır
├── backend/                # Express API (port 3000)
│   └── src/
│       ├── services/       # activeRecon, vhostScanner, portScanner, dnsResolver, ...
│       └── controllers/
├── frontend/               # React + Vite (port 5173)
└── electron/               # Electron wrapper
```

## Hızlı Başlangıç (ofis / takım)

```bash
git clone <repo-url>
cd AssassinApp
npm run setup     # dört yerin bağımlılığını tek komutla kurar
npm run dev       # backend + frontend + Electron penceresi
```

> **Windows Smart App Control (Akıllı Uygulama Denetimi) uyarısı:**
> Paketlenmiş `.exe` **imzasız** olduğu için SAC açık makinelerde engellenir
> (bu bir hata değil; imzasız her uygulamaya olur). **`npm run dev` bu sorunu
> yaşamaz** — çünkü `node_modules` içindeki resmî, imzalı Electron binary'si
> çalışır. Ofis kullanımı için önerilen yol budur. Ayrıntı: [Dağıtım ve SAC](#dağıtım-ve-smart-app-control).

## Kurulum (manuel — dört ayrı yer)

`npm run setup` yerine elle yüklemek istersen:

```bash
# 1) Proje kökü
npm install

# 2) Backend
cd backend
npm install
cd ..

# 3) Frontend
cd frontend
npm install
cd ..

# 4) Electron
cd electron
npm install
cd ..
```

## Çalıştırma

Uygulama üç ayrı süreç olarak çalışır: **backend → frontend (Vite dev server) → electron pencere**.

### Yöntem 1: Tek terminalde (önerilen — geliştirme)

İki terminal açman gerekir:

**Terminal 1 — Backend:**
```bash
cd backend
npm start
```
Beklenen çıktı: `🚀 Sunucu 3000 portunda fırtına gibi çalışıyor!`

**Terminal 2 — Frontend + Electron (proje kökünde):**
```bash
npm run dev
```
Bu komut `concurrently` ile Vite dev server'ı (port 5173) ve Electron pencereyi aynı anda başlatır.

### Yöntem 2: Üç ayrı terminal

```bash
# Terminal 1
cd backend && npm start

# Terminal 2
cd frontend && npm run dev

# Terminal 3 (Vite hazır olduktan sonra)
cd electron && npm start
```

## Kullanım — Saldırı Yüzeyi Çıkarma

1. Sol menüden **PASIF İSTİHBARAT** sekmesine geç.
2. **Tek Domain** veya **Toplu (TXT yükle)** modunu seç.
   - Toplu modda her satıra bir domain olacak şekilde `.txt` yükleyebilir veya yapıştırabilirsin.
3. **VHOST FUZZING** ve **PORT TARAMA** toggle'larını ayarla. VHost wordlist boyutunu (varsayılan 2000) değiştirebilirsin.
4. **OPERASYONU BAŞLAT** → açılan modal'da rapor dosya adını gir (örn: `tesla-recon`).
5. Canlı terminalden ilerlemeyi izle. Tamamlandığında:
   - Ekranda özet panelleri (Canlı Host / VHost / Port / Tüm Keşifler)
   - `Attack Surfaces/<dosya-adın>.txt` diskte hazır

## Rapor Formatı

`Attack Surfaces/` altındaki txt dosyasında şu bölümler bulunur:

```
[+] HEDEF DOMAINLER
[+] TUM KESIFLER (subdomain'ler alt alta)
[+] CANLI HTTP HOSTLAR (URL + status + server)
[+] VHOST KESIFLERI (vhost.domain + HTTP + Length)
[+] ACIK PORTLAR / SERVISLER (host:port + servis + banner)
[+] OZET (sayılar)
[+] BUTUN HOSTLAR (parse-friendly tek-satır)
```

Başka tool'larda kolayca tüketilebilmesi için son bölüm tek-satır-bir-host formatındadır.

## Mimari Notlar

- DB veya ORM bağımlılığı **yok**. Tüm veri dosya tabanlı.
- DNS sorgularında 8 yedek resolver arasında random seçim yapılarak rate-limit / ban yenmesi önlenir.
- DNS brute-force ve VHost fuzzing 100/30 paralel chunk'lar halinde yürür — sistem kasılmaz.
- Permütasyon mantığı: `prefix-keyword`, `keyword-prefix`, `keyword.prefix`, `prefixkeyword`, `keywordprefix` varyantları üretilir.

## Windows Build (standalone .exe)

```bash
npm run build:win
```

Çıktılar `dist_electron/` altında:
- `AssassinApp Setup 1.0.0.exe` — NSIS kurulum sihirbazı
- `AssassinApp 1.0.0.exe` — portable (kurulumsuz)
- `win-unpacked/` — açık klasör hali

Paketlenmiş uygulamada backend, Electron ana süreci içine **gömülü** çalışır
(ayrı `npm start` gerekmez). Raporlar `Belgeler/AssassinApp/Attack Surfaces`
klasörüne yazılır.

> İlk build'de electron-builder `winCodeSign` arşivini açarken Windows'ta
> admin/Developer-Mode yoksa "sembolik bağlantı oluşturulamıyor" hatası
> verebilir. Bu, arşivdeki macOS `.dylib` sembolik bağlantılarından kaynaklanır
> ve Windows build'i için gereksizdir. Çözüm: Developer-Mode aç **veya** arşivi
> `darwin` hariç elle çıkar
> (`7za x -bd <cache>\<hash>.7z -o<cache>\winCodeSign-2.6.0 -x!darwin`).

## Dağıtım ve Smart App Control

Windows 11 **Smart App Control (SAC)** imzasız ve bulut-itibarı olmayan
uygulamaları engeller. Bizim `.exe`'miz imzasız.

- **SAC self-signed sertifikayı tanımaz**, "yine de çalıştır" seçeneği yoktur,
  ve **kapatılması geri dönüşsüzdür** (tekrar açmak Windows sıfırlama ister).
- Bu yüzden SAC açık makinelerde `.exe` çalıştırmanın kalıcı tek yolu **itibarlı
  (tercihen EV) kod-imzalama sertifikasıdır** — bir maliyeti vardır.

**Öneri:** Takım kullanımı için `.exe` dağıtmak yerine herkes repoyu çekip
`npm run setup && npm run dev` ile çalıştırsın. Dev modda resmî imzalı Electron
binary'si çalıştığı için SAC engeli yaşanmaz. (Not: lokalde `build:win` almak
SAC'ı çözmez — o exe de imzasızdır.)

## Modüller (sol menü)

- **PASİF İSTİHBARAT** — hepsi-bir-arada birleşik recon (OSINT + active + vhost + port)
- **ALT ALAN TARAMA** — sadece subdomain: OSINT + DNS brute-force + opsiyonel HTTP probe
- **VHOST FUZZER** — tek domain üzerinde Host-header fuzzing
- **PORT TARAMA (Naabu)** — verilen host/IP listesinde port + banner

Her modül tek başına çalışır, kendi girdisini alır; canlı akışı aynı SSE
terminalinden gösterir ve sonucu `Attack Surfaces/`'e TXT yazar.

## Gereksinimler

- Node.js 18+
- npm 9+
- (İsteğe bağlı) NVD API key — `backend/.env` içindeki `NVD_API_KEY` değişkenine yaz
- Windows: Yazılım Güncelleme modülü için `winget` kurulu olmalı
