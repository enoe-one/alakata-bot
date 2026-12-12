// Combo elytres + masse : pilotage (fonction pure) + simulation de vol complete
const { ROOT, Vec3, makeWorld, makeBot, logs } = require('./mock');
const tactics = require(ROOT + 'modules/tactics');
const elytra = require(ROOT + 'modules/elytra');
const res = {};
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res), logs.slice(-8)); process.exit(2); }, 90000);

// 1) fonction pure
const base = { pos: { x: 0, y: 70, z: 0 }, vel: { x: 0, y: 0, z: 1 }, target: { x: 0, y: 65, z: -60 }, yaw: 0, agl: 5, clearance: 40, hasFirework: true, fireworkActive: false, diveHeight: 30 };
const s1 = tactics.maceDiveSteer({ ...base, mode: 'climb' });
const s2 = tactics.maceDiveSteer({ ...base, mode: 'climb', pos: { x: 0, y: 110, z: -20 }, agl: 45 });
const s3 = tactics.maceDiveSteer({ ...base, mode: 'dive', pos: { x: 0, y: 90, z: -50 }, agl: 25 });
const s4 = tactics.maceDiveSteer({ ...base, mode: 'dive', pos: { x: 0, y: 60, z: -59 }, agl: 3 });
const s5 = tactics.maceDiveSteer({ ...base, mode: 'recover', vel: { x: 0, y: -1, z: 0 } });
res.pur = {
  monte_si_bas: s1.mode === 'climb' && s1.pitch > 0.4,
  pique_si_haut_et_proche: s2.mode === 'dive' && s2.pitch < -0.4,
  pique_vise_la_cible: s3.mode === 'dive' && s3.pitch < 0 && Math.abs(s3.yaw) < 0.2,
  remonte_pres_du_sol: s4.mode === 'recover' && s4.pitch > 0.5,
  recover_tire_vers_le_haut: s5.pitch > 0.5,
};

// 2) simulation : le bot est deja en vol, la cible est immobile 60 blocs devant
(async () => {
  const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air'));
  const bot = makeBot(w, { items: [{ name: 'mace', count: 1 }, { name: 'firework_rocket', count: 64 }], slots: [[6, 'elytra']] });
  bot.entity.position = new Vec3(0.5, 70, 0.5); bot.entity.onGround = false; bot.entity.elytraFlying = true; bot.entity.velocity = new Vec3(0, 0, -1);
  const hitsLog = []; const origAttack = bot.attack;
  bot.attack = (e) => { hitsLog.push({ held: bot.heldItem && bot.heldItem.name, vy: bot.entity.velocity.y }); origAttack(e); };
  const origAct = bot.activateItem;
  bot.activateItem = () => { if (bot.heldItem && bot.heldItem.name === 'firework_rocket') bot.fireworkRocketDuration = 25; origAct.call(bot); };
  bot.elytraFly = async () => { bot.entity.elytraFlying = true; };
  elytra.init(bot);
  const sim = setInterval(() => {                         // aerodynamique minimale
    const e = bot.entity; if (!e.elytraFlying) return;
    const dir = new Vec3(-Math.sin(e.yaw) * Math.cos(e.pitch), Math.sin(e.pitch), -Math.cos(e.yaw) * Math.cos(e.pitch));
    let sp = Math.hypot(e.velocity.x, e.velocity.y, e.velocity.z);
    sp += -dir.y * 0.06 - 0.012 * sp + (bot.fireworkRocketDuration > 0 ? 0.05 : 0); if (bot.fireworkRocketDuration > 0) bot.fireworkRocketDuration--;
    sp = Math.max(0.45, Math.min(3.2, sp));
    e.velocity = dir.scaled(sp); e.velocity.y -= 0.03; e.position = e.position.plus(e.velocity);
    if (e.position.y <= 64) { e.position.y = 64; e.onGround = true; e.elytraFlying = false; e.velocity = new Vec3(0, 0, 0); }
  }, 50);
  const ent = { id: 2, type: 'player', username: 'Steve', name: 'player', position: new Vec3(0.5, 65, -60), height: 1.8, equipment: [] };
  bot.entities[2] = ent;
  const r = await elytra.maceRun(() => (hitsLog.length >= 2 ? null : { ent, vel: { x: 0, y: 0, z: 0 } }),
    { diveHeight: 30, reach: 3, maxSeconds: 60, reason: 'test' });
  clearInterval(sim);
  res.vol = {
    termine_ok: r.ok === true,
    au_moins_un_smash: r.hits >= 1 && hitsLog.length >= 1,
    masse_en_main_au_coup: hitsLog.length > 0 && hitsLog.every((h) => h.held === 'mace'),
    en_chute_rapide: hitsLog.length > 0 && hitsLog.every((h) => h.vy < -0.4),
    atterri: bot.entity.onGround === true,
  };
  console.log(JSON.stringify({ res, r, hits: hitsLog, journal: logs.filter((l) => l.startsWith('elytra')).slice(0, 8) }, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS ELYTRES+MASSE OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
