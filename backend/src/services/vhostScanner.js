// backend/src/services/vhostScanner.js
// PRODUCTION-READY VHOST FUZZER
//
// 4 KURAL:
//   1) TCP Connection Pooling (keepAlive, maxSockets, maxFreeSockets)
//   2) Concurrency Limit + Jitter (50-250ms random)
//   3) Header Rotasyonu (UA + X-Forwarded-For + Client-IP enjeksiyonu)
//   4) Auto-Calibration (3 random fake VHost ile baseline; status + length + word count)
//
// Ek: Adaptive throttling (AIMD) ile WAF tetiklenince otomatik yavaslama.

const dnsPromises = require('dns').promises;
const axios = require('axios');
const crypto = require('crypto');
const { WORDLIST_PATH } = require('../config/paths');
const {
    buildHeaders, sleep, randomBetween, getProfile,
    AdaptiveLimiter, runWithDynamicPool, buildAgents
} = require('./stealth');

const DEFAULT_TIMEOUT = 10000;
const RANDOM_HOST = () =>
    crypto.randomBytes(6).toString('hex') + '-' +
    Math.random().toString(36).substring(2, 8);

// --- HELPER'LAR ---

const fs = require('fs');
const readWordlistArray = () => {
    try {
        const raw = fs.readFileSync(WORDLIST_PATH, 'utf8');
        return raw.split(/\r?\n/).map(w => w.trim()).filter(Boolean);
    } catch { return []; }
};

const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};

const bodyAsString = (data) =>
    typeof data === 'string' ? data : (data ? JSON.stringify(data) : '');

const wordCount = (str) => {
    if (!str) return 0;
    return str.split(/\s+/).filter(Boolean).length;
};

// =====================================================================
// AUTO-CALIBRATION (Kural 4)
// =====================================================================
//
// 3 random fake VHost gonderir, sunucunun "catch-all" davranisini olcer.
// Geri donen baseline { status, length, wordCount, bodyHash } olarak tutulur.
// Tutarli baseline = sunucu catch-all yapiyor (404 yerine ana sayfa servisi)
// Tutarsiz baseline = catch-all yok, gercek 404'lar geliyor demek.
const calibrateBaseline = async ({ baseDomain, httpsAgent, httpAgent, protocol, onProgress }) => {
    const fakes = [
        `${RANDOM_HOST()}-${Date.now()}`,
        `nonexistent-${RANDOM_HOST()}`,
        `${RANDOM_HOST()}-doesnt-exist`
    ];

    onProgress({ status: 'info', message: `[CALIBRATE] 3 fake VHost ile baseline cekiliyor...` });

    const samples = [];
    for (const fakeName of fakes) {
        const fakeHost = `${fakeName}.${baseDomain}`;
        try {
            const startedAt = Date.now();
            const res = await axios.get(`${protocol}${baseDomain}`, {
                timeout: DEFAULT_TIMEOUT,
                httpsAgent, httpAgent,
                validateStatus: () => true,
                maxRedirects: 0,
                headers: buildHeaders({ Host: fakeHost }, { injectClientIP: true })
            });
            const body = bodyAsString(res.data);
            const length = res.headers['content-length'] != null
                ? Number(res.headers['content-length'])
                : Buffer.byteLength(body);
            samples.push({
                status: res.status,
                length,
                wordCount: wordCount(body),
                bodyHash: crypto.createHash('md5').update(body.substring(0, 4096)).digest('hex'),
                rt: Date.now() - startedAt
            });
        } catch (e) {
            // Fake'lerden biri timeout vs. olabilir; digerlerinden devam
            onProgress({ status: 'info', message: `[CALIBRATE] Fake host hatasi (${e.code || e.message}), devam` });
        }
        // Calibration arasi kucuk gecikme — sirala atmamak icin
        await sleep(randomBetween(120, 280));
    }

    if (samples.length === 0) {
        onProgress({ status: 'info', message: `[CALIBRATE] Hicbir baseline ornegi alinamadi.` });
        return null;
    }

    // Tutarlilik kontrolu — 3 sample'in status/length'leri ayni mi?
    const allSameStatus = samples.every(s => s.status === samples[0].status);
    const lengths = samples.map(s => s.length);
    const minLen = Math.min(...lengths);
    const maxLen = Math.max(...lengths);
    const lengthSpread = maxLen - minLen;
    const lengthTolerance = Math.max(50, Math.round(samples[0].length * 0.05)); // %5 veya 50 byte

    const wordCounts = samples.map(s => s.wordCount);
    const wcSpread = Math.max(...wordCounts) - Math.min(...wordCounts);

    const isCatchAll = allSameStatus && lengthSpread <= lengthTolerance && wcSpread <= 5;

    const baseline = {
        status: samples[0].status,
        length: Math.round(samples.reduce((a, b) => a + b.length, 0) / samples.length),
        wordCount: Math.round(samples.reduce((a, b) => a + b.wordCount, 0) / samples.length),
        bodyHash: samples[0].bodyHash,
        lengthTolerance,
        isCatchAll,
        sampleCount: samples.length
    };

    onProgress({
        status: 'info',
        message: `[CALIBRATE] Baseline: HTTP ${baseline.status} | length=${baseline.length}±${lengthTolerance} | words=${baseline.wordCount} | catch-all=${isCatchAll ? 'EVET' : 'HAYIR'}`
    });

    return baseline;
};

