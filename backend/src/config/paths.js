// backend/src/config/paths.js
// Tüm dosya yolları tek elden yönetilir. Drizzle/Prisma yerine artık
// "Attack Surfaces" klasöründeki txt + JSON dosyaları kullanılıyor.

const path = require('path');
const fs = require('fs');

// Proje kökü: backend/src/config -> ../../.. = AssassinApp/
const PROJECT_ROOT = path.resolve(__dirname, '../../..');
// Paketlenmis Electron uygulamasinda kod asar icinde (salt-okunur) durur.
// Electron main, ASSASSIN_DATA_DIR'i yazilabilir bir klasore (userData/Documents)
// set eder; dev'de bu degisken yok, proje kokundeki "Attack Surfaces" kullanilir.
const ATTACK_SURFACES_DIR = process.env.ASSASSIN_DATA_DIR
    ? process.env.ASSASSIN_DATA_DIR
    : path.join(PROJECT_ROOT, 'Attack Surfaces');
const HISTORY_FILE = path.join(ATTACK_SURFACES_DIR, '_history.json');
const SCANS_DIR = path.join(ATTACK_SURFACES_DIR, '_scans');
const WORDLIST_PATH = path.join(__dirname, '..', 'wordlists', 'subdomain.txt');

const ensureDirs = () => {
    if (!fs.existsSync(ATTACK_SURFACES_DIR)) {
        fs.mkdirSync(ATTACK_SURFACES_DIR, { recursive: true });
    }
    if (!fs.existsSync(SCANS_DIR)) {
        fs.mkdirSync(SCANS_DIR, { recursive: true });
    }
};

// Dosya adını güvenli hale getir (path traversal ve geçersiz karakterleri temizle)
const sanitizeFileName = (raw) => {
    if (!raw || typeof raw !== 'string') return `scan_${Date.now()}`;
    let name = raw.trim().replace(/\.txt$/i, '');
    // path separator, kontrol karakterleri ve özel karakterleri temizle
    name = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
    name = name.replace(/\s+/g, '_');
    name = name.replace(/_{2,}/g, '_');
    name = name.replace(/^_+|_+$/g, '');
    if (!name) name = `scan_${Date.now()}`;
    if (name.length > 80) name = name.substring(0, 80);
    return name;
};

// Aynı isimde dosya varsa sonuna -2, -3 gibi numara ekleyerek benzersiz yap
const buildUniqueReportPath = (baseName) => {
    ensureDirs();
    const safe = sanitizeFileName(baseName);
    let candidate = path.join(ATTACK_SURFACES_DIR, `${safe}.txt`);
    let i = 2;
    while (fs.existsSync(candidate)) {
        candidate = path.join(ATTACK_SURFACES_DIR, `${safe}-${i}.txt`);
        i++;
    }
    return candidate;
};

module.exports = {
    PROJECT_ROOT,
    ATTACK_SURFACES_DIR,
    HISTORY_FILE,
    SCANS_DIR,
    WORDLIST_PATH,
    ensureDirs,
    sanitizeFileName,
    buildUniqueReportPath
};
