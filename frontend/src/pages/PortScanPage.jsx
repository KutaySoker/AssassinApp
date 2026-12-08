import React, { useState } from 'react';
import { useReconStream } from '../hooks/useReconStream';
import {
    StealthPicker, PortRangePicker, FileNameModal, LiveTerminal, ResultsPanels, ErrorBox
} from '../components/recon/ReconUI';

// MODUL 3 — PORT TARAMA (NAABU) — host/IP listesi
const PortScanPage = () => {
    const [hostsText, setHostsText] = useState('');
    const [fileName2, setFileName2] = useState('');
    const [stealth, setStealth] = useState('stealth');
    const [portRange, setPortRange] = useState('top100');
    const [askName, setAskName] = useState(false);

    const { loading, error, logs, results, run, setError } = useReconStream();

    const parseHosts = () => hostsText.split(/[\r\n,]+/).map(h => h.trim()).filter(Boolean);

    const handleFileUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setFileName2(file.name);
        const reader = new FileReader();
        reader.onload = (ev) => setHostsText(ev.target?.result || '');
        reader.readAsText(file);
    };

    const handleStart = () => {
        setError(null);
        if (parseHosts().length === 0) return setError('En az bir host/IP girmelisin (her satira bir tane).');
        setAskName(true);
    };

    const start = (fileName) => {
        setAskName(false);
        const hosts = parseHosts();
        run({
            endpoint: '/recon/ports',
            initialMessage: `Port taramasi hazirlaniyor... (${hosts.length} host)`,
            body: { hosts, stealth, portRange, fileName }
        });
    };

    return (
        <div className="p-10 w-full max-w-5xl mx-auto animate-in fade-in zoom-in duration-500">
            <h1 className="text-3xl font-black text-cyan-400 tracking-widest uppercase mb-2">Port Tarama (Naabu)</h1>
            <p className="text-zinc-500 font-mono text-sm mb-10">
                Naabu-stili 2-asamali TCP connect + banner grabbing. Adaptive concurrency + circuit breaker.
            </p>

            <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
                <div className="flex gap-3 mb-3">
                    <label className="cursor-pointer flex-1 bg-zinc-900 border border-zinc-700 hover:border-cyan-500 transition-colors rounded-lg px-4 py-3 font-mono text-sm text-zinc-300 flex items-center justify-between">
                        <span className="truncate">{fileName2 ? `dosya: ${fileName2}` : 'TXT dosya yukle (her satira bir host/IP)'}</span>
                        <span className="text-cyan-400 text-xs">SEC</span>
                        <input type="file" accept=".txt,text/plain" onChange={handleFileUpload} className="hidden" />
                    </label>
                    {hostsText && <button onClick={() => { setHostsText(''); setFileName2(''); }} className="px-4 py-3 text-zinc-500 hover:text-red-400 border border-zinc-800 hover:border-red-500/50 rounded-lg text-xs font-mono">TEMIZLE</button>}
                </div>
                <textarea value={hostsText} onChange={(e) => setHostsText(e.target.value)} rows={6}
                    placeholder={'Host / IP listesi (her satira bir tane):\napi.tesla.com\n1.2.3.4\nvpn.tesla.com'}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-white font-mono text-sm focus:outline-none focus:border-cyan-500 transition-colors resize-none" />
                {hostsText && <div className="text-zinc-600 font-mono text-[10px] mt-2">{parseHosts().length} host hazir</div>}
            </div>

            <PortRangePicker value={portRange} onChange={setPortRange} />
            <StealthPicker value={stealth} onChange={setStealth} />

            <div className="mb-8">
                <button onClick={handleStart} disabled={loading}
                    className="w-full bg-cyan-600 hover:bg-cyan-500 text-white py-4 rounded-lg font-bold tracking-widest disabled:opacity-50 transition-colors">
                    {loading ? 'TARAMA DEVAM EDIYOR...' : 'PORT TARAMASINI BASLAT'}
                </button>
            </div>

            <FileNameModal isOpen={askName} onCancel={() => setAskName(false)} onConfirm={start} accent="cyan"
                defaultName={`ports_${Date.now()}`} />

            <ErrorBox error={error} />
            <LiveTerminal logs={logs} accent="cyan" />
            <ResultsPanels results={results} />
        </div>
    );
};

export default PortScanPage;
