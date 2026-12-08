// backend/src/services/scanManager.js
// Sistemdeki yuklu uygulamalari tarayip NIST/NVD'den CVE eşleştiren motor.
// Prisma kaldirildi — sonuclar historyStore.writeScanDetails ile JSON'a yazilir.

const { getInstalledApps } = require('./appDiscovery');
const { searchCVE } = require('./nvdService');
const historyStore = require('./historyStore');
const EventEmitter = require('events');
const crypto = require('crypto');

const progressEmitter = new EventEmitter();
const sleep = (ms) => new Promise(res => setTimeout(res, ms));

let isScanning = false;

async function performFullScan(agentId) {
    if (isScanning) {
        console.log('Tarama zaten devam ediyor — zombi istek engellendi.');
        return null;
    }
    isScanning = true;
    console.log('Tarama baslatiliyor...');

    const scanId = crypto.randomUUID
        ? crypto.randomUUID()
        : `SCAN-${Date.now()}`;

    try {
        progressEmitter.emit('progress', { percent: 2, message: 'Sistem baslatiliyor...' });

        const apps = await getInstalledApps();
        progressEmitter.emit('progress', { percent: 5, message: 'Kayitlar cekildi, copler temizleniyor...' });

        const validApps = [];
        const seenApps = new Set();

        for (const app of apps) {
            const rawName = app.DisplayName || app.Name || app.name || '';
            const rawVersion = app.DisplayVersion || app.Version || app.version || '';
            const cleanVendor = app.Publisher || app.publisher || app.vendor || 'Unknown';

            const cleanName = rawName.replace(/\(.*?\)/g, '').replace(/[^a-zA-Z0-9 ]/g, '').split(' ').slice(0, 2).join(' ').trim() || 'Unknown';
            const cleanVersion = rawVersion.split(' ')[0].replace(/[^0-9.]/g, '') || '0.0';

            if (!cleanName || cleanName === 'Unknown' || cleanName.length < 3 || cleanVersion === '0.0') continue;
            const uniqueKey = `${cleanName}-${cleanVersion}`;
            if (seenApps.has(uniqueKey)) continue;
            seenApps.add(uniqueKey);
            validApps.push({ cleanName, cleanVersion, cleanVendor });
        }

        const totalApps = validApps.length;
        let currentAppIndex = 0;
        let totalVulnerabilities = 0;
        const discovered = []; // toplanan tum app+cve listesi

        for (const app of validApps) {
            currentAppIndex++;
            const currentPercent = 5 + Math.floor((currentAppIndex / totalApps) * 90);
            progressEmitter.emit('progress', {
                percent: currentPercent,
                message: `[${currentAppIndex}/${totalApps}] Taraniyor: ${app.cleanName}`
            });

            try {
                const keyword = `${app.cleanName} ${app.cleanVersion}`;
                const rawCves = await searchCVE(keyword);

                const uniqueCvesMap = new Map();
                if (rawCves && rawCves.length > 0) {
                    rawCves.forEach(cve => uniqueCvesMap.set(cve.cveId, cve));
                }
                const cves = Array.from(uniqueCvesMap.values());
                totalVulnerabilities += cves.length;

                discovered.push({
                    id: `${app.cleanName}-${app.cleanVersion}`,
                    name: app.cleanName,
                    version: app.cleanVersion,
                    vendor: app.cleanVendor,
                    vulnerabilities: cves.map(c => ({
                        cveId: c.cveId,
                        description: c.description,
                        score: c.score,
                        severity: c.severity,
                        publishedAt: c.published
                    }))
                });

                await sleep(1000); // NVD nezaket
            } catch (appErr) {
                continue;
            }
        }

        // Dosyaya yaz
        historyStore.writeScanDetails(scanId, {
            id: scanId,
            agentId: agentId || 'GHOST-AGENT',
            status: 'COMPLETED',
            startedAt: new Date().toISOString(),
            apps: discovered
        });

        console.log(`Tarama tamam. ${totalApps} uygulama tarandi, ${totalVulnerabilities} zafiyet bulundu.`);
        progressEmitter.emit('progress', {
            percent: 100,
            message: 'Tarama tamamlandi, rapor hazirlaniyor...',
            isComplete: true,
            scanId
        });

        return { scanId, totalVulnerabilities };

    } catch (fatalErr) {
        console.error('Tarama Motoru Coktu:', fatalErr);
        progressEmitter.emit('progress', { percent: 100, message: 'HATA OLUSTU!', isComplete: true, error: true });
    } finally {
        isScanning = false;
    }
}

module.exports = { performFullScan, progressEmitter };
