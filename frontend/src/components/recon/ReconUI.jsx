import React, { useState, useEffect, useRef } from 'react';

// =====================================================================
// Recon modulleri arasinda paylasilan sunum bilesenleri.
// (ReconPage + SubdomainPage + VhostPage + PortScanPage ayni parcalari kullanir)
// =====================================================================

export const Toggle = ({ label, checked, onChange, color = 'purple' }) => {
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

const ACCENT_TEXT = { purple: 'text-purple-400', amber: 'text-amber-400', cyan: 'text-cyan-400', green: 'text-green-400' };
const ACCENT_TERM_BORDER = { purple: 'border-purple-500/20', amber: 'border-amber-500/20', cyan: 'border-cyan-500/20', green: 'border-green-500/20' };

export const FileNameModal = ({ isOpen, onCancel, onConfirm, defaultName, accent = 'purple' }) => {
    const [name, setName] = useState(defaultName || '');
    useEffect(() => { if (isOpen) setName(defaultName || ''); }, [isOpen, defaultName]);
    if (!isOpen) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-300">
            <div className="bg-[#0a0a0a] border border-purple-500/50 rounded-xl shadow-[0_0_50px_rgba(168,85,247,0.2)] w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-300">
                <div className="p-6 border-b border-zinc-800 bg-zinc-900/30">
                    <h2 className={`text-xl font-black tracking-widest ${ACCENT_TEXT[accent] || ACCENT_TEXT.purple}`}>RAPOR DOSYA ADI</h2>
                    <p className="text-zinc-500 font-mono text-xs mt-1">
                        Rapor "Attack Surfaces/" klasorune bu isimle kaydedilecek.
                    </p>
                </div>
                <div className="p-6">
                    <input
                        autoFocus
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') onConfirm(name); }}
                        placeholder="ornek: tesla-recon"
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-white font-mono focus:outline-none focus:border-purple-500 transition-colors"
                    />
                    <p className="text-zinc-600 font-mono text-[10px] mt-2">
                        .txt uzantisi otomatik eklenir. Gecersiz karakterler temizlenir. Ayni isim varsa "-2" eklenir.
                    </p>
                </div>
                <div className="p-4 border-t border-zinc-800 bg-zinc-900/20 flex justify-end gap-3">
                    <button onClick={onCancel} className="px-4 py-2 text-zinc-400 hover:text-white font-mono text-xs tracking-wider border border-zinc-800 rounded transition-colors">
                        VAZGEC
                    </button>
                    <button onClick={() => onConfirm(name)} className="px-6 py-2 bg-purple-600 hover:bg-purple-500 text-white font-bold tracking-wider text-xs rounded transition-colors">
                        OPERASYONU BASLAT
                    </button>
                </div>
            </div>
        </div>
    );
};

export const OptionCard = ({ active, onClick, title, subtitle, warning, color }) => {
    const map = {
        amber:  active ? 'border-amber-500 bg-amber-900/20 text-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.2)]'   : 'border-zinc-800 hover:border-amber-500/40',
        purple: active ? 'border-purple-500 bg-purple-900/20 text-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.2)]' : 'border-zinc-800 hover:border-purple-500/40',
        cyan:   active ? 'border-cyan-500 bg-cyan-900/20 text-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.2)]'        : 'border-zinc-800 hover:border-cyan-500/40'
    };
    return (
        <button onClick={onClick} type="button" className={`text-left p-4 rounded-lg border transition-all duration-200 ${map[color]}`}>
            <div className={`font-mono text-sm font-black tracking-widest mb-1 ${active ? '' : 'text-zinc-400'}`}>{title}</div>
            <div className={`font-mono text-[10px] mb-2 ${active ? 'opacity-90' : 'text-zinc-600'}`}>{subtitle}</div>
            <div className={`font-mono text-[10px] ${active ? 'opacity-70' : 'text-zinc-700'}`}>{warning}</div>
        </button>
    );
};

