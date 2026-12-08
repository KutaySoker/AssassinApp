// backend/src/services/osint.js
// 8 SILINDIR PASIF OSINT MOTORU + HTTP PROBE.
// reconController'dan cikarildi ki hem birlesik recon hem de yeni
// "alt alan" modulu ayni kopyayi paylassin.

const axios = require('axios');
const https = require('https');
const { buildHeaders, sleep, randomBetween, getProfile, createRateLimiter } = require('./stealth');

const httpsAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: false });

// OSINT istekleri (crt.sh vs.) icin sabit UA — bunlar public API, "Mozilla" yeterli.
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Connection': 'close'
};
const TIMEOUT = 15000;
const TARGET_STATUS_CODES = [200, 301, 302, 307, 308, 401, 403, 500];

const cleanSub = (sub) => sub ? sub.toLowerCase().trim().replace(/\.$/, '').replace(/^\*\./, '') : '';
const noop = () => {};

// --- 8 SILINDIR OSINT MOTORU ---
const fetchCrtSh = async (domain, emit = noop) => {
    try {
        emit({ status: 'info', message: `[OSINT] crt.sh -> ${domain}` });
        const { data } = await axios.get(`https://crt.sh/?q=${domain}&output=json`, { headers: HEADERS, timeout: 20000 });
        if (!Array.isArray(data)) return [];
        return data.map(d => d.name_value.split('\n')).flat().map(cleanSub).filter(Boolean);
    } catch (e) { return []; }
};
const fetchHackerTarget = async (domain, emit = noop) => {
    try {
        emit({ status: 'info', message: `[OSINT] HackerTarget -> ${domain}` });
        const { data } = await axios.get(`https://api.hackertarget.com/hostsearch/?q=${domain}`, { headers: HEADERS, timeout: TIMEOUT });
        if (!data || data.includes('error')) return [];
        return data.split('\n').map(line => cleanSub(line.split(',')[0])).filter(Boolean);
    } catch (e) { return []; }
};
const fetchAlienVault = async (domain, emit = noop) => {
    try {
        emit({ status: 'info', message: `[OSINT] AlienVault -> ${domain}` });
        const { data } = await axios.get(`https://otx.alienvault.com/api/v1/indicators/domain/${domain}/passive_dns`, { headers: HEADERS, timeout: TIMEOUT });
        if (!data || !data.passive_dns) return [];
        return data.passive_dns.map(entry => cleanSub(entry.hostname));
    } catch (e) { return []; }
};
const fetchCertSpotter = async (domain, emit = noop) => {
    try {
        emit({ status: 'info', message: `[OSINT] CertSpotter -> ${domain}` });
        const { data } = await axios.get(`https://api.certspotter.com/v1/issuances?domain=${domain}&include_subdomains=true&expand=dns_names`, { headers: HEADERS, timeout: TIMEOUT });
        if (!Array.isArray(data)) return [];
        return data.map(entry => entry.dns_names).flat().map(cleanSub).filter(Boolean);
    } catch (e) { return []; }
};
const fetchAnubis = async (domain, emit = noop) => {
    try {
        emit({ status: 'info', message: `[OSINT] Anubis -> ${domain}` });
        const { data } = await axios.get(`https://jonlu.ca/anubis/subdomains/${domain}`, { headers: HEADERS, timeout: TIMEOUT });
        if (!Array.isArray(data)) return [];
        return data.map(cleanSub);
    } catch (e) { return []; }
};
const fetchWayback = async (domain, emit = noop) => {
    try {
        emit({ status: 'info', message: `[OSINT] Wayback -> ${domain}` });
        const { data } = await axios.get('http://web.archive.org/cdx/search/cdx', {
            params: { url: `*.${domain}/*`, output: 'json', collapse: 'urlkey' },
            headers: HEADERS, timeout: 20000
        });
        if (!data || !Array.isArray(data) || data.length <= 1) return [];
        const subs = new Set();
        data.slice(1).forEach(row => {
            try {
                const originalUrl = row[2];
                if (originalUrl) {
                    const hostname = new URL(originalUrl).hostname;
                    if (hostname.endsWith(domain)) subs.add(cleanSub(hostname));
                }
            } catch (err) { }
        });
        return Array.from(subs);
    } catch (e) { return []; }
};
const fetchUrlScan = async (domain, emit = noop) => {
    try {
        emit({ status: 'info', message: `[OSINT] URLScan -> ${domain}` });
        const { data } = await axios.get(`https://urlscan.io/api/v1/search/?q=domain:${domain}`, { timeout: TIMEOUT });
        if (!data || !data.results) return [];
        return data.results.map(r => cleanSub(r.page.domain));
    } catch (e) { return []; }
};
const fetchThreatMiner = async (domain, emit = noop) => {
    try {
        emit({ status: 'info', message: `[OSINT] ThreatMiner -> ${domain}` });
        const { data } = await axios.get(`https://api.threatminer.org/v2/domain.php?q=${domain}&rt=5`, { timeout: TIMEOUT });
        if (!data || !data.results) return [];
        return data.results.map(sub => cleanSub(sub));
    } catch (e) { return []; }
};

