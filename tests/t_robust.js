// Robustesse : ecritures JSON atomiques, noyade, reprise de l'eau, marge de remontee en piqué
const fs = require('fs'); const os = require('os'); const path = require('path');
const { ROOT, Vec3, makeWorld, makeBot } = require('./mock');
const util = require(ROOT + 'modules/util'); const tactics = require(ROOT + 'modules/tactics'); const survival = require(ROOT + 'modules/survival');
const res = {}; const real = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 60000);
(async () => {
  // 1) ecriture atomique
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atomic-')); const f = path.join(dir, 'x.json');
  util.writeJsonAtomic(f, { a: 1 }); util.writeJsonAtomic(f, { a: 2, b: [1, 2] }, 0o600);
  fs.writeFileSync(f + '.999.tmp', '{ tronque'); // reste d'une coupure : ne doit rien casser
  util.writeJsonAtomic(f, { a: 3 });
  res['1_json'] = { valide: JSON.parse(fs.readFileSync(f, 'utf8')).a === 3, pas_de_tmp_du_process: !fs.readdirSync(dir).some((n) => n.includes(`.${process.pid}.tmp`)), mode_0600: (() => { util.writeJsonAtomic(f, { k: 1 }, 0o600); return (fs.statSync(f).mode & 0o777) === 0o600; })() };

  // 2) noyade : on remonte quand l'air manque, on relache ensuite
  const capture = (bot) => { const fns = []; const si = global.setInterval; global.setInterval = (fn) => { fns.push(fn); return 0; }; survival.init(bot); global.setInterval = si; return fns; };
  { const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : (y >= 65 && y <= 67 ? 'water' : 'air'))); const bot = makeBot(w, {}); bot.entity.position = new Vec3(0.5, 65, 0.5); bot.oxygenLevel = 4;
    const fns = capture(bot); for (const fn of fns) await fn(); const monte = bot._calls.controls.jump === true;
    bot.oxygenLevel = 18; for (const fn of fns) await fn(); res['2_noyade'] = { remonte_si_peu_d_air: monte, relache_apres: bot._calls.controls.jump !== true }; }

  // 3) reprise de l'eau : seulement si elle est encore pres de lui
  const water = async (nearby) => { const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : (y === 65 && x === 0 && z === 0 ? 'lava' : 'air')));
    const bot = makeBot(w, { items: [{ name: 'water_bucket', count: 1 }, { name: 'bucket', count: 1 }] }); bot.entity.position = new Vec3(0.5, 65, 0.5);
    const fns = capture(bot); for (const fn of fns) await fn();
    if (nearby) w.set(0, 65, 0, 'water');                      // l'eau est bien la ou le bot a lance le seau
    await real(2800); return bot._calls.equip.includes('bucket>hand'); };
  res['3_eau'] = { reprise_si_eau_proche: await water(true), pas_de_reprise_dans_le_vide: !(await water(false)) };

  // 4) piqué : marge de remontee selon la vitesse de chute
  const base = { mode: 'dive', pos: { x: 0, y: 80, z: 0 }, target: { x: 0, y: 65, z: -12 }, yaw: 0, agl: 10, clearance: 40, hasFirework: false, fireworkActive: false, diveHeight: 30 };
  res['4_pique'] = { lent_continue: tactics.maceDiveSteer({ ...base, vel: { x: 0, y: -0.5, z: -1 } }).mode === 'dive', rapide_remonte_plus_tot: tactics.maceDiveSteer({ ...base, vel: { x: 0, y: -2.6, z: -1 } }).mode === 'recover' };
  console.log(JSON.stringify(res, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS ROBUSTESSE OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
