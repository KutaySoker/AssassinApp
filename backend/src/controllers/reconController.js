// backend/src/controllers/reconController.js
// SALDIRI YUZEYI CIKARMA — Subdomain + VHost + Port + Multi-domain
// Hicbir DB yok; tum sonuclar "Attack Surfaces/" altina TXT olarak yazilir.
//
// Birlesik akis (startRecon) + ayri ayri calisan modul handler'lari
// (startSubdomain / startVhost / startPorts) ayni SSE emitter'ini paylasir.

const EventEmitter = require('events');

const { gatherOsint, probeAllHosts } = require('../services/osint');
const { runActiveRecon } = require('../services/activeRecon');
const { runVhostScan }   = require('../services/vhostScanner');
const { runPortScan }    = require('../services/portScanner');
const { saveAttackSurfaceReport } = require('../services/reportWriter');
const historyStore = require('../services/historyStore');

const reconEmitter = new EventEmitter();

const cleanSub = (sub) => sub ? sub.toLowerCase().trim().replace(/\.$/, '').replace(/^\*\./, '') : '';
const emit = (data) => reconEmitter.emit('recon-progress', data);

const pickStealth = (v) => (['fast', 'stealth', 'paranoid'].includes(v) ? v : 'stealth');
const pickRange   = (v) => (['top100', 'top1000', 'all'].includes(v) ? v : 'top100');

// --- CANLI YAYIN (SSE) KOPRUSU ---
const streamReconProgress = (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
    });
    const onProgress = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    reconEmitter.on('recon-progress', onProgress);
    req.on('close', () => reconEmitter.off('recon-progress', onProgress));
};

// --- TEK DOMAIN ICIN OSINT + ACTIVE ---
const reconSingleDomain = async (domain) => {
    emit({ status: 'info', message: `\n=== [HEDEF] ${domain} ===` });
    emit({ status: 'info', message: `[OSINT] ${domain} icin pasif istihbarat baslatildi...` });

    const foundSubs = await gatherOsint(domain, emit);

    emit({ status: 'info', message: `[OSINT] ${domain} -> ${foundSubs.length} pasif sub. Active recon basliyor...` });

    let activeSubs = [];
    let activeStats = null;
    try {
        const { hosts, errorStats, total } = await runActiveRecon(domain, foundSubs, emit);
        activeSubs = hosts.map(h => h.subdomain);
        activeStats = { ...errorStats, total };
    } catch (err) {
        emit({ status: 'error', message: `[ACTIVE] Hata (${domain}): ${err.message}` });
    }

    const combined = [...new Set([...foundSubs, ...activeSubs])];
    return { domain, foundSubs, activeSubs, combined, activeStats };
};

// --- HEDEF LISTESI CIKARIMI (tek domain / domains[] geri uyumlu) ---
const extractTargets = (body) => {
    let targets = [];
    if (Array.isArray(body.domains) && body.domains.length > 0) {
        targets = body.domains;
    } else if (typeof body.domain === 'string' && body.domain.trim()) {
        targets = [body.domain];
    }
    return targets.map(d => cleanSub(d)).filter(Boolean);
};

