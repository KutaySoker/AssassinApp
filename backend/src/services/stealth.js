// backend/src/services/stealth.js
// Stealth katmani: UA havuzu, dinamik header'lar (X-Forwarded-For dahil),
// jitter delay, token-bucket rate limiter, AdaptiveLimiter (AIMD),
// dynamic pool worker, ve CONNECTION POOLING factory'leri.

const http = require('http');
const https = require('https');

// --- 18 GERCEK USER AGENT ---
const USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:124.0) Gecko/20100101 Firefox/124.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.4; rv:124.0) Gecko/20100101 Firefox/124.0',
    'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:124.0) Gecko/20100101 Firefox/124.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:115.0) Gecko/20100101 Firefox/115.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36'
];

const ACCEPT_LANGUAGES = [
    'en-US,en;q=0.9', 'en-GB,en;q=0.9', 'tr-TR,tr;q=0.9,en;q=0.8',
    'en-US,en;q=0.9,tr;q=0.8', 'de-DE,de;q=0.9,en;q=0.8',
    'fr-FR,fr;q=0.9,en;q=0.8', 'en-US,en;q=0.5'
];

const ACCEPTS = [
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8'
];

const REFERERS = [null, null, 'https://www.google.com/', 'https://duckduckgo.com/', 'https://www.bing.com/'];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const randomBetween = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

/**
 * Random public-looking IP uretir. Bogon/private/reserved range'leri atlar.
 * WAF/Load Balancer'lari "her istek farkli client'tan" diye sasirtmak icin.
 */
const randomIP = () => {
    // Yaygin residential ISP range'lerinden taklit (US/EU)
    const validFirstOctets = [
        24, 50, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78,
        79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95,
        96, 97, 98, 99, 100, 101, 102, 103, 104, 108, 173, 174, 184, 199, 209
    ];
    const a = pick(validFirstOctets);
    const b = randomBetween(1, 254);
    const c = randomBetween(1, 254);
    const d = randomBetween(2, 253);
    return `${a}.${b}.${c}.${d}`;
};

/**
 * Header builder. Eger options.injectClientIP=true ise X-Forwarded-For,
 * X-Real-IP ve Client-IP header'lari random public IP ile enjekte edilir.
 */
const buildHeaders = (extra = {}, options = {}) => {
    const ua = pick(USER_AGENTS);
    const isMobile = /Mobile|Android|iPhone|iPad/.test(ua);
    const isFirefox = /Firefox/.test(ua);
    const referer = pick(REFERERS);
    const h = {
        'User-Agent': ua,
        'Accept': pick(ACCEPTS),
        'Accept-Language': pick(ACCEPT_LANGUAGES),
        'Accept-Encoding': 'gzip, deflate, br',
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache',
        'Upgrade-Insecure-Requests': '1'
    };
    if (!isFirefox) {
        h['Sec-Fetch-Site'] = referer ? 'cross-site' : 'none';
        h['Sec-Fetch-Mode'] = 'navigate';
        h['Sec-Fetch-User'] = '?1';
        h['Sec-Fetch-Dest'] = 'document';
    }
    if (isMobile) h['Sec-CH-UA-Mobile'] = '?1';
    if (referer) h['Referer'] = referer;

    // WAF-bypass: Random IP enjeksiyonu
    if (options.injectClientIP) {
        const ip = randomIP();
        // Bazi WAF'lar X-Forwarded-For'u zincir gibi okur (proxy chain),
        // bazi sadece ilk IP. Ikisini de hedefliyoruz.
        h['X-Forwarded-For'] = `${ip}, ${randomIP()}`;
        h['X-Real-IP']      = ip;
        h['X-Client-IP']    = ip;
        h['Client-IP']      = ip;
        h['CF-Connecting-IP'] = ip; // Cloudflare arkasindaysa
        h['True-Client-IP']   = ip; // Akamai
        h['X-Originating-IP'] = ip;
        h['X-Remote-IP']      = ip;
        h['X-Remote-Addr']    = ip;
        h['Forwarded']        = `for=${ip};proto=https`;
    }

    return { ...h, ...extra };
};

