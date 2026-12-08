// backend/src/services/dnsResolver.js
// 8 farkli global DNS sunucusu uzerinden RANDOM secim yaparak
// rate-limit / ban yemeden DNS sorgusu yapar.
//
// Node.js'in dns/promises modulu Resolver objesi alir; biz random olarak
// 8'inden birini secip query'i ona yolluyoruz. Sistem resolver'ini bypass
// etmis oluyoruz.

const { Resolver } = require('dns').promises;

// Google + Cloudflare + Quad9 + OpenDNS (8 sunucu)
const BACKUP_RESOLVERS = [
    '8.8.8.8',          // Google
    '8.8.4.4',          // Google
    '1.1.1.1',          // Cloudflare
    '1.0.0.1',          // Cloudflare
    '9.9.9.9',          // Quad9
    '149.112.112.112',  // Quad9
    '208.67.222.222',   // OpenDNS
    '208.67.220.220'    // OpenDNS
];

// Onceden insa edilmis Resolver havuzu (her cagrida yeni instance acmamak icin)
const POOL = BACKUP_RESOLVERS.map(ip => {
    const r = new Resolver({ timeout: 4000, tries: 1 });
    r.setServers([ip]);
    return { ip, resolver: r };
});

const pickRandom = () => POOL[Math.floor(Math.random() * POOL.length)];

/**
 * Verilen hostname icin IPv4 (A) cozumlemesi yapar.
 * Hata olursa "type" alaninda { 'NOTFOUND', 'TIMEOUT', 'OTHER' } doner.
 */
const resolveA = async (hostname) => {
    const { ip, resolver } = pickRandom();
    try {
        const ips = await resolver.resolve4(hostname);
        if (ips && ips.length > 0) {
            return { ok: true, ips, viaResolver: ip };
        }
        return { ok: false, type: 'NOTFOUND', viaResolver: ip };
    } catch (err) {
        const code = err && err.code;
        let type = 'OTHER';
        if (code === 'ENOTFOUND' || code === 'ENODATA') type = 'NOTFOUND';
        else if (code === 'ETIMEOUT' || code === 'ECONNREFUSED') type = 'TIMEOUT';
        return { ok: false, type, code, viaResolver: ip };
    }
};

module.exports = {
    BACKUP_RESOLVERS,
    resolveA
};