// =====================================================================
// BIRLESIK OPERASYON (eski "PASIF ISTIHBARAT" sayfasi)
// =====================================================================
const startRecon = async (req, res) => {
    const body = req.body || {};
    const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';

    const targets = extractTargets(body);
    if (targets.length === 0) {
        return res.status(400).json({ error: 'En az bir hedef domain gerekli.' });
    }

    const enableVhost = body.enableVhost !== false; // default: true
    const enablePorts = body.enablePorts !== false; // default: true
    const fileName    = body.fileName || `recon-${Date.now()}`;
    const vhostMaxWords = Number(body.vhostMaxWords) || 2000;
    const stealthProfile = pickStealth(body.stealth);
    const portRange = pickRange(body.portRange);

    const reconId = `RECON-${Date.now().toString().slice(-6)}`;
    res.json({
        success: true,
        accepted: true,
        reconId,
        targetCount: targets.length,
        message: 'Operasyon baslatildi. Canli akis SSE ile geliyor.'
    });

    const startedAt = Date.now();
    try {
        emit({ status: 'info', message: `[BASLA] ${targets.length} domain icin saldiri yuzeyi cikarma operasyonu basladi.` });
        emit({ status: 'info', message: `[BASLA] Stealth=${stealthProfile.toUpperCase()} | VHost=${enableVhost ? 'ACIK' : 'KAPALI'} | Port=${enablePorts ? portRange.toUpperCase() : 'KAPALI'} | Rapor=${fileName}.txt` });

        const allCombined = new Set();
        const allAlive = [];
        const allVhosts = [];
        const allOpenPorts = [];
        let totalOsint = 0;
        let totalActive = 0;

        for (const domain of targets) {
            const result = await reconSingleDomain(domain);
            totalOsint += result.foundSubs.length;
            totalActive += result.activeSubs.length;
            result.combined.forEach(s => allCombined.add(s));
        }

        const combinedArr = Array.from(allCombined);
        emit({ status: 'info', message: `[PROBE] ${combinedArr.length} hedef HTTP canlilik testine giriyor (${stealthProfile})...` });
        const aliveHosts = await probeAllHosts(combinedArr, stealthProfile, emit);
        aliveHosts.forEach(h => allAlive.push(h));
        emit({ status: 'info', message: `[PROBE] Tamam. ${allAlive.length} canli host.` });

        if (enableVhost) {
            for (const domain of targets) {
                const finds = await runVhostScan(domain, {
                    onProgress: emit,
                    maxWords: vhostMaxWords,
                    profile: stealthProfile
                });
                finds.forEach(v => allVhosts.push(v));
            }
        }

        if (enablePorts) {
            const portTargets = new Set();
            allAlive.forEach(h => {
                try { portTargets.add(new URL(h.url).hostname); } catch {}
            });
            allVhosts.forEach(v => portTargets.add(`${v.vhost}.${v.baseDomain}`));
            const findings = await runPortScan(Array.from(portTargets), {
                onProgress: emit,
                profile: stealthProfile,
                range: portRange
            });
            findings.forEach(p => allOpenPorts.push(p));
        }

        const duration = Math.round((Date.now() - startedAt) / 1000);
        const reportInfo = saveAttackSurfaceReport({
            fileName,
            targets,
            allSubdomains: combinedArr.sort(),
            aliveHosts: allAlive,
            vhosts: allVhosts,
            openPorts: allOpenPorts,
            stats: { osintCount: totalOsint, activeCount: totalActive, duration },
            agentId
        });

        emit({ status: 'info', message: `[RAPOR] Yazildi: Attack Surfaces/${reportInfo.fileName}` });

        historyStore.addLog({
            id: reconId,
            agentId,
            status: 'COMPLETED',
            category: 'recon',
            message: `${targets.length} hedef icin saldiri yuzeyi cikarildi. Toplam: ${combinedArr.length}, Canli: ${allAlive.length}, VHost: ${allVhosts.length}, Port: ${allOpenPorts.length}.`,
            apps: allAlive.map(h => ({ name: h.url, version: `HTTP ${h.status}` })),
            reportFile: reportInfo.fileName
        });

        historyStore.writeScanDetails(reconId, {
            id: reconId,
            agentId,
            targets,
            allSubdomains: combinedArr,
            aliveHosts: allAlive,
            vhosts: allVhosts,
            openPorts: allOpenPorts,
            reportFile: reportInfo.fileName,
            createdAt: new Date().toISOString()
        });

        emit({
            status: 'completed',
            message: `Operasyon basariyla tamamlandi! Rapor: Attack Surfaces/${reportInfo.fileName}`,
            done: true,
            payload: {
                reconId,
                reportFile: reportInfo.fileName,
                targets,
                totalFound: combinedArr.length,
                aliveCount: allAlive.length,
                vhostCount: allVhosts.length,
                openPortCount: allOpenPorts.length,
                aliveHosts: allAlive,
                vhosts: allVhosts,
                openPorts: allOpenPorts,
                rawSubdomains: combinedArr
            }
        });
    } catch (error) {
        console.error('[RECON-FATAL]', error);
        emit({ status: 'error', message: `Kritik hata: ${error.message}`, done: true });
    }
};

