import React, { useState } from 'react';
import { useReconStream } from '../hooks/useReconStream';
import {
    Toggle, StealthPicker, FileNameModal, LiveTerminal, ResultsPanels, ErrorBox
} from '../components/recon/ReconUI';

// MODUL 1 — ALT ALAN TARAMA (OSINT + Active DNS + opsiyonel HTTP probe)
const SubdomainPage = () => {
    const [mode, setMode] = useState('single'); // 'single' | 'bulk'
    const [singleDomain, setSingleDomain] = useState('');
    const [bulkText, setBulkText] = useState('');
    const [bulkFileName, setBulkFileName] = useState('');
    const [stealth, setStealth] = useState('stealth');
    const [doProbe, setDoProbe] = useState(true);
    const [askName, setAskName] = useState(false);

    const { loading, error, logs, results, run, setError } = useReconStream();

    const parseTargets = () => mode === 'single'
        ? (singleDomain.trim() ? [singleDomain.trim()] : [])
        : bulkText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    const handleFileUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setBulkFileName(file.name);
        const reader = new FileReader();
        reader.onload = (ev) => setBulkText(ev.target?.result || '');
        reader.readAsText(file);
    };

    const handleStart = () => {
        setError(null);
        if (parseTargets().length === 0) {
            return setError(mode === 'single' ? 'Hedef domain belirtmelisin (orn: tesla.com)' : 'En az bir domain girmelisin.');
        }
        setAskName(true);
    };

    const start = (fileName) => {
        setAskName(false);
        const targets = parseTargets();
        run({
            endpoint: '/recon/subdomain',
            initialMessage: `Alt alan taramasi hazirlaniyor... (${targets.length} hedef)`,
            body: { domains: targets, stealth, doProbe, fileName }
        });
    };

    return (
        <div className="p-10 w-full max-w-5xl mx-auto animate-in fade-in zoom-in duration-500">
            <h1 className="text-3xl font-black text-purple-400 tracking-widest uppercase mb-2">Alt Alan Tarama</h1>
            <p className="text-zinc-500 font-mono text-sm mb-10">
                8 kaynak OSINT + saf Node.js DNS brute-force + permutasyon. Opsiyonel HTTP canlilik testi.
            </p>

            <div className="flex gap-3 mb-6">
                {['single', 'bulk'].map(m => (
                    <button key={m} onClick={() => setMode(m)}
                        className={`flex-1 py-3 px-4 rounded-lg font-mono text-xs tracking-widest uppercase transition-all border ${
                            mode === m ? 'bg-purple-900/20 border-purple-500/50 text-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.15)]'
                                       : 'bg-black border-zinc-800 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300'}`}>
                        {m === 'single' ? 'Tek Domain' : 'Toplu (TXT yukle)'}
                    </button>
                ))}
            </div>

            <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
                {mode === 'single' ? (
                    <input type="text" value={singleDomain} onChange={(e) => setSingleDomain(e.target.value)}
                        placeholder="Hedef domain (orn: tesla.com)"
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-white font-mono focus:outline-none focus:border-purple-500 transition-colors" />
                ) : (
                    <div className="flex flex-col gap-3">
                        <div className="flex gap-3">
                            <label className="cursor-pointer flex-1 bg-zinc-900 border border-zinc-700 hover:border-purple-500 transition-colors rounded-lg px-4 py-3 font-mono text-sm text-zinc-300 flex items-center justify-between">
                                <span className="truncate">{bulkFileName ? `dosya: ${bulkFileName}` : 'TXT dosya yukle (her satira bir domain)'}</span>
                                <span className="text-purple-400 text-xs">SEC</span>
                                <input type="file" accept=".txt,text/plain" onChange={handleFileUpload} className="hidden" />
                            </label>
                            {bulkText && <button onClick={() => { setBulkText(''); setBulkFileName(''); }} className="px-4 py-3 text-zinc-500 hover:text-red-400 border border-zinc-800 hover:border-red-500/50 rounded-lg text-xs font-mono">TEMIZLE</button>}
                        </div>
                        <textarea value={bulkText} onChange={(e) => setBulkText(e.target.value)} rows={6}
                            placeholder={'Veya dogrudan yapistir:\ntesla.com\nnvidia.com'}
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-white font-mono text-sm focus:outline-none focus:border-purple-500 transition-colors resize-none" />
                        {bulkText && <div className="text-zinc-600 font-mono text-[10px]">{bulkText.split(/\r?\n/).filter(l => l.trim()).length} domain hazir</div>}
                    </div>
                )}
            </div>

            <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
                <Toggle label="HTTP CANLILIK TESTI (PROBE)" checked={doProbe} onChange={setDoProbe} color="purple" />
            </div>

            <StealthPicker value={stealth} onChange={setStealth} />

            <div className="mb-8">
                <button onClick={handleStart} disabled={loading}
                    className="w-full bg-purple-600 hover:bg-purple-500 text-white py-4 rounded-lg font-bold tracking-widest disabled:opacity-50 transition-colors">
                    {loading ? 'OPERASYON DEVAM EDIYOR...' : 'ALT ALAN TARAMASINI BASLAT'}
                </button>
            </div>

            <FileNameModal isOpen={askName} onCancel={() => setAskName(false)} onConfirm={start}
                defaultName={mode === 'single' && singleDomain ? `subdomain_${singleDomain.replace(/[^a-z0-9]/gi, '_')}` : `subdomain_bulk_${Date.now()}`} />

            <ErrorBox error={error} />
            <LiveTerminal logs={logs} accent="purple" />
            <ResultsPanels results={results} />
        </div>
    );
};

export default SubdomainPage;