/**
 * Cevap baseline ile eslesirse "catch-all/false-positive" sayar -> true doner.
 */
const matchesBaseline = (res, body, baseline) => {
    if (!baseline) return false;
    if (res.status !== baseline.status) return false;

    const len = res.headers['content-length'] != null
        ? Number(res.headers['content-length'])
        : Buffer.byteLength(body);
    if (Math.abs(len - baseline.length) > baseline.lengthTolerance) return false;

    const wc = wordCount(body);
    if (Math.abs(wc - baseline.wordCount) > 5) return false;

    return true;
};

// =====================================================================
// PROTOKOL TESPITI
// =====================================================================
const detectProtocol = async ({ baseDomain, httpsAgent, httpAgent }) => {
    for (const proto of ['https://', 'http://']) {
        try {
            const res = await axios.get(`${proto}${baseDomain}`, {
                timeout: 6000,
                httpsAgent, httpAgent,
                validateStatus: () => true,
                maxRedirects: 0,
                headers: buildHeaders({}, { injectClientIP: true })
            });
            if (res.status > 0) return proto;
        } catch {}
    }
    return null;
};

// =====================================================================
// PRODUCTION-READY runVHostFuzzer
// =====================================================================
//
// @param {string} targetIP        Hedef IP (opsiyonel — yoksa DNS resolve edilir)
// @param {string} baseDomain      Ana domain (orn: example.com)
// @param {string[]} wordlistArray VHost denenecek kelime listesi
// @param {object} options
//   @param {string}  [options.profile]      'fast' | 'stealth' | 'paranoid'
//   @param {number}  [options.maxSockets]   Default 100
//   @param {number}  [options.timeoutMs]    Default 10000
//   @param {(d:object)=>void} [options.onProgress]
// @returns {Promise<Array>} Bulunan gercek VHost'lar
const runVHostFuzzer = async (targetIP, baseDomain, wordlistArray, options = {}) => {
    const {
        profile: profileName = 'stealth',
        maxSockets = 100,
        maxFreeSockets = 10,
        timeoutMs = DEFAULT_TIMEOUT,
        onProgress = () => {}
    } = options;

    if (!baseDomain || typeof baseDomain !== 'string') {
        throw new Error('runVHostFuzzer: baseDomain zorunlu.');
    }
    if (!Array.isArray(wordlistArray) || wordlistArray.length === 0) {
        onProgress({ status: 'info', message: '[VHOST] wordlistArray bos, atlaniyor.' });
        return [];
    }

    const profile = getProfile(profileName);

    // --- Kural 1: DNS resolve (gerekirse) ---
    let resolvedIP = targetIP;
    if (!resolvedIP) {
        try {
            const ips = await dnsPromises.resolve4(baseDomain);
            if (ips && ips.length > 0) resolvedIP = ips[0];
        } catch (e) {
            onProgress({ status: 'info', message: `[VHOST] DNS resolve hatasi (${baseDomain}): ${e.code || e.message}` });
            // resolvedIP yoksa lookup default akisa duser
        }
    }

    // --- Kural 1: TCP Connection Pooling (keep-alive) ---
    const { httpAgent, httpsAgent } = buildAgents({
        targetIP: resolvedIP,
        maxSockets,
        maxFreeSockets
    });

    onProgress({
        status: 'info',
        message: `[VHOST] ${baseDomain} (IP=${resolvedIP || 'auto'}) | profil=${profileName} | maxSockets=${maxSockets} | keep-alive=ACIK`
    });

    // Protokol
    const protocol = await detectProtocol({ baseDomain, httpsAgent, httpAgent });
    if (!protocol) {
        onProgress({ status: 'info', message: `[VHOST] ${baseDomain} cevap vermiyor, atlaniyor.` });
        try { httpAgent.destroy(); httpsAgent.destroy(); } catch {}
        return [];
    }
    onProgress({ status: 'info', message: `[VHOST] Protokol: ${protocol}` });

    // --- Kural 4: Auto-Calibration ---
    const baseline = await calibrateBaseline({
        baseDomain, httpsAgent, httpAgent, protocol, onProgress
    });
    if (!baseline) {
        onProgress({ status: 'info', message: `[VHOST] Baseline alinamadi, ${baseDomain} atlaniyor.` });
        try { httpAgent.destroy(); httpsAgent.destroy(); } catch {}
        return [];
    }

    // --- Adaptive limiter ---
    const limiter = new AdaptiveLimiter({
        maxRps: profile.rps || 25,
        minRps: 0.5,
        startRps: profile.rps || 25,
        maxConcurrency: profile.concurrency,
        minConcurrency: 1,
        startConcurrency: profile.concurrency,
        disabled: profileName === 'fast',
        onEvent: (e) => onProgress({ status: 'info', message: e.msg })
    });

    // Wordlist'i shuffle (predictable pattern kirilsin)
    const words = shuffle(wordlistArray);

    onProgress({
        status: 'info',
        message: `[VHOST] ${words.length} kelime fuzzing | adaptive=ACIK | jitter=50-250ms`
    });

    const findings = [];
    let processed = 0;
    let lastEmit = 0;
    let circuitBroken = false;

    // --- Worker (Kural 2 + Kural 3) ---
    const worker = async (word) => {
        if (circuitBroken) return;

        // Adaptive rate limit slot
        await limiter.take();

        // --- Kural 2: Jitter (50-250ms zorunlu, profile farkliysa onu kullan) ---
        const jMin = Math.max(50, profile.jitterMin || 50);
        const jMax = Math.max(jMin + 1, profile.jitterMax || 250);
        await sleep(randomBetween(jMin, jMax));

        if (circuitBroken) return;

        const vhostName = `${word}.${baseDomain}`;
        const url = `${protocol}${baseDomain}`;
        const startedAt = Date.now();

        try {
            // --- Kural 3: Header rotasyonu + IP enjeksiyonu ---
            const headers = buildHeaders(
                { Host: vhostName },
                { injectClientIP: true }
            );

            const res = await axios.get(url, {
                timeout: timeoutMs,
                httpsAgent, httpAgent,
                validateStatus: () => true,
                maxRedirects: 0,
                headers
            });

            const rt = Date.now() - startedAt;
            const body = bodyAsString(res.data);

            // WAF / rate-limit detection
            if (res.status === 429 || res.status === 503) {
                limiter.recordError('WAF', res.status);
                if (limiter.consecutiveErrors >= 8) {
                    circuitBroken = true;
                    onProgress({ status: 'info', message: `[VHOST] CIRCUIT BREAK — ${baseDomain} cok WAF cevabi (${res.status}).` });
                }
                return;
            }
            if (res.status === 403) {
                limiter.recordError('WAF', 403);
            } else {
                limiter.recordSuccess(rt);
            }

            // --- Kural 4: Baseline filter (catch-all = false positive) ---
            if (matchesBaseline(res, body, baseline)) {
                return; // sessizce coplenir
            }

            // 404'leri de eleyelim
            if (res.status === 404) return;

            // Gercek VHost match!
            const length = res.headers['content-length'] != null
                ? Number(res.headers['content-length'])
                : Buffer.byteLength(body);
            const finding = {
                vhost: word,
                baseDomain,
                fullHost: vhostName,
                status: res.status,
                length,
                wordCount: wordCount(body),
                server: res.headers['server'] || '',
                ip: resolvedIP || null
            };
            findings.push(finding);
            onProgress({
                status: 'found',
                data: {
                    url: `${protocol}${vhostName}`,
                    httpStatus: res.status,
                    vhost: true,
                    length
                }
            });

        } catch (e) {
            // --- Hata yonetimi (timeout / reset / DNS / network) ---
            const code = e && e.code ? e.code : '';
            let errType = 'OTHER';
            if (code === 'ECONNRESET' || code === 'EPIPE') errType = 'RESET';
            else if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') errType = 'TIMEOUT';
            else if (code === 'ENETUNREACH' || code === 'EHOSTUNREACH') errType = 'NET';
            else if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') errType = 'DNS';

            limiter.recordError(errType);

            if (limiter.consecutiveErrors >= 30) {
                circuitBroken = true;
                onProgress({ status: 'info', message: `[VHOST] CIRCUIT BREAK — ${baseDomain} icin agir hata akini (${errType}).` });
            }
        }

        processed++;
        if (processed - lastEmit >= 100) {
            lastEmit = processed;
            const s = limiter.getStatus();
            onProgress({
                status: 'info',
                message: `[VHOST] ${baseDomain} ${processed}/${words.length} | match=${findings.length} | rps=${s.rps.toFixed(1)} con=${s.concurrency} avgRT=${s.avgRT.toFixed(0)}ms err=${s.errors}`
            });
        }
    };

    try {
        // Kural 2: dynamic pool — concurrency limit (profile.concurrency)
        await runWithDynamicPool(words, () => limiter.getConcurrency(), worker);
    } finally {
        // TIME_WAIT yigilmamasi icin agent'lari kapat
        try { httpAgent.destroy(); httpsAgent.destroy(); } catch {}
    }

    const finalStatus = limiter.getStatus();
    onProgress({
        status: 'info',
        message: circuitBroken
            ? `[VHOST] ${baseDomain} ERKEN DURDU. ${findings.length} match | ${finalStatus.errors} hata`
            : `[VHOST] ${baseDomain} TAMAM. ${findings.length} gercek VHost | ${finalStatus.success} basarili | ${finalStatus.errors} hata | son rps=${finalStatus.rps.toFixed(1)}`
    });

    return findings;
};

// =====================================================================
// GERI UYUMLULUK — runVhostScan(domain, options)
// =====================================================================
//
// reconController su sinyaturu cagiriyordu; degistirmemek icin
// ic kisim runVHostFuzzer'a yonlendirildi.
const runVhostScan = async (baseDomain, options = {}) => {
    const { maxWords = 2000 } = options;
    const wordlistArray = readWordlistArray().slice(0, maxWords);
    return runVHostFuzzer(null, baseDomain, wordlistArray, options);
};

module.exports = {
    runVHostFuzzer,
    runVhostScan,        // backward-compat
    calibrateBaseline,   // test/debug icin
    matchesBaseline      // test/debug icin
};
