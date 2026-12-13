// Demarrage avec le VRAI mineflayer (sans serveur) : aucune exception non geree au lancement, protections installees
const { ROOT } = require('./mock');
const config = require(ROOT + 'config'); const connection = require(ROOT + 'modules/connection'); const kickguard = require(ROOT + 'modules/kickguard');
const mineflayer = require(ROOT + 'node_modules/mineflayer');
const res = {}; const errors = [];
process.on('uncaughtException', (e) => errors.push(e.message));
let fini = false; process.on('exit', () => { if (!fini) { console.log('ECHEC : test interrompu', JSON.stringify(errors)); process.exitCode = 2; } });
process.on('unhandledRejection', (e) => errors.push(String(e && e.message || e)));
setTimeout(() => { console.log('ECHEC : watchdog', JSON.stringify(errors)); process.exit(2); }, 12000);
(async () => {
  // 1) le module de connexion, tel qu'en production, contre un port ferme : pas d'exception "reading 'bind'" etc.
  config.host = '127.0.0.1'; config.port = 1; config.version = '26.1.2';
  connection.connect(); await new Promise((r) => setTimeout(r, 1500));
  res['1_connexion_reelle'] = { aucune_exception_non_geree: errors.filter((m) => !/ECONNREFUSED/.test(m)).length === 0 };
  try { connection.disconnect(); } catch { /* ignore */ }
  // 2) protections posees sur un vrai bot au bon moment
  const b = mineflayer.createBot({ host: '127.0.0.1', port: 1, username: 'x', version: '26.1.2', auth: 'offline' }); b.on('error', () => {});
  const tropTot = kickguard.protect(b);                                       // avant inject_allowed : doit simplement refuser, sans planter
  await new Promise((r) => b.once('inject_allowed', r));
  const calls = []; b.look = async (y, p, f) => { calls.push([y, p, f]); };     // look reel : attend un tick de physique (donc jamais sans serveur) : on le remplace par un enregistreur
  const ok = kickguard.protect(b) !== false;
  await b.look(NaN, 0, true); await b.look(1, 9, true); await b.look(2, -9, true); await b.look(3, 0.5, true);
  res['2_vrai_bot'] = { refuse_trop_tot_sans_planter: tropTot === false, installe_apres_inject_allowed: ok && b.__kickguard === true && typeof b.chat === 'function',
    nan_ignore: calls.every((c) => Number.isFinite(c[0]) && Number.isFinite(c[1])), pitch_limite: calls.length === 3 && calls[0][1] === Math.PI / 2 && calls[1][1] === -Math.PI / 2 && calls[2][1] === 0.5 };
  // 3) toutes les initialisations de modules sur le vrai objet bot (celles faites au spawn) : aucune ne doit lever d'exception
  const M = (n) => require(ROOT + 'modules/' + n); let erreurInit = null; const sI = global.setInterval; global.setInterval = () => 0;
  try {
    M('survival').init(b); M('elytra').init(b); M('combat').init(b); M('patrol').init(b); M('protect').init(b); M('mining').init(b); M('follow').init(b); M('unstick').init(b);
    M('sparring').init(b, { combat: M('combat'), coach: M('coach') }); M('inventory').init(b, { combat: M('combat'), elytra: M('elytra'), mining: M('mining') }); M('xp').init(b, { combat: M('combat'), elytra: M('elytra') });
    M('coach').init(b, { combat: M('combat'), elytra: M('elytra'), mining: M('mining'), patrol: M('patrol'), protect: M('protect'), follow: M('follow') }); M('commands').init(b);
  } catch (e) { erreurInit = e.message; }
  global.setInterval = sI; res['3_initialisations'] = { aucune_exception: erreurInit === null };
  console.log(JSON.stringify({ res, erreurs: errors }, null, 1));
  const good = Object.values(res).every((g) => Object.values(g).every(Boolean));
  fini = true; console.log(good ? 'TOUS LES TESTS DEMARRAGE OK' : 'ECHEC'); process.exit(good ? 0 : 1);
})();
