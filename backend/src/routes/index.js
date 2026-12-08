const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');

const scan = require('../controllers/scanController');
const history = require('../controllers/historyController');
const update = require('../controllers/updateController');
const recon = require('../controllers/reconController');
const { ATTACK_SURFACES_DIR } = require('../config/paths');

router.use((req, res, next) => {
    console.log(`\n[ROUTER] ${req.method} /api/scan${req.url}`);
    next();
});

// --- TARAMA ---
router.get('/start', scan.startScan);
router.get('/stream', scan.streamProgress);

// --- HISTORY ---
router.get('/operations/history', history.getHistory);
router.delete('/operations/history', history.clearHistory);

// --- RECON ---
router.post('/recon/start', recon.startRecon);
router.get('/recon/stream', recon.streamReconProgress);

// --- RECON MODULLERI (ayri ayri calisan) ---
router.post('/recon/subdomain', recon.startSubdomain);
router.post('/recon/vhost', recon.startVhost);
router.post('/recon/ports', recon.startPorts);
router.post('/recon/httpx', recon.startHttpx);

// Attack Surfaces klasorundeki txt raporlarini listele
router.get('/recon/reports', (req, res) => {
    try {
        if (!fs.existsSync(ATTACK_SURFACES_DIR)) return res.json({ success: true, files: [] });
        const files = fs.readdirSync(ATTACK_SURFACES_DIR)
            .filter(f => f.endsWith('.txt'))
            .map(f => {
                const full = path.join(ATTACK_SURFACES_DIR, f);
                const st = fs.statSync(full);
                return { name: f, size: st.size, modifiedAt: st.mtime };
            })
            .sort((a, b) => b.modifiedAt - a.modifiedAt);
        res.json({ success: true, files, dir: ATTACK_SURFACES_DIR });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// Tek bir rapor txt'sini ham olarak don
router.get('/recon/reports/:name', (req, res) => {
    try {
        const safeName = path.basename(req.params.name);
        if (!safeName.endsWith('.txt')) return res.status(400).json({ error: 'Sadece txt' });
        const full = path.join(ATTACK_SURFACES_DIR, safeName);
        if (!fs.existsSync(full)) return res.status(404).json({ error: 'Bulunamadi' });
        res.type('text/plain').send(fs.readFileSync(full, 'utf8'));
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// --- UPDATES ---
router.get('/updates/check', update.checkUpdates);
router.post('/updates/start', update.startUpdate);
router.get('/updates/stream', update.streamProgress);

// DIKKAT: dinamik /:id rotasi EN ALTTA olmak zorunda!
router.get('/:id', scan.getScanDetails);

module.exports = router;