// --- BASIT TOKEN BUCKET ---
const createRateLimiter = (requestsPerSecond) => {
    if (!requestsPerSecond || requestsPerSecond <= 0) return { take: async () => {} };
    const intervalMs = 1000 / requestsPerSecond;
    let nextSlot = Date.now();
    return {
        take: () => new Promise(resolve => {
            const now = Date.now();
            const slot = Math.max(now, nextSlot);
            nextSlot = slot + intervalMs;
            const wait = slot - now;
            if (wait <= 0) resolve();
            else setTimeout(resolve, wait);
        })
    };
};

// --- PROFILER ---
const PROFILES = {
    fast:     { concurrency: 50, jitterMin: 0,    jitterMax: 0,    rps: 0,  portConcurrency: 200 },
    stealth:  { concurrency: 50, jitterMin: 50,   jitterMax: 250,  rps: 25, portConcurrency: 80  },
    paranoid: { concurrency: 5,  jitterMin: 600,  jitterMax: 2500, rps: 3,  portConcurrency: 20  }
};
const getProfile = (name) => PROFILES[name] || PROFILES.stealth;

// =====================================================================
// CONNECTION POOLING FACTORY (TCP keep-alive)
// =====================================================================
//
// Her istekte yeni TCP handshake yerine pool'dan socket re-use.
// SYN flood alarmi tetiklenmez, TIME_WAIT yigilmaz.
// Opsiyonel: lookup ile sabit IP'ye bagla (DNS bypass + VHost fuzzing icin kritik).
const buildAgents = ({ targetIP, maxSockets = 100, maxFreeSockets = 10 } = {}) => {
    const opts = {
        keepAlive: true,
        keepAliveMsecs: 1000,
        maxSockets,
        maxFreeSockets,
        timeout: 10000,
        scheduling: 'fifo'
    };
    if (targetIP) {
        // DNS bypass — her istek ayni IP'ye gider (host header degisik olsa bile)
        opts.lookup = (hostname, lookupOpts, cb) => cb(null, targetIP, 4);
    }
    return {
        httpAgent: new http.Agent(opts),
        httpsAgent: new https.Agent({ ...opts, rejectUnauthorized: false })
    };
};

// =====================================================================
// ADAPTIVE LIMITER (AIMD - TCP Reno tarzi)
// =====================================================================
class AdaptiveLimiter {
    constructor(opts = {}) {
        this.maxRps = opts.maxRps || 18;
        this.minRps = opts.minRps || 0.5;
        this.startRps = opts.startRps || this.maxRps;
        this.currentRps = this.startRps;

        this.maxConcurrency = opts.maxConcurrency || 20;
        this.minConcurrency = opts.minConcurrency || 1;
        this.startConcurrency = opts.startConcurrency || this.maxConcurrency;
        this.currentConcurrency = this.startConcurrency;

        this.responseTimes = [];
        this.windowSize = opts.windowSize || 30;
        this.successCount = 0;
        this.errorCount = 0;
        this.consecutiveErrors = 0;
        this.consecutiveSuccess = 0;
        this.baselineRT = null;
        this.cooldownUntil = 0;
        this.nextSlot = Date.now();
        this.onEvent = opts.onEvent || (() => {});
        this.disabled = opts.disabled || false;
    }

    async take() {
        if (this.disabled) return;
        const now = Date.now();
        if (now < this.cooldownUntil) await sleep(this.cooldownUntil - now);
        if (this.currentRps <= 0) return;
        const intervalMs = 1000 / this.currentRps;
        const slot = Math.max(Date.now(), this.nextSlot);
        this.nextSlot = slot + intervalMs;
        const wait = slot - Date.now();
        if (wait > 0) await sleep(wait);
    }

    recordSuccess(responseTimeMs) {
        if (this.disabled) return;
        this.successCount++;
        this.consecutiveSuccess++;
        this.consecutiveErrors = 0;
        this.responseTimes.push(responseTimeMs);
        if (this.responseTimes.length > this.windowSize) this.responseTimes.shift();

        if (this.baselineRT === null && this.successCount === 10) {
            this.baselineRT = this.avgRT();
            this.onEvent({ type: 'baseline', msg: `[ADAPTIVE] Baseline RT: ${this.baselineRT.toFixed(0)}ms` });
        }
        if (this.baselineRT && this.responseTimes.length >= 10) {
            const avg = this.avgRT();
            if (avg > this.baselineRT * 1.5) {
                this.decrease(`yavaslama (avgRT=${avg.toFixed(0)}ms vs baseline=${this.baselineRT.toFixed(0)}ms)`);
                return;
            }
        }
        if (this.consecutiveSuccess >= 50) {
            this.increase();
            this.consecutiveSuccess = 0;
        }
    }

