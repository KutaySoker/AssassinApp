// backend/src/services/activeRecon.js
// SAF NODE.JS DNS BRUTE-FORCE + PERMUTASYON MOTORU
// (Go engine artik kullanilmiyor — her sey JS uzerinde donuyor)
//
// Mimari:
//   1. generateTargets()     -> Akilli permutasyon fabrikasi
//   2. chunkLimited runner   -> 100'erli paketler halinde DNS sorgusu
//   3. dnsResolver (8 yedek) -> Random secim ile rate-limit atlatma
//   4. onProgress (SSE)      -> Bulduklarini canli yayin

const fs = require('fs');
const path = require('path');
const { resolveA } = require('./dnsResolver');
const { WORDLIST_PATH } = require('../config/paths');

// Permutasyon icin kullanilacak kritik anahtar kelimeler (orijinal 11 + yaygin)
const CRITICAL_KEYWORDS = [
    'dev', 'api', 'test', 'staging', 'stg', 'admin', 'console',
    'v1', 'v2', 'beta', 'internal'
];

/**
 * Pasif OSINT'ten gelen subdomain'lerden permute edilmis hedef listesi uretir.
 * Orijinal kodun "generateTargets" fonksiyonu — tireli, noktali, tiresiz tum varyantlar.
 */
const generateTargets = (domain, passiveSubs) => {
    const targets = new Set();

    // Pasif sonuclar dogrudan dahil
    passiveSubs.forEach(s => { if (s) targets.add(s.toLowerCase()); });

    // 1) Wordlist + domain dogrudan kombinasyonu (subfinder'in active modu)
    const wordlistTargets = readWordlistChunk();
    wordlistTargets.forEach(w => {
        if (!w) return;
        targets.add(`${w}.${domain}`);
    });

    // 2) Permutasyon: passive prefix + critical keyword
    const suffix = `.${domain}`;
    passiveSubs.forEach(sub => {
        if (!sub || !sub.endsWith(suffix)) return;
        const prefix = sub.substring(0, sub.length - suffix.length);
        if (!prefix || prefix.includes('*')) return;

        CRITICAL_KEYWORDS.forEach(kw => {
            // tireli: storage-dev / dev-storage
            targets.add(`${prefix}-${kw}.${domain}`);
            targets.add(`${kw}-${prefix}.${domain}`);
            // noktali: dev.storage
            targets.add(`${kw}.${prefix}.${domain}`);
            targets.add(`${prefix}.${kw}.${domain}`);
            // tiresiz (en tehlikelisi): storagedev / devstorage
            targets.add(`${prefix}${kw}.${domain}`);
            targets.add(`${kw}${prefix}.${domain}`);
        });
    });

    return Array.from(targets);
};

let _cachedWords = null;
const readWordlistChunk = () => {
    if (_cachedWords) return _cachedWords;
    try {
        if (!fs.existsSync(WORDLIST_PATH)) {
            console.warn(`[activeRecon] Wordlist bulunamadi: ${WORDLIST_PATH}`);
            _cachedWords = [];
            return _cachedWords;
        }
        const raw = fs.readFileSync(WORDLIST_PATH, 'utf8');
        _cachedWords = raw.split(/\r?\n/).map(w => w.trim()).filter(Boolean);
        return _cachedWords;
    } catch (e) {
        console.error('[activeRecon] wordlist okunamadi:', e.message);
        _cachedWords = [];
        return _cachedWords;
    }
};

/**
 * Iterable'i N'erli paketler halinde calistirir.
 * Promise.all ile tum hepsini ayni anda firlatmak yerine "chunk" yontemi.
 */
const runInChunks = async (items, chunkSize, worker) => {
    let i = 0;
    while (i < items.length) {
        const slice = items.slice(i, i + chunkSize);
        await Promise.all(slice.map(worker));
        i += chunkSize;
    }
};

/**
 * Active recon (pure JS DNS bruteforce + permutasyon).
 *
 * @param {string} domain
 * @param {string[]} passiveResults  OSINT'ten gelen alt alanlar
 * @param {(data:object)=>void} onProgress
 * @returns {Promise<{hosts:Array,errorStats:object,total:number}>}
 */
const runActiveRecon = async (domain, passiveResults, onProgress = () => {}) => {
    const concurrencyLimit = 100;

    onProgress({
        status: 'info',
        message: `[ACTIVE] Permutasyon fabrikasi calisiyor (hedef: ${domain})...`
    });

    const targets = generateTargets(domain, passiveResults);

    onProgress({
        status: 'info',
        message: `[ACTIVE] ${targets.length} benzersiz hedef uretildi. ${concurrencyLimit}'erli paketler halinde DNS taramasi...`
    });

    const hosts = [];
    const seen = new Set();
    const errorStats = { NOTFOUND: 0, TIMEOUT: 0, OTHER: 0, ok: 0 };
    let processed = 0;
    let lastProgressEmit = 0;

    const worker = async (target) => {
        const result = await resolveA(target);
        processed++;

        if (result.ok) {
            errorStats.ok++;
            if (!seen.has(target)) {
                seen.add(target);
                const host = { subdomain: target, ips: result.ips };
                hosts.push(host);
                // Canli bildirim (her bulunan icin aninda)
                onProgress({ status: 'found', data: host });
            }
        } else {
            errorStats[result.type] = (errorStats[result.type] || 0) + 1;
        }

        // Heartbeat (her 250 sorguda bir ilerleme bildirimi)
        if (processed - lastProgressEmit >= 250) {
            lastProgressEmit = processed;
            onProgress({
                status: 'info',
                message: `[ACTIVE] ${processed}/${targets.length} | bulundu=${hosts.length} | timeout=${errorStats.TIMEOUT}`
            });
        }
    };

    await runInChunks(targets, concurrencyLimit, worker);

    onProgress({
        status: 'info',
        message: `[ACTIVE] Tamamlandi. Bulunan: ${hosts.length} / Taranan: ${targets.length}`
    });

    return { hosts, errorStats, total: targets.length };
};

module.exports = {
    runActiveRecon,
    generateTargets,
    CRITICAL_KEYWORDS
};
