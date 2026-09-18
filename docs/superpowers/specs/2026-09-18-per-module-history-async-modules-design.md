# Modül Bazlı History + Asenkron Modül Çalıştırma — Tasarım

Tarih: 2026-09-18
Durum: Onaylandı (implementasyon planı bekliyor)

## Problem

Uygulama artık dört bağımsız recon modülü barındırıyor (Alt Alan Tarama, VHost
Fuzzer, Port Tarama, HTTPX Probe) ve bunlara ek olarak birleşik Pasif İstihbarat
sayfası ile zafiyet taraması var. Üç somut sorun:

1. **Tek global geçmiş sekmesi karışıyor.** Tüm modüllerin kayıtları
   `Attack Surfaces/_history.json` içinde düz bir liste halinde duruyor ve tek bir
   `GEÇMİŞ RAPORLAR` sekmesinde gösteriliyor. Modül sayısı arttıkça sekme
   okunamaz hale geliyor.
2. **Diskteki JSON çıktıları geçmişin kaynağı değil.** Her koşu
   `Attack Surfaces/_scans/<id>.json` altına detay JSON'u yazıyor, ama geçmiş
   listesi yalnızca `_history.json` cache'inden okunuyor. Cache silinirse veya
   JSON elle kopyalanırsa kayıtlar görünmüyor.
3. **Modüller asenkron çalışmıyor.** `useReconStream` unmount olurken
   EventSource'u kapatıyor (`frontend/src/hooks/useReconStream.js:18`), dolayısıyla
   sekme değiştirince canlı akış kopuyor ve loglar kayboluyor. Ayrıca backend'de
   tüm modüller tek bir `reconEmitter` üzerinden yayın yapıyor
   (`backend/src/controllers/reconController.js:17`), bu yüzden iki modül aynı anda
   çalışırsa logları birbirine karışıyor.

## Hedefler

- Her modül kendi geçmişini kendi sayfasında gösterir; global geçmiş sekmesi
  kaldırılır.
- Geçmiş verisi modül başına ayrı JSON dosyasında tutulur ve uygulama açılışında
  diskteki mevcut JSON çıktıları okunarak geçmiş yeniden kurulur.
- Aynı anda dört modül paralel çalışabilir; modül başına tek koşu sınırı vardır.
- Sekme değişimi çalışan koşuyu durdurmaz; sayfaya dönüldüğünde loglar ve sonuç
  kaldığı yerden görünür.

## Hedef dışı (YAGNI)

- Modül başına çoklu eşzamanlı koşu (aynı modülde ikinci tarama reddedilir).
- Koşuları iptal etme / durdurma özelliği.
- Geçmiş kayıtlarında arama, filtreleme, sayfalama.
- Veritabanı kullanımı — dosya tabanlı depolama korunur.
- Frontend test altyapısı kurulması.

## Mimari

### Modül kimlikleri

Sistem genelinde tek bir modül kimlik kümesi kullanılır:

```
subdomain | vhost | ports | httpx | recon | scan
```

`recon` birleşik Pasif İstihbarat akışını, `scan` zafiyet taramasını temsil eder.
Bu küme backend'de tek bir sabit listeden (`MODULES`) gelir; job registry,
history store ve rota doğrulaması aynı listeyi kullanır.

**`scan` modülünün kapsamı sınırlıdır.** Zafiyet taraması kendi akışını kullanıyor
(`scanManager.progressEmitter` + `GET /api/scan/stream`) ve bu tasarımda
değiştirilmez. `scan`, yalnızca history tarafında bir modül olarak yer alır:
kendi `_history/scan.json` dosyası ve `ScanPage` içinde kendi geçmiş sekmesi
olur. Job registry'ye ve modüle filtreli recon SSE'sine dahil edilmez.
Dolayısıyla job registry ve recon stream için etkin modül kümesi şudur:
`subdomain | vhost | ports | httpx | recon`.

Geçmiş kayıtlarının id önekleri modül eşlemesini verir:
`SUBS-` → subdomain, `VHOST-` → vhost, `PORTS-` → ports, `HTTPX-` → httpx,
`RECON-` → recon, diğer tüm önekler (`OP-` dahil) → scan.

### 1. Backend — Job Registry

Yeni dosya: `backend/src/services/jobRegistry.js`

Modül başına tek slot tutar:

