import React, { useState, useEffect } from 'react';

const API = 'http://localhost:3000/api/scan';

const HistoryPage = () => {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState('scans');
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [cveData, setCveData] = useState([]);
  const [reconDetails, setReconDetails] = useState(null);
  const [reportText, setReportText] = useState('');
  const [detailsLoading, setDetailsLoading] = useState(false);

  const fetchHistory = async () => {
    setLoading(true);
    try {
      const agentId = localStorage.getItem('assassin_agent_id') || 'GHOST-AGENT';
      const res = await fetch(`${API}/operations/history`, {
        headers: { 'X-Assassin-ID': agentId }
      });
      if (!res.ok) throw new Error('Ag hatasi');
      const data = await res.json();
      setHistory(data.history || data || []);
    } catch (error) {
      console.error('Gecmis cekilemedi:', error);
    }
    setLoading(false);
  };

  useEffect(() => { fetchHistory(); }, []);

  const handleClear = async () => {
    try {
      const agentId = localStorage.getItem('assassin_agent_id') || 'GHOST-AGENT';
      await fetch(`${API}/operations/history`, {
        method: 'DELETE',
        headers: { 'X-Assassin-ID': agentId }
      });
      setHistory([]);
    } catch (error) {
      console.error('Gecmis silinemedi:', error);
    }
  };

  const handleOpenDetails = async (record) => {
    setSelectedRecord(record);
    setDetailsLoading(true);
    setCveData([]);
    setReconDetails(null);
    setReportText('');

    const agentId = localStorage.getItem('assassin_agent_id') || 'GHOST-AGENT';

    try {
      if (activeTab === 'scans') {
        const res = await fetch(`${API}/${record.id}`, {
          headers: { 'X-Assassin-ID': agentId }
        });
        const json = await res.json();
        let foundCves = [];
        if (json.success && json.data?.apps) {
          json.data.apps.forEach(app => {
            (app.vulnerabilities || []).forEach(v => {
              foundCves.push({ ...v, appName: app.name });
            });
          });
        }
        setCveData(foundCves);
      } else if (activeTab === 'recon') {
        // Recon detayini scanDetails'tan cekiyoruz (ayni endpoint)
        const res = await fetch(`${API}/${record.id}`, {
          headers: { 'X-Assassin-ID': agentId }
        });
        const json = await res.json();
        if (json.success && json.data) setReconDetails(json.data);

        // Yaninda txt raporu da getirelim (varsa)
        if (record.reportFile) {
          try {
            const r = await fetch(`${API}/recon/reports/${encodeURIComponent(record.reportFile)}`);
            if (r.ok) setReportText(await r.text());
          } catch {}
        }
      }
    } catch (e) {
      console.error('Detay cekilemedi:', e);
    }

    setDetailsLoading(false);
  };

  const closeModal = () => setSelectedRecord(null);

  // Kategori artik backend'den geliyor; gelmeyenler icin smart fallback
  const getCategory = (log) => {
    if (log.category) return log.category === 'update' ? 'updates' : log.category === 'recon' ? 'recon' : 'scans';
    const id = log.id?.toUpperCase() || '';
    const status = log.status?.toUpperCase() || '';
    const msg = log.message?.toLowerCase() || '';
    if (id.startsWith('RECON') || msg.includes('istihbarat') || msg.includes('kesif') || msg.includes('saldiri yuzeyi')) return 'recon';
    if (id.startsWith('UP') || status === 'UPDATED' || status === 'CLEAN' || msg.includes('guncelleme') || msg.includes('versiyon')) return 'updates';
    return 'scans';
  };

  const reconLogs = history.filter(log => getCategory(log) === 'recon');
  const updateLogs = history.filter(log => getCategory(log) === 'updates');
  const scanLogs = history.filter(log => getCategory(log) === 'scans');
  const displayLogs = activeTab === 'scans' ? scanLogs : activeTab === 'recon' ? reconLogs : updateLogs;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full animate-in fade-in duration-1000 mt-20">
        <div className="text-cyan-400 font-mono tracking-widest animate-pulse border border-cyan-500/30 bg-cyan-900/10 px-6 py-3 rounded-lg">
          ISTIHBARAT RAPORLARI CEKILIYOR...
        </div>
      </div>
    );
  }

  return (
    <div className="p-10 w-full max-w-6xl mx-auto animate-in fade-in zoom-in duration-500 relative">
      <div className="flex justify-between items-center mb-8 border-b border-zinc-800 pb-6">
        <div>
          <h1 className="text-3xl font-black text-white tracking-widest uppercase mb-2">Operasyon Gecmisi</h1>
          <p className="text-zinc-500 font-mono text-sm">Sistem uzerinde yapilan zafiyet, kesif ve versiyon tarama kayitlari.</p>
        </div>

        {history.length > 0 && (
          <button onClick={handleClear} className="px-4 py-2 bg-zinc-900/50 hover:bg-red-900/20 text-zinc-500 hover:text-red-400 border border-zinc-800 hover:border-red-500/50 rounded font-bold tracking-wider transition-all duration-300 text-xs flex items-center gap-2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
            KAYITLARI TEMIZLE
          </button>
        )}
      </div>

      <div className="flex gap-4 mb-10">
        <button onClick={() => setActiveTab('scans')} className={`flex-1 py-3 px-4 rounded-lg font-mono text-sm tracking-widest uppercase transition-all border ${activeTab === 'scans' ? 'bg-amber-900/20 border-amber-500/50 text-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.15)]' : 'bg-black border-zinc-800 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300'}`}>
          Zafiyet Taramalari ({scanLogs.length})
        </button>
        <button onClick={() => setActiveTab('recon')} className={`flex-1 py-3 px-4 rounded-lg font-mono text-sm tracking-widest uppercase transition-all border ${activeTab === 'recon' ? 'bg-purple-900/20 border-purple-500/50 text-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.15)]' : 'bg-black border-zinc-800 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300'}`}>
          Saldiri Yuzeyi ({reconLogs.length})
        </button>
        <button onClick={() => setActiveTab('updates')} className={`flex-1 py-3 px-4 rounded-lg font-mono text-sm tracking-widest uppercase transition-all border ${activeTab === 'updates' ? 'bg-cyan-900/20 border-cyan-500/50 text-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.15)]' : 'bg-black border-zinc-800 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300'}`}>
          Versiyon Taramalari ({updateLogs.length})
        </button>
      </div>

      <div className="relative border-l border-zinc-800 ml-4 space-y-12 pb-10">
        {displayLogs.map((record, idx) => {
          const isClickable = activeTab === 'scans' || activeTab === 'recon';
          const appList = Array.isArray(record.apps) ? record.apps : [];

          return (
            <div key={idx} className="relative pl-10 group animate-in slide-in-from-left-4 fade-in duration-300">
              <div className={`absolute -left-[9px] top-1 w-4 h-4 rounded-full border-2 border-black ${activeTab === 'recon' ? 'bg-purple-500' : activeTab === 'updates' ? 'bg-cyan-500' : 'bg-amber-500'}`}></div>

              <div onClick={() => isClickable ? handleOpenDetails(record) : null} className={`bg-black border border-zinc-800/80 rounded-xl p-6 transition-all shadow-lg ${isClickable ? 'cursor-pointer hover:border-amber-500/50 hover:bg-zinc-900/40' : 'group-hover:border-zinc-700'}`}>
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <div className="flex items-center gap-3 mb-1 flex-wrap">
                      <span className="text-zinc-500 font-mono text-xs font-bold bg-zinc-900 px-2 py-1 rounded">{record.id || 'SISTEM'}</span>
                      <span className="text-zinc-400 font-mono text-sm">{new Date(record.createdAt || Date.now()).toLocaleString('tr-TR')}</span>
                      {record.reportFile && (
                        <span className="text-purple-400 font-mono text-[10px] tracking-wider border border-purple-500/30 bg-purple-900/10 px-2 py-0.5 rounded">
                          TXT: {record.reportFile}
                        </span>
                      )}
                      {isClickable && activeTab === 'scans' && <span className="text-amber-500/50 font-mono text-[10px] tracking-widest border border-amber-500/20 px-2 py-0.5 rounded animate-pulse">ZAFIYETLERI GOR</span>}
                      {isClickable && activeTab === 'recon' && <span className="text-purple-500/50 font-mono text-[10px] tracking-widest border border-purple-500/20 px-2 py-0.5 rounded animate-pulse">RAPORU GOR</span>}
                    </div>
                    <h3 className={`text-lg font-bold tracking-wide uppercase mt-2 ${activeTab === 'recon' ? 'text-purple-400' : activeTab === 'updates' ? 'text-cyan-400' : 'text-amber-400'}`}>
                      {activeTab === 'recon' ? 'SALDIRI YUZEYI CIKARMA' : activeTab === 'updates' ? 'GUNCELLEME VE VERSIYON KONTROLU' : 'SISTEM ZAFIYET TARAMASI'}
                    </h3>
                    <p className="text-zinc-500 mt-1 text-sm">{record.message}</p>
                  </div>
                </div>

                {activeTab === 'updates' && appList.length > 0 && (
                  <div className="mt-6 bg-zinc-900/50 rounded-lg p-4 border border-zinc-800/50">
                    <h4 className="text-zinc-600 font-bold text-xs uppercase tracking-widest mb-3 border-b border-zinc-800 pb-2">KONTROL EDILEN UYGULAMALAR</h4>
                    <ul className="space-y-2">
                      {appList.map((app, appIdx) => (
                        <li key={appIdx} className="flex justify-between items-center text-sm">
                          <span className="text-zinc-300 font-medium flex items-center gap-2"><div className="w-1.5 h-1.5 rounded-full bg-cyan-700"></div>{app.name || 'Bilinmeyen Uygulama'}</span>
                          <div className="font-mono flex items-center gap-2 text-xs">
                            {app.currentVersion && <><span className="text-zinc-500">{app.currentVersion}</span><span className="text-zinc-600">→</span></>}
                            <span className="text-cyan-500">{app.availableVersion || 'Guncel'}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {displayLogs.length === 0 && <div className="pl-10 text-zinc-500 font-mono text-sm italic">Bu kategoride henuz kaydedilmis bir operasyon bulunmuyor.</div>}
      </div>

      {/* MODAL */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-300">
          <div className={`bg-[#0a0a0a] border rounded-xl shadow-[0_0_50px_rgba(0,0,0,0.5)] w-full max-w-5xl max-h-[85vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-300 ${activeTab === 'recon' ? 'border-purple-500/50' : 'border-amber-500/50'}`}>
            <div className="flex justify-between items-center p-6 border-b border-zinc-800 bg-zinc-900/30">
              <div>
                <h2 className={`text-xl font-black tracking-widest ${activeTab === 'recon' ? 'text-purple-400' : 'text-amber-400'}`}>
                  {activeTab === 'recon' ? 'SALDIRI YUZEYI RAPORU' : 'ZAFIYET RAPORU DETAYI'}
                </h2>
                <p className="text-zinc-500 font-mono text-xs mt-1">REFERANS: {selectedRecord.id}</p>
              </div>
              <button onClick={closeModal} className="text-zinc-500 hover:text-white bg-zinc-900 border border-zinc-800 p-2 rounded transition-colors">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
              </button>
            </div>

            <div className="p-6 overflow-y-auto custom-scrollbar flex-1">
              {detailsLoading ? (
                <div className="flex flex-col items-center justify-center py-20">
                  <div className={`w-12 h-12 border-t-2 border-r-2 border-transparent rounded-full animate-spin mb-4 ${activeTab === 'recon' ? 'border-t-purple-400' : 'border-t-amber-400'}`}></div>
                </div>
              ) : activeTab === 'scans' ? (
                cveData.length > 0 ? (
                  <div className="space-y-4">
                    {cveData.map((cve, idx) => (
                      <div key={idx} className="bg-black border border-red-500/20 p-4 rounded-lg">
                        <div className="flex justify-between items-start">
                          <div>
                            <span className="text-red-400 font-bold font-mono">{cve.cveId || cve.name}</span>
                            <span className="ml-3 text-zinc-500 text-xs font-mono">Hedef: <span className="text-zinc-300">{cve.appName}</span></span>
                          </div>
                          {cve.severity && <span className="bg-red-900/30 text-red-500 text-[10px] px-2 py-1 rounded">{cve.severity}</span>}
                        </div>
                        <p className="text-zinc-400 text-sm mt-2">{cve.description}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-20">
                    <div className="inline-block bg-green-900/20 border border-green-500/50 text-green-400 font-mono px-6 py-4 rounded-lg">
                      Sistem temiz! Kayitli bir zafiyet bulunamadi.
                    </div>
                  </div>
                )
              ) : activeTab === 'recon' ? (
                <div className="space-y-6">
                  {reconDetails && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div className="bg-zinc-900/40 border border-purple-500/20 rounded p-3 text-center">
                        <div className="text-2xl font-mono font-black text-purple-400">{reconDetails.allSubdomains?.length || 0}</div>
                        <div className="text-[10px] text-zinc-500 font-mono uppercase">Toplam</div>
                      </div>
                      <div className="bg-zinc-900/40 border border-green-500/20 rounded p-3 text-center">
                        <div className="text-2xl font-mono font-black text-green-400">{reconDetails.aliveHosts?.length || 0}</div>
                        <div className="text-[10px] text-zinc-500 font-mono uppercase">Canli</div>
                      </div>
                      <div className="bg-zinc-900/40 border border-amber-500/20 rounded p-3 text-center">
                        <div className="text-2xl font-mono font-black text-amber-400">{reconDetails.vhosts?.length || 0}</div>
                        <div className="text-[10px] text-zinc-500 font-mono uppercase">VHost</div>
                      </div>
                      <div className="bg-zinc-900/40 border border-cyan-500/20 rounded p-3 text-center">
                        <div className="text-2xl font-mono font-black text-cyan-400">{reconDetails.openPorts?.length || 0}</div>
                        <div className="text-[10px] text-zinc-500 font-mono uppercase">Port</div>
                      </div>
                    </div>
                  )}
                  {reportText && (
                    <div className="bg-black border border-purple-500/20 rounded-lg overflow-hidden">
                      <div className="flex items-center justify-between p-3 border-b border-zinc-800 bg-zinc-900/30">
                        <span className="text-purple-400 font-mono text-xs tracking-widest uppercase">
                          TXT RAPOR: {selectedRecord.reportFile}
                        </span>
                      </div>
                      <pre className="p-4 text-zinc-300 font-mono text-[11px] overflow-x-auto whitespace-pre max-h-96 custom-scrollbar">
{reportText}
                      </pre>
                    </div>
                  )}
                  {!reconDetails && !reportText && (
                    <div className="text-center py-20 text-zinc-500 font-mono">Detay bulunamadi.</div>
                  )}
                </div>
              ) : (
                <div className="text-center py-20 text-zinc-500 font-mono">Gosterilecek detay bulunamadi.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HistoryPage;
