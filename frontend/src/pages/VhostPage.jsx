import React, { useState } from 'react';
import { useReconStream } from '../hooks/useReconStream';
import {
    StealthPicker, FileNameModal, LiveTerminal, ResultsPanels, ErrorBox
} from '../components/recon/ReconUI';

// MODUL 2 — VHOST FUZZER (tek domain)
const VhostPage = () => {
    const [domain, setDomain] = useState('');
    const [vhostMaxWords, setVhostMaxWords] = useState(2000);
    const [stealth, setStealth] = useState('stealth');
    const [askName, setAskName] = useState(false);

    const { loading, error, logs, results, run, setError } = useReconStream();

    const handleStart = () => {
        setError(null);
        if (!domain.trim()) return setError('Hedef domain belirtmelisin (orn: tesla.com)');
        setAskName(true);
    };

    const start = (fileName) => {
        setAskName(false);
        run({
            endpoint: '/recon/vhost',
            initialMessage: `VHost fuzzing hazirlaniyor... (${domain.trim()})`,
            body: { domain: domain.trim(), vhostMaxWords, stealth, fileName }
        });
    };

    return (
        <div className="p-10 w-full max-w-5xl mx-auto animate-in fade-in zoom-in duration-500">
            <h1 className="text-3xl font-black text-amber-400 tracking-widest uppercase mb-2">VHost Fuzzer</h1>
            <p className="text-zinc-500 font-mono text-sm mb-10">
                ffuf-stili Host header fuzzing. Auto-calibration (catch-all baseline) + adaptive throttling.
            </p>

            <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
                <input type="text" value={domain} onChange={(e) => setDomain(e.target.value)}
                    placeholder="Hedef domain (orn: tesla.com)"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-white font-mono focus:outline-none focus:border-amber-500 transition-colors" />
                <div className="flex items-center gap-3 mt-4">
                    <span className="text-zinc-400 font-mono text-xs tracking-wider whitespace-nowrap">VHOST WORDS</span>
                    <input type="number" value={vhostMaxWords} onChange={(e) => setVhostMaxWords(Number(e.target.value) || 2000)}
                        min={100} max={20000} step={500}
                        className="w-28 bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none focus:border-amber-500" />
                </div>
            </div>

            <StealthPicker value={stealth} onChange={setStealth} />

            <div className="mb-8">
                <button onClick={handleStart} disabled={loading}
                    className="w-full bg-amber-600 hover:bg-amber-500 text-white py-4 rounded-lg font-bold tracking-widest disabled:opacity-50 transition-colors">
                    {loading ? 'FUZZING DEVAM EDIYOR...' : 'VHOST FUZZING BASLAT'}
                </button>
            </div>

            <FileNameModal isOpen={askName} onCancel={() => setAskName(false)} onConfirm={start} accent="amber"
                defaultName={domain ? `vhost_${domain.replace(/[^a-z0-9]/gi, '_')}` : `vhost_${Date.now()}`} />

            <ErrorBox error={error} />
            <LiveTerminal logs={logs} accent="amber" />
            <ResultsPanels results={results} />
        </div>
    );
};

export default VhostPage;