```js
{
  module:     'subdomain',
  jobId:      'SUBS-123456',
  status:     'idle' | 'running' | 'completed' | 'error',
  startedAt:  ISO string | null,
  finishedAt: ISO string | null,
  logs:       [ { status, message, ... } ],   // ring buffer, son 500 satır
  result:     payload | null,                 // completed event'inin payload'ı
  error:      string | null,
  meta:       { targets, fileName, agentId, ... }
}
```

Genel arayüz:

- `start(module, meta)` → slot `running` ise `Error('MODULE_BUSY')` fırlatır.
  Aksi halde slotu sıfırlar, `jobId` üretir, `running` yapar, slotu döner.
- `append(module, event)` → event'i ring buffer'a ekler ve
  `{ module, jobId, ...event }` olarak emitter'a yayınlar.
- `finish(module, payload)` → `status='completed'`, `result=payload`,
  `finishedAt` set eder, tamamlanma event'ini yayınlar.
- `fail(module, err)` → `status='error'`, `error=err.message`.
- `get(module)` / `getAll()` → slot durumunu döner (logs dahil).
- `emitter` → tüm modüllerin event'lerini taşıyan tek `EventEmitter`.

Ring buffer sınırı 500 satırdır; taşma olduğunda en eski satırlar düşer ve
buffer başına `{ status:'info', message:'[...] önceki N satır kırpıldı' }`
işareti konur, böylece frontend eksik log olduğunu görebilir.

Tamamlanan slot `idle`'a dönmez; `completed`/`error` durumunda kalır ki sayfaya
sonradan dönen kullanıcı son sonucu görebilsin. Yeni `start` çağrısı slotu
sıfırlar.

### 2. Backend — Modüle göre filtreli SSE

`reconController.js` içindeki global `emit` fonksiyonu kaldırılır; her handler
kendi `emitFor(module)` closure'ını kullanır. Bu closure
`jobRegistry.append(module, event)` çağırır — log tamponlama ve yayın tek
noktadan geçer.

Alt servislerin imzası değişmez: `osint`, `activeRecon`, `vhostScanner`,
`portScanner` hâlihazırda `onProgress` callback'i alıyor; bu callback artık
modüle bağlı closure olur.

Stream rotası: `GET /api/scan/recon/stream?module=<id>`. Verilen modülün
event'leri filtrelenip gönderilir. `module` parametresi yoksa tüm modüller
yayınlanır (geriye dönük uyumluluk). Geçersiz modül adı `400` döner.

Modül handler'ları (`startSubdomain`, `startVhost`, `startPorts`, `startHttpx`,
`startRecon`) artık `jobRegistry.start(...)` ile başlar. `MODULE_BUSY`
durumunda HTTP `409` ve `{ success:false, error:'MODULE_BUSY', jobId }` döner.
Başarılı yanıt gövdesine `jobId` eklenir.

### 3. Backend — Modül başına history dosyası

Yeni düzen:

```
Attack Surfaces/
  _history/
    subdomain.json
    vhost.json
    ports.json
    httpx.json
    recon.json
    scan.json
  _history.legacy.json      (tek seferlik migration sonrası eski dosya)
  _scans/<id>.json          (değişmiyor)
```

`historyStore` arayüzü modül parametresi alacak şekilde değişir:

- `addLog({ module, ... })` → ilgili modül dosyasına yazar. `module` verilmezse
  id önekinden çıkarılır.
- `listLogs(module, agentId)` → o modülün kayıtlarını `createdAt` azalan sırada
  döner. `agentId` verilmişse filtreler.
- `clearLogs(module, agentId)` → o modülün kayıtlarını siler.
- `findLog(id)` → tüm modül dosyalarında arar.
- `writeScanDetails` / `readScanDetails` → değişmez.

Modül dosyası başına 500 kayıt sınırı korunur.

#### Açılışta uzlaştırma (`reconcileHistory`)

`backend/src/index.js` içinde sunucu ayağa kalkarken bir kez çağrılır ve üç adım
uygular:

1. **Legacy migration.** `_history.json` varsa kayıtlar id önekine göre modül
   dosyalarına bölünür, sonra eski dosya `_history.legacy.json` olarak yeniden
   adlandırılır (silinmez). `_history.legacy.json` zaten varsa bu adım atlanır.