// =====================================================================
// MODUL 1 — ALT ALAN TARAMA (OSINT + Active DNS + opsiyonel HTTP probe)
// =====================================================================
const startSubdomain = async (req, res) => {
    const body = req.body || {};
    const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';

    const targets = extractTargets(body);
    if (targets.length === 0) {
        return res.status(400).json({ error: 'En az bir hedef domain gerekli.' });
    }

    const stealthProfile = pickStealth(body.stealth);
    const doProbe = body.doProbe !== false; // default: true
    const fileName = body.fileName || `subdomain-${Date.now()}`;
    const reconId = `SUBS-${Date.now().toString().slice(-6)}`;

    res.json({ success: true, accepted: true, reconId, module: 'subdomain', targetCount: targets.length });

    const startedAt = Date.now();
    try {
        emit({ status: 'info', message: `[ALT ALAN] ${targets.length} domain | stealth=${stealthProfile.toUpperCase()} | probe=${doProbe ? 'ACIK' : 'KAPALI'}` });

        const allCombined = new Set();
        let totalOsint = 0;
        let totalActive = 0;
        for (const domain of targets) {
            const result = await reconSingleDomain(domain);
            totalOsint += result.foundSubs.length;
            totalActive += result.activeSubs.length;
            result.combined.forEach(s => allCombined.add(s));
        }
        const combinedArr = Array.from(allCombined);

        let aliveHosts = [];
        if (doProbe) {
            emit({ status: 'info', message: `[PROBE] ${combinedArr.length} hedef HTTP canlilik testine giriyor (${stealthProfile})...` });
            aliveHosts = await probeAllHosts(combinedArr, stealthProfile, emit);
            emit({ status: 'info', message: `[PROBE] Tamam. ${aliveHosts.length} canli host.` });
        }

        const duration = Math.round((Date.now() - startedAt) / 1000);
        const reportInfo = saveAttackSurfaceReport({
            fileName, targets,
            allSubdomains: combinedArr.sort(),
            aliveHosts, vhosts: [], openPorts: [],
            stats: { osintCount: totalOsint, activeCount: totalActive, duration },
            agentId
        });

        historyStore.addLog({
            id: reconId, agentId, status: 'COMPLETED', category: 'recon',
            message: `Alt alan taramasi: ${targets.length} hedef. Toplam: ${combinedArr.length}, Canli: ${aliveHosts.length}.`,
            apps: aliveHosts.map(h => ({ name: h.url, version: `HTTP ${h.status}` })),
            reportFile: reportInfo.fileName
        });
        historyStore.writeScanDetails(reconId, {
            id: reconId, agentId, targets,
            allSubdomains: combinedArr, aliveHosts, vhosts: [], openPorts: [],
            reportFile: reportInfo.fileName, createdAt: new Date().toISOString()
        });

        emit({
            status: 'completed',
            message: `Alt alan taramasi tamamlandi! Rapor: Attack Surfaces/${reportInfo.fileName}`,
            done: true,
            payload: {
                reconId, module: 'subdomain', reportFile: reportInfo.fileName, targets,
                totalFound: combinedArr.length, aliveCount: aliveHosts.length,
                vhostCount: 0, openPortCount: 0,
                aliveHosts, vhosts: [], openPorts: [], rawSubdomains: combinedArr
            }
        });
    } catch (error) {
        console.error('[SUBS-FATAL]', error);
        emit({ status: 'error', message: `Kritik hata: ${error.message}`, done: true });
    }
};

