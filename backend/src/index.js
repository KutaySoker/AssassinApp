const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const app = require('./app');
const { ensureDirs, ATTACK_SURFACES_DIR } = require('./config/paths');

// "Attack Surfaces" klasoru ilk acilista hazir olsun
try { ensureDirs(); } catch (e) { console.warn('[WARN] Attack Surfaces klasoru olusturulamadi:', e.message); }

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log('============================================================');
  console.log('  ASSASSINAPP BACKEND - http://localhost:' + PORT);
  console.log('  Health   : http://localhost:' + PORT + '/api/health');
  console.log('  Recon    : POST /api/scan/recon/start');
  console.log('  Reports  : ' + ATTACK_SURFACES_DIR);
  console.log('============================================================');
});