2. **`_scans` taraması.** `_scans/*.json` okunur; id'si hiçbir modül dosyasında
   bulunmayan her JSON için kayıt üretilir (`id`, `agentId`, `createdAt`,
   `reportFile`, hedef sayısı ve sonuç sayılarından türetilen `message`) ve ilgili
   modül dosyasına eklenir. Böylece elle kopyalanan JSON çıktıları da geçmişte
   görünür.
3. **Normalizasyon.** Her modül dosyası `createdAt` azalan sırada sıralanır ve
   500 kayıtta kırpılır.

Bozuk JSON dosyaları atlanır ve konsola uyarı yazılır; uzlaştırma hatası sunucu
açılışını engellemez.

### 4. Backend — Rotalar

```
GET    /api/scan/recon/jobs                    → tüm modül job durumları
GET    /api/scan/recon/stream?module=<id>      → modüle filtreli SSE
GET    /api/scan/operations/history?module=<id>
DELETE /api/scan/operations/history?module=<id>
GET    /api/scan/:id                           → koşu detayı (değişmiyor)
```

`module` parametresi verilmeyen history isteği tüm modüllerin birleşik listesini
döner (geriye dönük uyumluluk). Geçersiz modül adı `400` döner. Dinamik
`/:id` rotası router'ın en altında kalmaya devam eder.

### 5. Frontend — Koşu durumu sağlayıcısı

Yeni dosya: `frontend/src/context/ReconRunContext.jsx`. `App` ağacının en
üstünde yer alır, dolayısıyla sayfa unmount olsa da yaşar.

Tuttuğu durum, modül başına: `{ status, jobId, logs, results, error }`.

Davranış:

- Mount olduğunda `GET /recon/jobs` çağırır; her modülün durumunu ve tamponlanmış
  loglarını yükler. Böylece uygulama yeniden açıldığında devam eden koşu kaldığı
  yerden görünür.
- `running` durumdaki her modül için `GET /recon/stream?module=<id>` EventSource'u
  açar ve olaylar geldikçe store'u günceller. `completed`/`error` gelince kapatır.
- `run(module, { endpoint, body, initialMessage })` → sağlık kontrolü, SSE
  bağlantısı, POST gönderimi. `409 MODULE_BUSY` yanıtı kullanıcıya "bu modül
  zaten çalışıyor" hatası olarak gösterilir.
- `useReconRun(module)` hook'u `{ loading, error, logs, results, run, reset,
  setError }` döner — mevcut `useReconStream` ile aynı şekil, böylece sayfa
  gövdeleri neredeyse değişmez.

`frontend/src/hooks/useReconStream.js` silinir; dört modül sayfası
`useReconRun`'a geçer. `ReconPage` de kendi satır içi EventSource mantığını
(`frontend/src/pages/ReconPage.jsx:158`) bırakıp `useReconRun('recon')`
kullanır. `ScanPage` mevcut `GET /api/scan/stream` akışını korur; provider'a
bağlanmaz.

### 6. Frontend — Modül sekmeleri ve geçmiş

İki yeni paylaşılan bileşen `frontend/src/components/recon/` altına eklenir:

- `ModuleTabs` — `[ TARAMA | GEÇMİŞ (n) ]` alt sekme çubuğu. `n` o modülün kayıt
  sayısıdır. Çalışan koşu varsa TARAMA sekmesinde canlı bir gösterge belirir,
  böylece kullanıcı GEÇMİŞ sekmesindeyken de koşunun devam ettiğini görür.
- `ModuleHistory` — `GET /operations/history?module=<id>` ile listeyi çeker;
  satıra tıklanınca `GET /:id` ile detay modalını açar; rapor dosyasını
  `GET /recon/reports/:name` ile gösterir; modül geçmişini temizleme butonu
  sunar. Detay modalının içeriği mevcut `HistoryPage.jsx`'ten çıkarılır.

`ModuleTabs` + `ModuleHistory` altı sayfaya eklenir: `SubdomainPage`,
`VhostPage`, `PortScanPage`, `HttpxPage`, `ReconPage`, `ScanPage`. Son ikisi
kapsama dahildir, çünkü global sekme kaldırıldığında `recon` ve `scan`
kayıtlarına başka erişim noktası kalmaz.

`Sidebar`'dan `history` menü öğesi, `App.jsx`'ten `HistoryPage` render'ı ve
importu kaldırılır. `frontend/src/components/HistoryPage.jsx` dosyası silinir
(yeniden kullanılan detay modalı `ModuleHistory` içine taşındıktan sonra).

## Veri akışı

```
Kullanıcı BAŞLAT
  → POST /recon/<module>
      → jobRegistry.start(module)        [meşgulse 409]
      → yanıt { success, jobId }
      → arka planda servisler çalışır
          her ilerleme → emitFor(module) → jobRegistry.append → SSE (module filtreli)
      → bitişte  → reportWriter.saveAttackSurfaceReport  (txt)
                 → historyStore.writeScanDetails         (_scans/<id>.json)
                 → historyStore.addLog({ module, ... })  (_history/<module>.json)
                 → jobRegistry.finish(module, payload)

