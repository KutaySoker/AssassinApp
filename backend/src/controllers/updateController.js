// backend/src/controllers/updateController.js
// Prisma yok — guncellemeler de historyStore JSON'una yaziliyor.

const updateService = require('../services/updateService');
const { addLog } = require('./historyController');

const checkUpdates = async (req, res) => {
    try {
        const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';
        const apps = await updateService.getOutdatedApps();
        const logId = `UP-CHECK-${Date.now()}`;

        if (apps.length === 0) {
            await addLog({
                id: logId, agentId, status: 'CLEAN', category: 'update',
                message: 'Sistem guncel. Yama gerekmiyor.',
                apps: []
            });
        } else {
            await addLog({
                id: logId, agentId, status: 'UPDATE_CHECK', category: 'update',
                message: `${apps.length} adet uygulama icin versiyon guncellemesi tespit edildi.`,
                apps: apps.map(a => ({
                    name: a.name,
                    currentVersion: a.currentVersion,
                    availableVersion: a.availableVersion
                }))
            });
        }

        res.json(apps);
    } catch (error) {
        console.error('Guncelleme Denetleme Hatasi:', error);
        res.status(500).json({ error: 'Guncellemeler denetlenirken bir hata olustu.' });
    }
};

const startUpdate = async (req, res) => {
    try {
        const agentId = req.headers['x-assassin-id'] || 'GHOST-AGENT';
        const appId = req.body.appId || req.body.id;
        const logId = `UP-DO-${Date.now()}`;

        updateService.performUpdate(appId).then(async (result) => {
            if (result.success) {
                await addLog({
                    id: logId, agentId, status: 'UPDATED', category: 'update',
                    message: appId
                        ? `[${appId}] basariyla guncellendi.`
                        : 'Tum eski uygulamalar yeni versiyona gecirildi.',
                    apps: appId ? [{ name: appId, availableVersion: 'Guncel' }] : []
                });
            }
        });

        res.status(200).json({ success: true, message: 'Guncelleme operasyonu baslatildi.' });
    } catch (error) {
        res.status(500).json({ error: 'Guncelleme islemi baslatilamadi.' });
    }
};

const streamProgress = (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
    });

    const onProgress = (data) => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    updateService.updateEmitter.on('update-progress', onProgress);
    req.on('close', () => updateService.updateEmitter.off('update-progress', onProgress));
};

module.exports = { checkUpdates, startUpdate, streamProgress };