    recordError(type, statusCode) {
        if (this.disabled) return;
        this.errorCount++;
        this.consecutiveErrors++;
        this.consecutiveSuccess = 0;

        if (type === 'WAF' || statusCode === 429 || statusCode === 503) {
            const cool = 15000;
            this.cooldownUntil = Date.now() + cool;
            const oldRps = this.currentRps;
            const oldCon = this.currentConcurrency;
            this.currentRps = Math.max(this.minRps, this.currentRps / 2);
            this.currentConcurrency = Math.max(this.minConcurrency, Math.floor(this.currentConcurrency / 2));
            this.onEvent({ type: 'waf', msg: `[ADAPTIVE] WAF/rate-limit (${statusCode || type})! 15s cool-off + rate ${oldRps.toFixed(1)}->${this.currentRps.toFixed(1)} con ${oldCon}->${this.currentConcurrency}` });
            return;
        }
        if (this.consecutiveErrors >= 5) {
            this.decrease(`${this.consecutiveErrors} ardisik ${type}`);
            this.consecutiveErrors = 0;
        }
    }

    decrease(reason) {
        const oldRps = this.currentRps;
        const oldCon = this.currentConcurrency;
        this.currentRps = Math.max(this.minRps, this.currentRps / 1.5);
        this.currentConcurrency = Math.max(this.minConcurrency, this.currentConcurrency - 2);
        if (oldRps !== this.currentRps || oldCon !== this.currentConcurrency) {
            this.onEvent({ type: 'down', msg: `[ADAPTIVE] YAVASLA: rate ${oldRps.toFixed(1)}->${this.currentRps.toFixed(1)} con ${oldCon}->${this.currentConcurrency} (${reason})` });
        }
    }

    increase() {
        if (this.currentRps >= this.maxRps && this.currentConcurrency >= this.maxConcurrency) return;
        const oldRps = this.currentRps;
        const oldCon = this.currentConcurrency;
        this.currentRps = Math.min(this.maxRps, this.currentRps + 1);
        this.currentConcurrency = Math.min(this.maxConcurrency, this.currentConcurrency + 1);
        this.onEvent({ type: 'up', msg: `[ADAPTIVE] HIZLAN: rate ${oldRps.toFixed(1)}->${this.currentRps.toFixed(1)} con ${oldCon}->${this.currentConcurrency}` });
    }

    avgRT() {
        if (!this.responseTimes.length) return 0;
        return this.responseTimes.reduce((a, b) => a + b, 0) / this.responseTimes.length;
    }
    getConcurrency() { return this.currentConcurrency; }
    getStatus() {
        return {
            rps: this.currentRps,
            concurrency: this.currentConcurrency,
            success: this.successCount,
            errors: this.errorCount,
            avgRT: this.avgRT(),
            baselineRT: this.baselineRT,
            cooldownMs: Math.max(0, this.cooldownUntil - Date.now())
        };
    }
}

// =====================================================================
// DYNAMIC POOL WORKER
// =====================================================================
async function runWithDynamicPool(items, getMaxConcurrency, worker) {
    const queue = items.slice();
    const active = new Set();
    const spawn = () => {
        if (queue.length === 0) return;
        const item = queue.shift();
        const p = (async () => { try { await worker(item); } catch {} })();
        active.add(p);
        p.finally(() => active.delete(p));
    };
    while (queue.length > 0 || active.size > 0) {
        const target = Math.max(1, getMaxConcurrency());
        while (active.size < target && queue.length > 0) spawn();
        if (active.size > 0) await Promise.race(active);
    }
}

module.exports = {
    USER_AGENTS, buildHeaders, randomIP,
    createRateLimiter, sleep, randomBetween,
    getProfile, PROFILES,
    AdaptiveLimiter, runWithDynamicPool,
    buildAgents
};
