// backend/src/services/reportWriter.js
// "Attack Surfaces" klasörüne TXT raporu yazar.
// Tüm subdomain / vhost / port sonuçları alt alta listelenir;
// başka tool'larda kolayca tüketilebilsin diye sade format kullanılmıştır.

const fs = require('fs');
const path = require('path');
const { buildUniqueReportPath } = require('../config/paths');

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) =>
    `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

const HR = '='.repeat(70);
const SEP = '-'.repeat(70);

/**
 * Saldırı yüzeyi raporunu txt olarak kaydeder.
 *
 * @param {object} data
 * @param {string} data.fileName    Kullanıcının verdiği dosya adı (uzantısız ya da .txt'li)
 * @param {string[]} data.targets   Hedef domain listesi
 * @param {string[]} data.allSubdomains
 * @param {Array<{url:string,status:number,server?:string}>} data.aliveHosts
 * @param {Array<{vhost:string,baseDomain:string,status:number,length?:number,server?:string}>} data.vhosts
 * @param {Array<{host:string,port:number,service?:string,banner?:string}>} data.openPorts
 * @param {object} data.stats
 * @returns {{filePath:string, fileName:string}}
 */
const saveAttackSurfaceReport = (data) => {
    const {
        fileName,
        targets = [],
        allSubdomains = [],
        aliveHosts = [],
        vhosts = [],
        openPorts = [],
        stats = {},
        agentId = 'GHOST-AGENT'
    } = data;

    const filePath = buildUniqueReportPath(fileName);

    const lines = [];
    lines.push(HR);
    lines.push('  ASSASSINAPP - SALDIRI YUZEYI RAPORU');
    lines.push(`  Tarih  : ${stamp()}`);
    lines.push(`  Ajan   : ${agentId}`);
    lines.push(`  Hedef  : ${targets.length} domain`);
    lines.push(HR);
    lines.push('');

    // 1. Hedefler
    lines.push('[+] HEDEF DOMAINLER');
    lines.push(SEP);
    targets.forEach(t => lines.push(t));
    lines.push('');

    // 2. Tüm bulunan subdomain'ler (ham liste, alt alta)
    lines.push(`[+] TUM KESIFLER (${allSubdomains.length})`);
    lines.push(SEP);
    allSubdomains.forEach(s => lines.push(s));
    lines.push('');

    // 3. HTTP canli host'lar
    lines.push(`[+] CANLI HTTP HOSTLAR (${aliveHosts.length})`);
    lines.push(SEP);
    aliveHosts.forEach(h => {
        const server = h.server ? ` [${h.server}]` : '';
        lines.push(`${h.url}  [HTTP ${h.status}]${server}`);
    });
    lines.push('');

    // 4. VHost keşifleri
    lines.push(`[+] VHOST KESIFLERI (${vhosts.length})`);
    lines.push(SEP);
    if (vhosts.length === 0) {
        lines.push('(VHost taramasi calistirilmadi veya sonuc bulunamadi)');
    } else {
        vhosts.forEach(v => {
            const len = v.length != null ? ` Length=${v.length}` : '';
            const srv = v.server ? ` [${v.server}]` : '';
            lines.push(`${v.vhost}.${v.baseDomain}  -> ${v.baseDomain}  [HTTP ${v.status}]${len}${srv}`);
        });
    }
    lines.push('');

    // 5. Açık portlar
    lines.push(`[+] ACIK PORTLAR / SERVISLER (${openPorts.length})`);
    lines.push(SEP);
    if (openPorts.length === 0) {
        lines.push('(Port taramasi calistirilmadi veya acik port bulunamadi)');
    } else {
        openPorts.forEach(p => {
            const svc = p.service ? ` ${p.service}` : '';
            const banner = p.banner ? `  | ${p.banner.substring(0, 80).replace(/\s+/g, ' ')}` : '';
            lines.push(`${p.host}:${p.port}${svc}${banner}`);
        });
    }
    lines.push('');

    // 6. Özet
    lines.push('[+] OZET');
    lines.push(SEP);
    lines.push(`Hedef domain sayisi : ${targets.length}`);
    lines.push(`Toplam kesfedilen   : ${allSubdomains.length}`);
    lines.push(`HTTP canli host     : ${aliveHosts.length}`);
    lines.push(`VHost bulunan       : ${vhosts.length}`);
    lines.push(`Acik port           : ${openPorts.length}`);
    if (stats.osintCount != null) lines.push(`OSINT kaynaklari    : ${stats.osintCount}`);
    if (stats.activeCount != null) lines.push(`Active recon (yeni) : ${stats.activeCount}`);
    if (stats.duration != null)    lines.push(`Sure                : ${stats.duration} sn`);
    lines.push(HR);
    lines.push('');

    // 7. SADELESTIRILMIS LISTE (baska tool'larda parse icin)
    lines.push('[+] BUTUN HOSTLAR (TEK SATIR PER HOST - PARSE-FRIENDLY)');
    lines.push(SEP);
    const flat = new Set();
    allSubdomains.forEach(s => flat.add(s));
    aliveHosts.forEach(h => {
        try { flat.add(new URL(h.url).hostname); } catch {}
    });
    vhosts.forEach(v => flat.add(`${v.vhost}.${v.baseDomain}`));
    openPorts.forEach(p => flat.add(p.host));
    Array.from(flat).sort().forEach(h => lines.push(h));

    fs.writeFileSync(filePath, lines.join('\n'), 'utf8');

    return {
        filePath,
        fileName: path.basename(filePath)
    };
};

module.exports = { saveAttackSurfaceReport };
