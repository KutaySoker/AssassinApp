// backend/src/controllers/historyController.js
// Prisma yok — tum operasyon kayitlari "Attack Surfaces/_history.json" icinde.

const historyStore = require('../services/historyStore');

const addLog = async (logData) => {
    try {
        historyStore.addLog(logData);
        console.log(`[LOG] ${logData.id} kayit altina alindi.`);
    } catch (e) {
        console.error('[LOG-HATA]', e.message);
    }
};

const getHistory = async (req, res) => {
    try {
        const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';
        const history = historyStore.listLogs(agentId);
        // Frontend "createdAt"'i bekliyor; historyStore zaten ekliyor
        res.json({ success: true, history });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
};

const clearHistory = async (req, res) => {
    try {
        const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';
        historyStore.clearLogs(agentId);
        res.json({ success: true, message: 'Gecmis temizlendi.' });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
};

module.exports = { addLog, getHistory, clearHistory };
