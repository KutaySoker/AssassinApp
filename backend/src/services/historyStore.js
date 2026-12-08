// backend/src/services/historyStore.js
// Prisma yerine kullanılan basit dosya tabanlı (JSON) operasyon kayıt deposu.
// Tüm geçmiş kayıtları "Attack Surfaces/_history.json" dosyasında tutulur.

const fs = require('fs');
const path = require('path');
const { HISTORY_FILE, SCANS_DIR, ensureDirs } = require('../config/paths');

const safeRead = () => {
    ensureDirs();
    if (!fs.existsSync(HISTORY_FILE)) return [];
    try {
        const raw = fs.readFileSync(HISTORY_FILE, 'utf8');
        const parsed = JSON.parse(raw || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        console.error('[historyStore] _history.json okunamadı, boş başlatılıyor:', e.message);
        return [];
    }
};

const safeWrite = (records) => {
    ensureDirs();
    try {
        fs.writeFileSync(HISTORY_FILE, JSON.stringify(records, null, 2), 'utf8');
    } catch (e) {
        console.error('[historyStore] yazma hatası:', e.message);
    }
};

const addLog = (logData) => {
    const records = safeRead();
    const entry = {
        id: logData.id || `OP-${Date.now()}`,
        agentId: logData.agentId || 'GHOST-AGENT',
        status: logData.status || 'UNKNOWN',
        message: logData.message || '',
        apps: Array.isArray(logData.apps) ? logData.apps : (logData.apps ? [logData.apps] : []),
        reportFile: logData.reportFile || null, // txt raporun adı (varsa)
        category: logData.category || null,     // 'scan' | 'recon' | 'update'
        createdAt: new Date().toISOString()
    };
    records.unshift(entry); // en yenisi başta
    // 500 kayıttan fazla biriksin istemiyoruz
    if (records.length > 500) records.length = 500;
    safeWrite(records);
    return entry;
};

const listLogs = (agentId) => {
    const records = safeRead();
    if (!agentId) return records;
    return records.filter(r => r.agentId === agentId);
};

const clearLogs = (agentId) => {
    if (!agentId) {
        safeWrite([]);
        return;
    }
    const remaining = safeRead().filter(r => r.agentId !== agentId);
    safeWrite(remaining);
};

const findLog = (id) => {
    return safeRead().find(r => r.id === id) || null;
};

// --- Detaylı scan/recon JSON yedekleri (frontend modal için) ---
// Drizzle/Prisma'daki ilişkisel veriyi tek bir JSON dosyasında tutuyoruz.
const writeScanDetails = (id, payload) => {
    ensureDirs();
    const file = path.join(SCANS_DIR, `${id}.json`);
    try {
        fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
    } catch (e) {
        console.error('[historyStore] scan detail yazma hatası:', e.message);
    }
};

const readScanDetails = (id) => {
    const file = path.join(SCANS_DIR, `${id}.json`);
    if (!fs.existsSync(file)) return null;
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        return null;
    }
};

module.exports = {
    addLog,
    listLogs,
    clearLogs,
    findLog,
    writeScanDetails,
    readScanDetails
};
