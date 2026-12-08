// reconController modul handler'lari (subdomain / vhost / ports) icin
// SADECE anlik istek sozlesmesi test edilir (arka plan is + SSE degil).
// Tum agir servisler mock'lanir; network'e cikilmaz.

jest.mock('../../services/osint', () => ({
    gatherOsint: jest.fn(async () => []),
    probeAllHosts: jest.fn(async () => [])
}));
jest.mock('../../services/activeRecon', () => ({
    runActiveRecon: jest.fn(async () => ({ hosts: [], errorStats: {}, total: 0 }))
}));
jest.mock('../../services/vhostScanner', () => ({
    runVhostScan: jest.fn(async () => [])
}));
jest.mock('../../services/portScanner', () => ({
    runPortScan: jest.fn(async () => [])
}));
jest.mock('../../services/reportWriter', () => ({
    saveAttackSurfaceReport: jest.fn(() => ({ filePath: 'x', fileName: 'x.txt' }))
}));
jest.mock('../../services/historyStore', () => ({
    addLog: jest.fn(),
    writeScanDetails: jest.fn()
}));

const recon = require('../reconController');

const mockRes = () => {
    const res = {};
    res.statusCode = 200;
    res.body = null;
    res.status = jest.fn((c) => { res.statusCode = c; return res; });
    res.json = jest.fn((b) => { res.body = b; return res; });
    return res;
};

describe('reconController modul handler istek sozlesmesi', () => {
    test('startSubdomain - domain yoksa 400 doner', async () => {
        const res = mockRes();
        await recon.startSubdomain({ body: {}, headers: {} }, res);
        expect(res.statusCode).toBe(400);
    });

    test('startSubdomain - gecerli domain ile 200 accepted doner', async () => {
        const res = mockRes();
        await recon.startSubdomain({ body: { domains: ['tesla.com'] }, headers: {} }, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.accepted).toBe(true);
    });

    test('startVhost - domain yoksa 400 doner', async () => {
        const res = mockRes();
        await recon.startVhost({ body: {}, headers: {} }, res);
        expect(res.statusCode).toBe(400);
    });

    test('startVhost - gecerli domain ile 200 accepted doner', async () => {
        const res = mockRes();
        await recon.startVhost({ body: { domain: 'tesla.com' }, headers: {} }, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.accepted).toBe(true);
    });

    test('startPorts - host yoksa 400 doner', async () => {
        const res = mockRes();
        await recon.startPorts({ body: {}, headers: {} }, res);
        expect(res.statusCode).toBe(400);
    });

    test('startPorts - gecerli host ile 200 accepted doner', async () => {
        const res = mockRes();
        await recon.startPorts({ body: { hosts: ['1.2.3.4'] }, headers: {} }, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.accepted).toBe(true);
    });

    test('startHttpx - host yoksa 400 doner', async () => {
        const res = mockRes();
        await recon.startHttpx({ body: {}, headers: {} }, res);
        expect(res.statusCode).toBe(400);
    });

    test('startHttpx - gecerli host ile 200 accepted doner', async () => {
        const res = mockRes();
        await recon.startHttpx({ body: { hosts: ['api.tesla.com'] }, headers: {} }, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.accepted).toBe(true);
    });
});