/**
 * Tum OSINT kaynaklarini paralel calistirir; domain'e ait benzersiz
 * (wildcard'siz) subdomain listesi doner (domain'in kendisi dahil).
 */
const gatherOsint = async (domain, emit = noop) => {
    const osintResults = await Promise.allSettled([
        fetchCrtSh(domain, emit), fetchHackerTarget(domain, emit), fetchAlienVault(domain, emit),
        fetchCertSpotter(domain, emit), fetchAnubis(domain, emit), fetchWayback(domain, emit),
        fetchUrlScan(domain, emit), fetchThreatMiner(domain, emit)
    ]);

    let allSubs = [];
    osintResults.forEach(r => { if (r.status === 'fulfilled') allSubs = allSubs.concat(r.value); });

    return [...new Set([domain, ...allSubs])]
        .filter(sub => sub.endsWith(domain) && !sub.includes('*'));
};

// --- HTTP PROBE (stealth) ---
const probeDomain = async (domain, profile, limiter, emit = noop) => {
    const protocols = ['https://', 'http://'];
    for (const protocol of protocols) {
        try {
            await limiter.take();
            if (profile.jitterMax > 0) {
                await sleep(randomBetween(profile.jitterMin, profile.jitterMax));
            }
            const targetUrl = `${protocol}${domain}`;
            const res = await axios.get(targetUrl, {
                timeout: 8000, httpsAgent,
                validateStatus: () => true,
                maxRedirects: 0,
                headers: buildHeaders()
            });
            if (protocol === 'http://' && (res.status === 301 || res.status === 302) && res.headers.location?.startsWith(`https://${domain}`)) {
                continue;
            }
            if (TARGET_STATUS_CODES.includes(res.status)) {
                emit({ status: 'found', data: { url: targetUrl, httpStatus: res.status } });
                return { url: targetUrl, status: res.status, server: res.headers['server'] || 'Bilinmiyor' };
            }
        } catch (e) { continue; }
    }
    return null;
};

const probeAllHosts = async (subdomains, profileName = 'stealth', emit = noop) => {
    const profile = getProfile(profileName);
    const limiter = createRateLimiter(profile.rps);
    const out = [];
    for (let i = 0; i < subdomains.length; i += profile.concurrency) {
        const slice = subdomains.slice(i, i + profile.concurrency);
        const results = await Promise.all(slice.map(s => probeDomain(s, profile, limiter, emit)));
        results.forEach(r => { if (r) out.push(r); });
    }
    return out;
};

module.exports = {
    gatherOsint,
    probeAllHosts,
    cleanSub,
    TARGET_STATUS_CODES
};
