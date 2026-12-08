const request = require('supertest');
const express = require('express');
const routes = require('../index');

// Servisleri değil, direkt Controller'ları mockluyoruz!
jest.mock('../../controllers/scanController', () => ({
    startScan: jest.fn((req, res) => res.status(200).json({ success: true, message: "Tarama arka planda başarıyla başlatıldı." })),
    getScanDetails: jest.fn((req, res) => res.status(200).json({ success: true, data: { id: 'detay-123' } })),
    streamProgress: jest.fn((req, res) => res.status(200).end())
}));

jest.mock('../../controllers/historyController', () => ({
    getHistory: jest.fn((req, res) => res.status(200).json({ success: true, history: [] })),
    clearHistory: jest.fn((req, res) => res.status(200).json({ success: true, message: "Geçmiş temizlendi." }))
}));

jest.mock('../../controllers/updateController', () => ({
    checkUpdates: jest.fn((req, res) => res.status(200).json([])),
    startUpdate: jest.fn((req, res) => res.status(200).json({ success: true })),
    streamProgress: jest.fn((req, res) => res.status(200).end())
}));

jest.mock('../../controllers/reconController', () => ({
    startRecon: jest.fn((req, res) => res.status(200).json({ success: true })),
    streamReconProgress: jest.fn((req, res) => res.status(200).end()),
    startSubdomain: jest.fn((req, res) => res.status(200).json({ success: true, module: 'subdomain' })),
    startVhost: jest.fn((req, res) => res.status(200).json({ success: true, module: 'vhost' })),
    startPorts: jest.fn((req, res) => res.status(200).json({ success: true, module: 'ports' })),
    startHttpx: jest.fn((req, res) => res.status(200).json({ success: true, module: 'httpx' }))
}));

const app = express();
app.use(express.json());
app.use('/api/scan', routes);

describe('API Rotaları (index.js) Güvenlik ve Mantık Testleri', () => {
    beforeEach(() => { jest.clearAllMocks(); });

    test('GET /api/scan/start - Taramayı başlatıp 200 OK dönmeli', async () => {
        const response = await request(app).get('/api/scan/start').set('X-Assassin-ID', 'GHOST-AGENT');
        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);
    });

    test('GET /api/scan/operations/history - Geçmiş taramaları başarıyla getirmeli', async () => {
        const response = await request(app).get('/api/scan/operations/history').set('X-Assassin-ID', 'GHOST-AGENT');
        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);
    });

    test('GET /api/scan/:id - Spesifik bir taramanın detaylarını getirmeli', async () => {
        const response = await request(app).get('/api/scan/detay-123').set('X-Assassin-ID', 'GHOST-AGENT');
        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);
    });

    test('POST /api/scan/recon/subdomain - Alt alan modulunu baslatmali', async () => {
        const response = await request(app).post('/api/scan/recon/subdomain').send({ domains: ['tesla.com'] });
        expect(response.status).toBe(200);
        expect(response.body.module).toBe('subdomain');
    });

    test('POST /api/scan/recon/vhost - VHost modulunu baslatmali', async () => {
        const response = await request(app).post('/api/scan/recon/vhost').send({ domain: 'tesla.com' });
        expect(response.status).toBe(200);
        expect(response.body.module).toBe('vhost');
    });

    test('POST /api/scan/recon/ports - Port modulunu baslatmali', async () => {
        const response = await request(app).post('/api/scan/recon/ports').send({ hosts: ['1.2.3.4'] });
        expect(response.status).toBe(200);
        expect(response.body.module).toBe('ports');
    });

    test('POST /api/scan/recon/httpx - HTTPX modulunu baslatmali', async () => {
        const response = await request(app).post('/api/scan/recon/httpx').send({ hosts: ['api.tesla.com'] });
        expect(response.status).toBe(200);
        expect(response.body.module).toBe('httpx');
    });
});