Frontend
  ReconRunProvider mount → GET /recon/jobs → store hydrate
                         → running modüller için EventSource aç
  Sayfa değişimi         → provider yaşar, EventSource açık kalır
  Sayfaya dönüş          → store'dan anında render
  Uygulama yeniden açılış→ GET /recon/jobs ile tamponlanmış loglar geri gelir
```

## Hata yönetimi

- **Modül meşgul:** `409 MODULE_BUSY`; frontend modül adını içeren hata mesajı
  gösterir ve mevcut koşunun loglarını göstermeye devam eder.
- **Backend kapalı:** mevcut sağlık kontrolü davranışı korunur (port 3000 uyarısı).
- **SSE kopması:** provider `running` durumdaki modül için yeniden bağlanmayı
  dener; yeniden bağlanınca `GET /recon/jobs` ile tampon senkronlanır, böylece
  kopma sırasında kaçan satırlar geri gelir.
- **Bozuk history JSON:** dosya atlanır, konsola uyarı, boş liste ile devam.
- **Uzlaştırma hatası:** yakalanır ve loglanır; sunucu açılışı engellenmez.
- **Koşu ortasında sunucu kapanması:** `running` slot bellekte olduğu için
  kaybolur; açılışta hiçbir slot `running` değildir. Tamamlanmış koşular
  history dosyalarından okunur.

## Test stratejisi

Backend (jest, mevcut altyapı) — TDD ile yazılır:

- `jobRegistry`: aynı modülde ikinci `start` → `MODULE_BUSY`; farklı modüller
  paralel `running` olabilir; ring buffer 500'de kırpar; `finish` sonrası
  `result` okunabilir.
- `historyStore`: modül dosyasına yazma/okuma; `module` verilmediğinde id
  önekinden çıkarım; 500 kayıt sınırı; modül bazlı temizleme.
- `reconcileHistory`: legacy `_history.json` doğru modüllere bölünür ve
  `_history.legacy.json` olarak yeniden adlandırılır; `_scans` içindeki karşılığı
  olmayan JSON'lar kayıt üretir; bozuk JSON açılışı düşürmez.
- Rotalar: `?module=` filtresi doğru liste döner; geçersiz modül `400`; meşgul
  modül `409`.

Testler geçici bir dizinde çalışır; `ASSASSIN_DATA_DIR` ortam değişkeni bu dizine
işaret ettirilir, böylece gerçek `Attack Surfaces` klasörüne dokunulmaz.

Frontend: test altyapısı yok. `npm run build` başarılı olmalı; ardından elle
doğrulama — iki modülü aynı anda başlat, sekmeler arasında geçiş yap, logların
karışmadığını ve kaybolmadığını doğrula; uygulamayı kapatıp aç, geçmişin
`_history/` dosyalarından geldiğini doğrula.

## Riskler

- **Global geçmiş sekmesinin kaldırılması** eski birleşik kayıtlara erişimi
  kesebilir. Azaltma: legacy migration kayıtları id önekine göre doğru modüle
  taşır ve `recon` ile `scan` sayfaları da kendi geçmiş sekmesini alır.
- **Ring buffer sınırı** çok uzun taramalarda en eski logları düşürür. Azaltma:
  kırpma işareti eklenir; tam çıktı zaten txt raporunda ve `_scans` JSON'unda
  durur.
- **`reconController.js` 487 satır** ve bu değişiklikle daha da büyüyecek.
  Azaltma: ortak koşu iskeleti (start → çalıştır → rapor yaz → history → finish)
  tek bir yardımcıya çıkarılır, böylece dört handler kısalır.
