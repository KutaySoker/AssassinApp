import { useRef, useState, useEffect, useCallback } from 'react';

const API = 'http://localhost:3000/api/scan';

/**
 * Recon modullerinin ortak SSE + POST akisi.
 * Saglik kontrolu -> SSE dinleyici ac -> POST gonder -> canli log/sonuc topla.
 *
 * run({ endpoint, body }) cagirilir. endpoint ornek: '/recon/subdomain'.
 * Backend her modulde ayni '/recon/stream' uzerinden yayin yapar.
 */
export function useReconStream() {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [logs, setLogs] = useState([]);
    const [results, setResults] = useState(null);
    const eventSourceRef = useRef(null);

    useEffect(() => () => { if (eventSourceRef.current) eventSourceRef.current.close(); }, []);

    const reset = useCallback(() => {
        setError(null);
        setResults(null);
        setLogs([]);
    }, []);

    const run = useCallback(async ({ endpoint, body, initialMessage }) => {
        setError(null);
        setResults(null);
        setLoading(true);
        setLogs([{ status: 'info', message: initialMessage || 'Operasyon hazirlaniyor...' }]);

        const agentId = localStorage.getItem('assassin_agent_id') || 'GHOST-AGENT';

        // 1) Backend ayakta mi? (yoksa SSE asilir)
        try {
            const ping = await fetch(`${API.replace('/scan', '')}/health`, { method: 'GET' });
            if (!ping.ok) throw new Error('health endpoint cevap vermedi');
        } catch (err) {
            setError('Backend sunucusuna baglanilamadi (port 3000). Yeni terminal ac: "cd backend && npm start", sonra tekrar dene.');
            setLogs(prev => [...prev, { status: 'error', message: '[HATA] Backend ayakta degil. "cd backend && npm start" calistir.' }]);
            setLoading(false);
            return;
        }

        // 2) SSE — once dinleyiciyi ac, sonra POST gonder
        if (eventSourceRef.current) eventSourceRef.current.close();
        const es = new EventSource(`${API}/recon/stream`);
        eventSourceRef.current = es;

        es.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                setLogs(prev => [...prev, data]);
                if (data.status === 'completed' && data.payload) {
                    setResults(data.payload);
                    setLoading(false);
                    es.close();
                }
                if (data.status === 'error') {
                    setError(data.message || 'Bir hata olustu');
                    setLoading(false);
                    es.close();
                }
            } catch (e) { /* ignore parse errors */ }
        };
        es.onerror = () => { /* kopma: completed zaten geldiyse sorun yok */ };

        // 3) Modulu baslat
        try {
            const res = await fetch(`${API}${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Assassin-ID': agentId },
                body: JSON.stringify(body)
            });
            if (!res.ok) {
                const errText = await res.text().catch(() => '');
                setError(`Backend ${res.status} dondu. ${errText.slice(0, 200)}`);
                setLogs(prev => [...prev, { status: 'error', message: `[HATA] HTTP ${res.status} — endpoint bulunamadi veya backend cokmus olabilir.` }]);
                setLoading(false);
                es.close();
                return;
            }
            const data = await res.json();
            if (!data.success) {
                setError(data.error || 'Operasyon baslatilamadi.');
                setLoading(false);
                es.close();
            }
        } catch (err) {
            setError(`Istek gonderilemedi: ${err.message}. Backend hala calisiyor mu?`);
            setLogs(prev => [...prev, { status: 'error', message: `[HATA] fetch fail: ${err.message}` }]);
            setLoading(false);
            es.close();
        }
    }, []);

    return { loading, error, logs, results, run, reset, setError };
}

export { API };