// =====================================================================
// MODUL 2 — VHOST FUZZER (tek domain)
// =====================================================================
const startVhost = async (req, res) => {
    const body = req.body || {};
    const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';

    const domain = cleanSub(typeof body.domain === 'string' ? body.domain : '');
    if (!domain) {
        return res.status(400).json({ error: 'Tek bir hedef domain gerekli.' });
    }

    const stealthProfile = pickStealth(body.stealth);
    const vhostMaxWords = Number(body.vhostMaxWords) || 2000;
    const fileName = body.fileName || `vhost-${Date.now()}`;
    const reconId = `VHOST-${Date.now().toString().slice(-6)}`;

    res.json({ success: true, accepted: true, reconId, module: 'vhost' });

    const startedAt = Date.now();
    try {
        emit({ status: 'info', message: `[VHOST] Hedef=${domain} | stealth=${stealthProfile.toUpperCase()} | words=${vhostMaxWords}` });

        const vhosts = await runVhostScan(domain, {
            onProgress: emit, maxWords: vhostMaxWords, profile: stealthProfile
        });

        const duration = Math.round((Date.now() - startedAt) / 1000);
        const reportInfo = saveAttackSurfaceReport({
            fileName, targets: [domain],
            allSubdomains: [], aliveHosts: [], vhosts, openPorts: [],
            stats: { duration }, agentId
        });

        historyStore.addLog({
            id: reconId, agentId, status: 'COMPLETED', category: 'recon',
            message: `VHost fuzzing: ${domain}. Bulunan: ${vhosts.length}.`,
            apps: vhosts.map(v => ({ name: `${v.vhost}.${v.baseDomain}`, version: `HTTP ${v.status}` })),
            reportFile: reportInfo.fileName
        });
        historyStore.writeScanDetails(reconId, {
            id: reconId, agentId, targets: [domain],
            allSubdomains: [], aliveHosts: [], vhosts, openPorts: [],
            reportFile: reportInfo.fileName, createdAt: new Date().toISOString()
        });

        emit({
            status: 'completed',
            message: `VHost fuzzing tamamlandi! Rapor: Attack Surfaces/${reportInfo.fileName}`,
            done: true,
            payload: {
                reconId, module: 'vhost', reportFile: reportInfo.fileName, targets: [domain],
                totalFound: vhosts.length, aliveCount: 0, vhostCount: vhosts.length, openPortCount: 0,
                aliveHosts: [], vhosts, openPorts: [], rawSubdomains: []
            }
        });
    } catch (error) {
        console.error('[VHOST-FATAL]', error);
        emit({ status: 'error', message: `Kritik hata: ${error.message}`, done: true });
    }
};

// =====================================================================
// MODUL 3 — PORT TARAMA (NAABU) (host/IP listesi)
// =====================================================================
const startPorts = async (req, res) => {
    const body = req.body || {};
    const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';

    let hosts = [];
    if (Array.isArray(body.hosts)) hosts = body.hosts;
    else if (typeof body.hosts === 'string') hosts = body.hosts.split(/[\r\n,]+/);
    hosts = hosts.map(h => cleanSub(h)).filter(Boolean);

    if (hosts.length === 0) {
        return res.status(400).json({ error: 'En az bir hedef host/IP gerekli.' });
    }

    const stealthProfile = pickStealth(body.stealth);
    const portRange = pickRange(body.portRange);
    const fileName = body.fileName || `ports-${Date.now()}`;
    const reconId = `PORTS-${Date.now().toString().slice(-6)}`;

    res.json({ success: true, accepted: true, reconId, module: 'ports', hostCount: hosts.length });

    const startedAt = Date.now();
    try {
        emit({ status: 'info', message: `[PORTS] ${hosts.length} host | stealth=${stealthProfile.toUpperCase()} | range=${portRange.toUpperCase()}` });

        const openPorts = await runPortScan(hosts, {
            onProgress: emit, profile: stealthProfile, range: portRange
        });

        const duration = Math.round((Date.now() - startedAt) / 1000);
        const reportInfo = saveAttackSurfaceReport({
            fileName, targets: hosts,
            allSubdomains: [], aliveHosts: [], vhosts: [], openPorts,
            stats: { duration }, agentId
        });

        historyStore.addLog({
            id: reconId, agentId, status: 'COMPLETED', category: 'recon',
            message: `Port taramasi: ${hosts.length} host. Acik port: ${openPorts.length}.`,
            apps: openPorts.map(p => ({ name: `${p.host}:${p.port}`, version: p.service || '' })),
            reportFile: reportInfo.fileName
        });
        historyStore.writeScanDetails(reconId, {
            id: reconId, agentId, targets: hosts,
            allSubdomains: [], aliveHosts: [], vhosts: [], openPorts,
            reportFile: reportInfo.fileName, createdAt: new Date().toISOString()
        });

        emit({
            status: 'completed',
            message: `Port taramasi tamamlandi! Rapor: Attack Surfaces/${reportInfo.fileName}`,
            done: true,
            payload: {
                reconId, module: 'ports', reportFile: reportInfo.fileName, targets: hosts,
                totalFound: hosts.length, aliveCount: 0, vhostCount: 0, openPortCount: openPorts.length,
                aliveHosts: [], vhosts: [], openPorts, rawSubdomains: []
            }
        });
    } catch (error) {
        console.error('[PORTS-FATAL]', error);
        emit({ status: 'error', message: `Kritik hata: ${error.message}`, done: true });
    }
};

