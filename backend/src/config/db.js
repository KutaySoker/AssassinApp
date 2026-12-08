// backend/src/config/db.js
// DEPRECATED — Prisma + cloud DB kaldirildi.
// Geriye doniik bir yere import etmek isteyen olursa kirilmamasi icin
// bos bir proxy export ediyoruz. Tum kayitlar artik historyStore.js +
// "Attack Surfaces" klasoru icindeki TXT/JSON dosyalarinda.
//
// Yeni kod bu dosyaya degil dogrudan ../services/historyStore'a baglanmali.

const handler = {
    get(target, prop) {
        // Her cagriya non-throwing bir fake metot don
        return new Proxy(() => Promise.resolve(null), handler);
    },
    apply() {
        return Promise.resolve(null);
    }
};

const stub = new Proxy(() => Promise.resolve(null), handler);
module.exports = stub;
