// backend/src/controllers/scanController.js
// Prisma yok — scan detaylari historyStore.writeScanDetails ile JSON olarak yaziliyor.

const { addLog } = require('./historyController');
const scanManager = require('../services/scanManager');
const historyStore = require('../services/historyStore');

async function startScan(req, res) {
    console.log('\n[SCAN] Tarama tetiklendi (arka plana atiliyor)...');
    try {
        const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';

        scanManager.performFullScan(agentId).then(async (result) => {
            if (result && result.scanId) {
                await addLog({
                    id: result.scanId,
                    agentId,
                    status: 'SCANNED',
                    category: 'scan',
                    message: `Guvenlik zafiyet taramasi tamamlandi. ${result.totalVulnerabilities || 0} zafiyet.`,
                    apps: []
                });
            }
        }).catch(e => console.error('Arka plan taramasi coktu:', e));

        res.json({ success: true, message: 'Tarama arka planda baslatildi.' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
}

async function getScanDetails(req, res) {
    console.log(`[SCAN-DETAY] ID: ${req.params.id}`);
    try {
        const scanId = req.params.id;
        const data = historyStore.readScanDetails(scanId);
        if (!data) return res.status(404).json({ success: false, error: 'Rapor bulunamadi.' });
        res.json({ success: true, data });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
}

async function getHistory(req, res) {
    try {
        const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';
        const data = historyStore.listLogs(agentId).filter(l => l.category === 'scan');
        res.json({ success: true, data });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
}

async function streamProgress(req, res) {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
    });
    const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    scanManager.progressEmitter.on('progress', send);
    req.on('close', () => scanManager.progressEmitter.off('progress', send));
}

module.exports = { startScan, getHistory, streamProgress, getScanDetails };