// =====================================================================
// MODUL 4 — HTTPX (HTTP canlilik/probe) — host/IP listesi
// =====================================================================
const startHttpx = async (req, res) => {
    const body = req.body || {};
    const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';

    let hosts = [];
    if (Array.isArray(body.hosts)) hosts = body.hosts;
    else if (typeof body.hosts === 'string') hosts = body.hosts.split(/[\r\n,]+/);
    hosts = hosts.map(h => cleanSub(h)).filter(Boolean);

    if (hosts.length === 0) {
        return res.status(400).json({ error: 'En az bir hedef host/IP gerekli.' });
    }

    const stealthProfile = pickStealth(body.stealth);
    const fileName = body.fileName || `httpx-${Date.now()}`;
    const reconId = `HTTPX-${Date.now().toString().slice(-6)}`;

    res.json({ success: true, accepted: true, reconId, module: 'httpx', hostCount: hosts.length });

    const startedAt = Date.now();
    try {
        emit({ status: 'info', message: `[HTTPX] ${hosts.length} host HTTP canlilik testine giriyor (${stealthProfile})...` });

        const aliveHosts = await probeAllHosts(hosts, stealthProfile, emit);
        emit({ status: 'info', message: `[HTTPX] Tamam. ${aliveHosts.length} canli host.` });

        const duration = Math.round((Date.now() - startedAt) / 1000);
        const reportInfo = saveAttackSurfaceReport({
            fileName, targets: hosts,
            allSubdomains: [], aliveHosts, vhosts: [], openPorts: [],
            stats: { duration }, agentId
        });

        historyStore.addLog({
            id: reconId, agentId, status: 'COMPLETED', category: 'recon',
            message: `HTTPX: ${hosts.length} host. Canli: ${aliveHosts.length}.`,
            apps: aliveHosts.map(h => ({ name: h.url, version: `HTTP ${h.status}` })),
            reportFile: reportInfo.fileName
        });
        historyStore.writeScanDetails(reconId, {
            id: reconId, agentId, targets: hosts,
            allSubdomains: [], aliveHosts, vhosts: [], openPorts: [],
            reportFile: reportInfo.fileName, createdAt: new Date().toISOString()
        });

        emit({
            status: 'completed',
            message: `HTTPX tamamlandi! Rapor: Attack Surfaces/${reportInfo.fileName}`,
            done: true,
            payload: {
                reconId, module: 'httpx', reportFile: reportInfo.fileName, targets: hosts,
                totalFound: aliveHosts.length, aliveCount: aliveHosts.length, vhostCount: 0, openPortCount: 0,
                aliveHosts, vhosts: [], openPorts: [], rawSubdomains: []
            }
        });
    } catch (error) {
        console.error('[HTTPX-FATAL]', error);
        emit({ status: 'error', message: `Kritik hata: ${error.message}`, done: true });
    }
};

module.exports = {
    startRecon,
    streamReconProgress,
    startSubdomain,
    startVhost,
    startPorts,
    startHttpx
};