export const StatBox = ({ label, value, color }) => {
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

export const Section = ({ title, subtitle, color, children }) => {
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

// --- CANLI TERMINAL ---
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

export const LiveTerminal = ({ logs, accent = 'purple' }) => {
    const endRef = useRef(null);
    useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [logs]);
    if (!logs || logs.length === 0) return null;
    return (
        <div className="mb-8 animate-in slide-in-from-top-4 duration-500">
            <div className="flex items-center justify-between mb-2">
                <h3 className={`${ACCENT_TEXT[accent] || ACCENT_TEXT.purple} font-mono text-xs tracking-widest uppercase`}>CANLI TERMINAL</h3>
                <span className="text-zinc-600 font-mono text-[10px]">{logs.length} olay</span>
            </div>
            <div className={`bg-black border ${ACCENT_TERM_BORDER[accent] || ACCENT_TERM_BORDER.purple} rounded-xl p-4 h-72 overflow-y-auto font-mono text-xs custom-scrollbar pr-2`}>
                {logs.map((log, i) => (
                    <div key={i} className={`mb-1 ${colorOf(log)}`}>
                        <span className="opacity-50 mr-2">[{new Date().toLocaleTimeString()}]</span>
                        {renderLogText(log)}
                    </div>
                ))}
                <div ref={endRef} />
            </div>
        </div>
    );
};

// --- STEALTH SECICI (3 profil) ---
export const StealthPicker = ({ value, onChange }) => (
    <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
        <h3 className="text-zinc-300 font-mono text-xs tracking-widest uppercase mb-3">Stealth Profili</h3>
        <div className="grid grid-cols-3 gap-3">
            <OptionCard active={value === 'fast'} onClick={() => onChange('fast')} title="HIZLI" subtitle="50 paralel | jitter yok | rate limit yok" warning="Bot olarak isaretlenebilir" color="amber" />
            <OptionCard active={value === 'stealth'} onClick={() => onChange('stealth')} title="SESSIZ" subtitle="20 paralel | 80-400ms jitter | 18 rps" warning="Onerilen — 2000 word ~2 dk" color="purple" />
            <OptionCard active={value === 'paranoid'} onClick={() => onChange('paranoid')} title="PARANOID" subtitle="5 paralel | 600-2500ms jitter | 3 rps" warning="Ban sonrasi kurtarma" color="cyan" />
        </div>
    </div>
);

// --- PORT RANGE SECICI ---
export const PortRangePicker = ({ value, onChange }) => (
    <div className="bg-black border border-zinc-800 p-6 rounded-xl mb-6">
        <h3 className="text-zinc-300 font-mono text-xs tracking-widest uppercase mb-3">Port Tarama Kapsami</h3>
        <div className="grid grid-cols-3 gap-3">
            <OptionCard active={value === 'top100'} onClick={() => onChange('top100')} title="TOP 100" subtitle="Naabu default seti" warning="Hizli — host basi ~5 sn" color="cyan" />
            <OptionCard active={value === 'top1000'} onClick={() => onChange('top1000')} title="TOP 1000" subtitle="Yaygin web/admin/db/devops" warning="Orta — host basi ~30 sn" color="purple" />
            <OptionCard active={value === 'all'} onClick={() => onChange('all')} title="TUM 65535" subtitle="Full port scan" warning="Yavas — host basi ~10-15 dk" color="amber" />
        </div>
    </div>
);

// --- ORTAK SONUC PANELLERI ---
export const ResultsPanels = ({ results }) => {
    if (!results) return null;
    return (
        <div className="flex flex-col gap-6">
            {results.reportFile && (
                <div className="bg-gradient-to-r from-purple-900/20 to-cyan-900/10 border border-purple-500/30 rounded-xl p-4 flex items-center gap-3">
                    <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                    <div className="flex-1">
                        <div className="text-purple-300 font-mono text-xs tracking-widest uppercase">RAPOR KAYDEDILDI</div>
                        <div className="text-white font-mono text-sm mt-1">Attack Surfaces / {results.reportFile}</div>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatBox label="Toplam Hedef" value={results.totalFound} color="purple" />
                <StatBox label="HTTP Canli" value={results.aliveCount} color="green" />
                <StatBox label="VHost Match" value={results.vhostCount} color="amber" />
                <StatBox label="Acik Port" value={results.openPortCount} color="cyan" />
            </div>

            {results?.aliveHosts?.length > 0 && (
                <Section title="Canli Sistemler" subtitle={`${results.aliveCount} HTTP host`} color="purple">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {results.aliveHosts.map((host, idx) => (
                            <div key={idx} className="bg-zinc-900/30 border border-zinc-800 hover:border-purple-500/50 transition-all p-3 rounded-lg">
                                <a href={host.url} target="_blank" rel="noreferrer" className="text-purple-400 font-mono text-sm truncate block">{host.url}</a>
                                <div className="flex justify-between items-center text-[10px] font-mono mt-1">
                                    <span className={host.status === 200 ? 'text-green-500' : 'text-amber-500'}>HTTP {host.status}</span>
                                    <span className="text-zinc-600 truncate max-w-[150px]">{host.server}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </Section>
            )}

            {results?.vhosts?.length > 0 && (
                <Section title="VHost Kesifleri" subtitle={`${results.vhostCount} match`} color="amber">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {results.vhosts.map((v, idx) => (
                            <div key={idx} className="bg-zinc-900/30 border border-zinc-800 hover:border-amber-500/50 transition-all p-3 rounded-lg">
                                <div className="text-amber-400 font-mono text-sm truncate">{v.vhost}.{v.baseDomain}</div>
                                <div className="text-[10px] font-mono text-zinc-500 mt-1">via Host header on {v.baseDomain} | HTTP {v.status} | Length {v.length}</div>
                            </div>
                        ))}
                    </div>
                </Section>
            )}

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
                                {p.banner && <span className="text-[10px] text-zinc-600 font-mono truncate max-w-[40%]">{p.banner}</span>}
                            </div>
                        ))}
                    </div>
                </Section>
            )}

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
    );
};

export const ErrorBox = ({ error }) => error ? (
    <div className="text-red-500 font-mono mb-4 p-4 border border-red-500/30 bg-red-900/10 rounded-lg">{error}</div>
) : null;
