import React, { useState, useEffect, useRef } from 'react';

const API = 'http://localhost:3000/api/scan';

// --- KUCUK YARDIMCI BILESENLER ---

const Toggle = ({ label, checked, onChange, color = 'purple' }) => {
    const colorMap = {
        purple: 'bg-purple-600 border-purple-500',
        cyan: 'bg-cyan-600 border-cyan-500',
        amber: 'bg-amber-600 border-amber-500'
    };
    return (
        <label className="flex items-center gap-3 cursor-pointer select-none">
            <div
                onClick={() => onChange(!checked)}
                className={`w-11 h-6 rounded-full border transition-colors duration-200 relative ${
                    checked ? colorMap[color] : 'bg-zinc-900 border-zinc-700'
                }`}
            >
                <div
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all duration-200 ${
                        checked ? 'left-[22px]' : 'left-0.5'
                    }`}
                />
            </div>
            <span className="text-zinc-300 font-mono text-xs tracking-wider">{label}</span>
        </label>
    );
};

const FileNameModal = ({ isOpen, onCancel, onConfirm, defaultName }) => {
    const [name, setName] = useState(defaultName || `recon-${Date.now()}`);
    useEffect(() => { if (isOpen) setName(defaultName || `recon-${Date.now()}`); }, [isOpen, defaultName]);

    if (!isOpen) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-300">
            <div className="bg-[#0a0a0a] border border-purple-500/50 rounded-xl shadow-[0_0_50px_rgba(168,85,247,0.2)] w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-300">
                <div className="p-6 border-b border-zinc-800 bg-zinc-900/30">
                    <h2 className="text-xl font-black tracking-widest text-purple-400">RAPOR DOSYA ADI</h2>
                    <p className="text-zinc-500 font-mono text-xs mt-1">
                        Saldiri yuzeyi raporu "Attack Surfaces/" klasorune bu isimle kaydedilecek.
                    </p>
                </div>
                <div className="p-6">
                    <input
                        autoFocus
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') onConfirm(name); }}
                        placeholder="ornek: tesla-sirket-recon"
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-white font-mono focus:outline-none focus:border-purple-500 transition-colors"
                    />
                    <p className="text-zinc-600 font-mono text-[10px] mt-2">
                        .txt uzantisi otomatik eklenir. Gecersiz karakterler temizlenir. Ayni isim varsa "-2" eklenir.
                    </p>
                </div>
                <div className="p-4 border-t border-zinc-800 bg-zinc-900/20 flex justify-end gap-3">
                    <button
                        onClick={onCancel}
                        className="px-4 py-2 text-zinc-400 hover:text-white font-mono text-xs tracking-wider border border-zinc-800 rounded transition-colors"
                    >
                        VAZGEC
                    </button>
                    <button
                        onClick={() => onConfirm(name)}
                        className="px-6 py-2 bg-purple-600 hover:bg-purple-500 text-white font-bold tracking-wider text-xs rounded transition-colors"
                    >
                        OPERASYONU BASLAT
                    </button>
                </div>
            </div>
        </div>
    );
};

// --- ANA SAYFA ---

const ReconPage = () => {
    const [mode, setMode] = useState('single'); // 'single' | 'bulk'
    const [singleDomain, setSingleDomain] = useState('');
    const [bulkText, setBulkText] = useState('');
    const [bulkFileName, setBulkFileName] = useState('');

    const [enableVhost, setEnableVhost] = useState(true);
    const [enablePorts, setEnablePorts] = useState(true);
    const [vhostMaxWords, setVhostMaxWords] = useState(2000);
    const [stealth, setStealth] = useState('stealth'); // 'fast' | 'stealth' | 'paranoid'
    const [portRange, setPortRange] = useState('top100'); // 'top100' | 'top1000' | 'all'

    const [askName, setAskName] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [logs, setLogs] = useState([]);
    const [results, setResults] = useState(null);

    const terminalEndRef = useRef(null);
    const eventSourceRef = useRef(null);
    useEffect(() => { terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [logs]);

    const parseTargets = () => {
        if (mode === 'single') {
            return singleDomain.trim() ? [singleDomain.trim()] : [];
        }
        return bulkText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    };

    const handleFileUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setBulkFileName(file.name);
        const reader = new FileReader();
        reader.onload = (ev) => setBulkText(ev.target?.result || '');
        reader.readAsText(file);
    };

    const handleStartClick = () => {
        setError(null);
        const targets = parseTargets();
        if (targets.length === 0) {
            return setError(mode === 'single'
                ? 'Hedef domain belirtmelisin (orn: tesla.com)'
                : 'En az bir domain girmelisin (her satira bir domain).');
        }
        setAskName(true);
    };

    const startRecon = async (fileName) => {
        setAskName(false);
        const targets = parseTargets();
        setLoading(true);
        setResults(null);
        setLogs([{ status: 'info', message: `Operasyon hazirlaniyor... (${targets.length} hedef)` }]);

        const agentId = localStorage.getItem('assassin_agent_id') || 'GHOST-AGENT';

        // 1) Once backend'in ayakta oldugunu kontrol et — yoksa SSE asilir
        try {
            const ping = await fetch(`${API.replace('/scan', '')}/health`, { method: 'GET' });
            if (!ping.ok) throw new Error('health endpoint cevap vermedi');
        } catch (err) {
            setError(
                'Backend sunucusuna baglanilamadi (port 3000). ' +
                'Yeni terminal ac: "cd backend && npm start" komutunu calistir, sonra tekrar dene.'
            );
            setLogs(prev => [...prev, {
                status: 'error',
                message: '[HATA] Backend ayakta degil. "cd backend && npm start" calistir.'
            }]);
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

        es.onerror = () => {
            // SSE kopmasi: arka plan tamamlandiysa "completed" zaten geldi.
            // Aksi halde sessizce devam et — fetch sonucu hatayi yakalar.
        };

        // 3) Recon'u baslat
        try {
            const res = await fetch(`${API}/recon/start`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Assassin-ID': agentId },
                body: JSON.stringify({
                    domains: targets,
                    enableVhost,
                    enablePorts,
                    vhostMaxWords,
                    stealth,
                    portRange,
                    fileName
                })
            });

            if (!res.ok) {
                const errText = await res.text().catch(() => '');
                setError(`Backend ${res.status} dondu. ${errText.slice(0, 200)}`);
                setLogs(prev => [...prev, {
                    status: 'error',
                    message: `[HATA] HTTP ${res.status} — endpoint bulunamadi veya backend cokmus olabilir.`
                }]);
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
            setError(`Istek gonderilemedi: ${err.message}. Backend hala calisyor mu?`);
            setLogs(prev => [...prev, {
                status: 'error',
                message: `[HATA] fetch fail: ${err.message}`
            }]);
            setLoading(false);
            es.close();
        }
    };

    const colorOf = (log) => {
        if (log.status === 'found') return 'text-green-400 font-bold';
        if (log.status === 'error') return 'text-red-500';
        if (log.status === 'completed') return 'text-cyan-400 font-bold';
        if (log.status === 'info') {
            const m = log.message || '';
            if (m.includes('YAVASLA') || m.includes('CIRCUIT BREAK')) return 'text-orange-400 font-bold';
            if (m.includes('WAF/rate-limit')) return 'text-red-400 font-bold';
            if (m.includes('HIZLAN')) return 'text-emerald-400';
            if (m.includes('Baseline RT')) return 'text-cyan-300 font-bold';
            return 'text-purple-300';
        }
        return 'text-zinc-500';
    };

    const renderLogText = (log) => {
        if (log.message) return log.message;
        if (log.data?.vhost) return `VHOST -> ${log.data.url} [${log.data.httpStatus}] Length=${log.data.length}`;
        if (log.data?.port) return `PORT  -> ${log.data.host}:${log.data.portNumber} ${log.data.service}${log.data.banner ? ' | ' + log.data.banner : ''}`;
        if (log.data?.subdomain) return `${log.data.subdomain} -> [${(log.data.ips || []).join(', ')}]`;
        if (log.data?.url) return `${log.data.url} [HTTP ${log.data.httpStatus}]`;
        return '';
    };

    return (
        <div className="p-10 w-full max-w-5xl mx-auto animate-in fade-in zoom-in duration-500">
            <h1 className="text-3xl font-black text-purple-400 tracking-widest uppercase mb-2">Saldiri Yuzeyi Cikarici</h1>
            <p className="text-zinc-500 font-mono text-sm mb-10">
                OSINT + Active DNS Permutation + VHost Fuzzing + Port Tarama. Sonuclar TXT olarak kaydedilir.
            </p>

            {/* MODE SECICI */}
            <div className="flex gap-3 mb-6">
                <button
                    onClick={() => setMode('single')}
                    className={`flex-1 py-3 px-4 rounded-lg font-mono text-xs tracking-widest uppercase transition-all border ${
                        mode === 'single'
                            ? 'bg-purple-900/20 border-purple-500/50 text-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.15)]'
                            : 'bg-black border-zinc-800 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300'
                    }`}
                >
                    Tek Domain
                </button>
                <button
                    onClick={() => setMode('bulk')}
                    className={`flex-1 py-3 px-4 rounded-lg font-mono text-xs tracking-widest uppercase transition-all border ${
                        mode === 'bulk'
                            ? 'bg-purple-900/20 border-purple-500/50 text-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.15)]'
                            : 'bg-black border-zinc-800 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300'
                    }`}
                >
                    Toplu (TXT yukle)
                </button>
            </div>

            {/* GIRDI ALANI */}
            <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
                {mode === 'single' ? (
                    <input
                        type="text"
                        value={singleDomain}
                        onChange={(e) => setSingleDomain(e.target.value)}
                        placeholder="Hedef domain (orn: tesla.com)"
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-white font-mono focus:outline-none focus:border-purple-500 transition-colors"
                    />
                ) : (
                    <div className="flex flex-col gap-3">
                        <div className="flex gap-3">
                            <label className="cursor-pointer flex-1 bg-zinc-900 border border-zinc-700 hover:border-purple-500 transition-colors rounded-lg px-4 py-3 font-mono text-sm text-zinc-300 flex items-center justify-between">
                                <span className="truncate">{bulkFileName ? `dosya: ${bulkFileName}` : 'TXT dosya yukle (her satira bir domain)'}</span>
                                <span className="text-purple-400 text-xs">SEC</span>
                                <input type="file" accept=".txt,text/plain" onChange={handleFileUpload} className="hidden" />
                            </label>
                            {bulkText && (
                                <button
                                    onClick={() => { setBulkText(''); setBulkFileName(''); }}
                                    className="px-4 py-3 text-zinc-500 hover:text-red-400 border border-zinc-800 hover:border-red-500/50 rounded-lg text-xs font-mono"
                                >
                                    TEMIZLE
                                </button>
                            )}
                        </div>
                        <textarea
                            value={bulkText}
                            onChange={(e) => setBulkText(e.target.value)}
                            placeholder={'Veya dogrudan yapistir:\ntesla.com\nnvidia.com\nopenai.com'}
                            rows={6}
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-white font-mono text-sm focus:outline-none focus:border-purple-500 transition-colors resize-none"
                        />
                        {bulkText && (
                            <div className="text-zinc-600 font-mono text-[10px]">
                                {bulkText.split(/\r?\n/).filter(l => l.trim()).length} domain hazir
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* MODUL TOGGLE'LARI */}
            <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6 grid grid-cols-1 md:grid-cols-3 gap-6">
                <Toggle label="VHOST FUZZING" checked={enableVhost} onChange={setEnableVhost} color="purple" />
                <Toggle label="PORT TARAMA" checked={enablePorts} onChange={setEnablePorts} color="cyan" />
                <div className="flex items-center gap-3">
                    <span className="text-zinc-400 font-mono text-xs tracking-wider whitespace-nowrap">VHOST WORDS</span>
                    <input
                        type="number"
                        value={vhostMaxWords}
                        onChange={(e) => setVhostMaxWords(Number(e.target.value) || 2000)}
                        min={100}
                        max={20000}
                        step={500}
                        disabled={!enableVhost}
                        className="w-24 bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none focus:border-purple-500 disabled:opacity-30"
                    />
                </div>
            </div>

            {/* STEALTH MODU SECICI */}
            <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
                <div className="flex items-center justify-between mb-3">
                    <div>
                        <h3 className="text-zinc-300 font-mono text-xs tracking-widest uppercase mb-1">Stealth Profili</h3>
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <StealthOption
                        active={stealth === 'fast'}
                        onClick={() => setStealth('fast')}
                        title="HIZLI"
                        subtitle="50 paralel | jitter yok | rate limit yok"
                        warning="Bot olarak isaretlenebilir"
                        color="amber"
                    />
                    <StealthOption
                        active={stealth === 'stealth'}
                        onClick={() => setStealth('stealth')}
                        title="SESSIZ"
                        subtitle="20 paralel | 80-400ms jitter | 18 rps"
                        warning="Onerilen — 2000 word ~2 dk"
                        color="purple"
                    />
                    <StealthOption
                        active={stealth === 'paranoid'}
                        onClick={() => setStealth('paranoid')}
                        title="PARANOID"
                        subtitle="5 paralel | 600-2500ms jitter | 3 rps"
                        warning="Ban sonrasi kurtarma"
                        color="cyan"
                    />
                </div>
            </div>

            {/* PORT RANGE SECICI */}
            {enablePorts && (
                <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
                    <div className="flex items-center justify-between mb-3">
                        <div>
                            <h3 className="text-zinc-300 font-mono text-xs tracking-widest uppercase mb-1">Port Tarama Kapsami</h3>
                        </div>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                        <StealthOption
                            active={portRange === 'top100'}
                            onClick={() => setPortRange('top100')}
                            title="TOP 100"
                            subtitle="Naabu default seti"
                            warning="Hizli — host basi ~5 sn"
                            color="cyan"
                        />
                        <StealthOption
                            active={portRange === 'top1000'}
                            onClick={() => setPortRange('top1000')}
                            title="TOP 1000"
                            subtitle="Yaygin web/admin/db/devops"
                            warning="Orta — host basi ~30 sn"
                            color="purple"
                        />
                        <StealthOption
                            active={portRange === 'all'}
                            onClick={() => setPortRange('all')}
                            title="TUM 65535"
                            subtitle="Full port scan"
                            warning="Yavas — host basi ~10-15 dk"
                            color="amber"
                        />
                    </div>
                </div>
            )}

            {/* BASLAT BUTONU */}
            <div className="mb-8">
                <button
                    onClick={handleStartClick}
                    disabled={loading}
                    className="w-full bg-purple-600 hover:bg-purple-500 text-white py-4 rounded-lg font-bold tracking-widest disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                >
                    {loading ? 'OPERASYON DEVAM EDIYOR...' : 'OPERASYONU BASLAT'}
                </button>
            </div>

            <FileNameModal
                isOpen={askName}
                onCancel={() => setAskName(false)}
                onConfirm={startRecon}
                defaultName={
                    mode === 'single' && singleDomain
                        ? `recon_${singleDomain.replace(/[^a-z0-9]/gi, '_')}_${Date.now()}`
                        : `recon_bulk_${Date.now()}`
                }
            />

            {error && (
                <div className="text-red-500 font-mono mb-4 p-4 border border-red-500/30 bg-red-900/10 rounded-lg">
                    {error}
                </div>
            )}

            {/* CANLI TERMINAL */}
            {logs.length > 0 && (
                <div className="mb-8 animate-in slide-in-from-top-4 duration-500">
                    <div className="flex items-center justify-between mb-2">
                        <h3 className="text-purple-400 font-mono text-xs tracking-widest uppercase">CANLI TERMINAL</h3>
                        <span className="text-zinc-600 font-mono text-[10px]">{logs.length} olay</span>
                    </div>
                    <div className="bg-black border border-purple-500/20 rounded-xl p-4 h-72 overflow-y-auto font-mono text-xs custom-scrollbar pr-2">
                        {logs.map((log, i) => (
                            <div key={i} className={`mb-1 ${colorOf(log)}`}>
                                <span className="opacity-50 mr-2">[{new Date().toLocaleTimeString()}]</span>
                                {renderLogText(log)}
                            </div>
                        ))}
                        <div ref={terminalEndRef} />
                    </div>
                </div>
            )}

            {/* SONUC PANELLERI */}
            {results && (
                <div className="flex flex-col gap-6">
                    {/* RAPOR INFO */}
                    {results.reportFile && (
                        <div className="bg-gradient-to-r from-purple-900/20 to-cyan-900/10 border border-purple-500/30 rounded-xl p-4 flex items-center gap-3">
                            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                            <div className="flex-1">
                                <div className="text-purple-300 font-mono text-xs tracking-widest uppercase">RAPOR KAYDEDILDI</div>
                                <div className="text-white font-mono text-sm mt-1">Attack Surfaces / {results.reportFile}</div>
                            </div>
                        </div>
                    )}

                    {/* SAYAC PANELI */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <StatBox label="Toplam Hedef" value={results.totalFound} color="purple" />
                        <StatBox label="HTTP Canli" value={results.aliveCount} color="green" />
                        <StatBox label="VHost Match" value={results.vhostCount} color="amber" />
                        <StatBox label="Acik Port" value={results.openPortCount} color="cyan" />
                    </div>

                    {/* CANLI HOST'LAR */}
                    {results?.aliveHosts?.length > 0 && (
                        <Section title="Canli Sistemler" subtitle={`${results.aliveCount} HTTP host`} color="purple">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {results.aliveHosts.map((host, idx) => (
                                    <div key={idx} className="bg-zinc-900/30 border border-zinc-800 hover:border-purple-500/50 transition-all p-3 rounded-lg">
                                        <a href={host.url} target="_blank" rel="noreferrer" className="text-purple-400 font-mono text-sm truncate block">
                                            {host.url}
                                        </a>
                                        <div className="flex justify-between items-center text-[10px] font-mono mt-1">
                                            <span className={host.status === 200 ? 'text-green-500' : 'text-amber-500'}>HTTP {host.status}</span>
                                            <span className="text-zinc-600 truncate max-w-[150px]">{host.server}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </Section>
                    )}

                    {/* VHOST KESIFLERI */}
                    {results?.vhosts?.length > 0 && (
                        <Section title="VHost Kesifleri" subtitle={`${results.vhostCount} match`} color="amber">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {results.vhosts.map((v, idx) => (
                                    <div key={idx} className="bg-zinc-900/30 border border-zinc-800 hover:border-amber-500/50 transition-all p-3 rounded-lg">
                                        <div className="text-amber-400 font-mono text-sm truncate">
                                            {v.vhost}.{v.baseDomain}
                                        </div>
                                        <div className="text-[10px] font-mono text-zinc-500 mt-1">
                                            via Host header on {v.baseDomain} | HTTP {v.status} | Length {v.length}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </Section>
                    )}

                    {/* ACIK PORTLAR */}
                    {results?.openPorts?.length > 0 && (
                        <Section title="Acik Portlar / Servisler" subtitle={`${results.openPortCount} port`} color="cyan">
                            <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar pr-2">
                                {results.openPorts.map((p, idx) => (
                                    <div key={idx} className="bg-zinc-900/30 border border-zinc-800 hover:border-cyan-500/50 transition-all p-3 rounded-lg flex justify-between items-center">
                                        <div>
                                            <span className="text-cyan-400 font-mono text-sm">{p.host}</span>
                                            <span className="text-zinc-500 font-mono text-sm">:{p.port}</span>
                                            <span className="ml-3 text-[10px] text-zinc-400 font-mono uppercase">{p.service}</span>
                                        </div>
                                        {p.banner && (
                                            <span className="text-[10px] text-zinc-600 font-mono truncate max-w-[40%]">{p.banner}</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </Section>
                    )}

                    {/* TUM SUBDOMAINLER (RAW) */}
                    {results?.rawSubdomains?.length > 0 && (
                        <Section title="Tum Kesfedilen Hedefler" subtitle={`${results.rawSubdomains.length} unique`} color="zinc">
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto font-mono text-xs text-zinc-500 custom-scrollbar pr-2">
                                {results.rawSubdomains.map((sub, i) => (
                                    <div key={i} className="truncate hover:text-zinc-300 transition-colors">{sub}</div>
                                ))}
                            </div>
                        </Section>
                    )}
                </div>
            )}
        </div>
    );
};

const StealthOption = ({ active, onClick, title, subtitle, warning, color }) => {
    const map = {
        amber:  active ? 'border-amber-500 bg-amber-900/20 text-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.2)]'   : 'border-zinc-800 hover:border-amber-500/40',
        purple: active ? 'border-purple-500 bg-purple-900/20 text-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.2)]' : 'border-zinc-800 hover:border-purple-500/40',
        cyan:   active ? 'border-cyan-500 bg-cyan-900/20 text-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.2)]'        : 'border-zinc-800 hover:border-cyan-500/40'
    };
    return (
        <button
            onClick={onClick}
            type="button"
            className={`text-left p-4 rounded-lg border transition-all duration-200 ${map[color]}`}
        >
            <div className={`font-mono text-sm font-black tracking-widest mb-1 ${active ? '' : 'text-zinc-400'}`}>
                {title}
            </div>
            <div className={`font-mono text-[10px] mb-2 ${active ? 'opacity-90' : 'text-zinc-600'}`}>
                {subtitle}
            </div>
            <div className={`font-mono text-[10px] ${active ? 'opacity-70' : 'text-zinc-700'}`}>
                {warning}
            </div>
        </button>
    );
};

const StatBox = ({ label, value, color }) => {
    const map = {
        purple: 'border-purple-500/30 text-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.1)]',
        green:  'border-green-500/30 text-green-400  shadow-[0_0_15px_rgba(34,197,94,0.1)]',
        amber:  'border-amber-500/30 text-amber-400  shadow-[0_0_15px_rgba(245,158,11,0.1)]',
        cyan:   'border-cyan-500/30 text-cyan-400    shadow-[0_0_15px_rgba(6,182,212,0.1)]'
    };
    return (
        <div className={`bg-black border ${map[color]} rounded-xl p-4 text-center`}>
            <div className="text-3xl font-black font-mono">{value ?? 0}</div>
            <div className="text-[10px] font-mono tracking-widest uppercase text-zinc-500 mt-1">{label}</div>
        </div>
    );
};

const Section = ({ title, subtitle, color, children }) => {
    const map = {
        purple: { border: 'border-purple-500/30', text: 'text-purple-400' },
        amber:  { border: 'border-amber-500/30', text: 'text-amber-400' },
        cyan:   { border: 'border-cyan-500/30', text: 'text-cyan-400' },
        zinc:   { border: 'border-zinc-800', text: 'text-zinc-400' }
    };
    const c = map[color] || map.purple;
    return (
        <div className={`bg-black border ${c.border} rounded-xl p-6`}>
            <div className="flex justify-between items-center border-b border-zinc-800 pb-3 mb-4">
                <h2 className={`text-lg font-bold uppercase tracking-tighter ${c.text}`}>{title}</h2>
                <span className={`${c.text} font-mono text-xs`}>{subtitle}</span>
            </div>
            {children}
        </div>
    );
};

export default ReconPage;
