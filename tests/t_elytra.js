const { ROOT, Vec3, makeWorld, makeBot, logs } = require('./mock');
const elytra = require(ROOT + 'modules/elytra');
const res = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 150000);

// modele de vol tres simplifie : la vitesse se convertit en altitude (tangage), les feux d'artifice accelerent
function attachFlight(bot, world) {
  let speed = 0.5; const rec = { phases: new Set(), maxY: 0, minAgl: 999, fireworksUsed: 0, lastVy: 0, steps: 0 };
  const iv = setInterval(() => {
    bot._physics(); const e = bot.entity; rec.steps++;
    if (bot.fireworkRocketDuration > 0) { bot.fireworkRocketDuration--; speed = Math.min(1.7, speed + 0.06); }
    if (!e.elytraFlying) return;
    const dx = -Math.sin(e.yaw) * Math.cos(e.pitch), dy = Math.sin(e.pitch), dz = -Math.cos(e.yaw) * Math.cos(e.pitch);
    speed = Math.max(0.3, Math.min(1.7, speed - dy * 0.035) * 0.995);
    e.velocity = new Vec3(dx * speed, dy * speed - 0.02, dz * speed);
    e.position = e.position.plus(e.velocity);
    rec.maxY = Math.max(rec.maxY, e.position.y); rec.lastVy = e.velocity.y;
    if (elytra.status().phase) rec.phases.add(elytra.status().phase);
    const g = (() => { for (let y = Math.floor(e.position.y); y > -64; y--) { const n = world.get(Math.floor(e.position.x), y, Math.floor(e.position.z)); if (n !== 'air') return y + 1; } return -64; })();
    rec.minAgl = Math.min(rec.minAgl, e.position.y - g);
    if (e.position.y <= g + 0.01) { e.position.y = g; e.onGround = true; e.elytraFlying = false; rec.landVy = e.velocity.y; e.velocity = new Vec3(0, 0, 0); speed = 0.5; }
  }, 50);
  const origAct = bot.activateItem.bind(bot);
  bot.activateItem = () => { if (bot.heldItem && bot.heldItem.name === 'firework_rocket') rec.fireworksUsed++; origAct(); };
  return { rec, stop: () => clearInterval(iv) };
}
const flat = (x, y, z) => (y < 64 ? 'stone' : 'air');
const setup = (items, opts = {}, world = makeWorld(flat)) => {
  const bot = makeBot(world, { items, slots: [[6, 'iron_chestplate']], ...opts });
  bot._inv.forEach((i) => { if (i.name === 'firework_rocket') i.count = 6; });
  bot._slots[6] = { name: 'iron_chestplate', count: 1, type: undefined };
  const si = global.setInterval; global.setInterval = () => 0; elytra.init(bot); global.setInterval = si;
  return { bot, world };
};

(async () => {
  // E1 : vol normal sur 120 blocs
  { const { bot, world } = setup(['elytra', 'firework_rocket', 'diamond_sword']); const f = attachFlight(bot, world); logs.length = 0;
    const r = await elytra.flyTo({ x: 0.5, y: 65, z: -120 }, { stopDist: 4, reason: 'test' }); f.stop();
    const p = bot.entity.position;
    res.E1_vol_120_blocs = { resultat: r, distance_finale: +Math.hypot(p.x - 0.5, p.z + 120).toFixed(1), au_sol: bot.entity.onGround, phases: [...f.rec.phases], altitude_max: +f.rec.maxY.toFixed(0), feux_utilises: f.rec.fireworksUsed, elytraFly_appele: bot._calls.elytraFly, regarde_vers_la_cible: bot._calls.look.length > 5, plastron_remis: bot._slots[6] && bot._slots[6].name, arme_rem: bot.heldItem && bot.heldItem.name, vy_a_l_atterrissage: +(f.rec.landVy || 0).toFixed(2) }; }
  // E2 : pas de feux d'artifice, au sol
  { const { bot } = setup(['elytra']); const r = await elytra.flyTo({ x: 0, y: 65, z: -100 }); res.E2_sans_feux = r; }
  // E3 : pas d'elytres
  { const { bot } = setup(['firework_rocket']); const r = await elytra.flyTo({ x: 0, y: 65, z: -100 }); res.E3_sans_elytres = r; }
  // E4 : plafond au-dessus
  { const w = makeWorld(flat); w.set(0, 68, 0, 'stone'); const { bot } = setup(['elytra', 'firework_rocket'], {}, w); const r = await elytra.flyTo({ x: 0, y: 65, z: -100 }); res.E4_ciel_bouche = r; }
  // E5 : mur devant -> phase "avoid"
  { const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : (z === -45 && y < 120 ? 'stone' : 'air'))); const { bot } = setup(['elytra', 'firework_rocket'], {}, w); const f = attachFlight(bot, w);
    const p = elytra.flyTo({ x: 0.5, y: 65, z: -90 }, { maxSeconds: 8 }); await p; f.stop(); res.E5_mur = { phases: [...f.rec.phases], evite: f.rec.phases.has('avoid') }; }
  // E6 : parachute en pleine chute
  { const { bot, world } = setup(['elytra', 'diamond_sword']); const f = attachFlight(bot, world);
    bot.entity.position = new Vec3(0.5, 200, 0.5); bot.entity.onGround = false; bot.entity.velocity = new Vec3(0, -1.5, 0); logs.length = 0;
    const ok = await elytra.rescue(); f.stop();
    res.E6_parachute = { atterri: ok, au_sol: bot.entity.onGround, phases: [...f.rec.phases], vy_atterrissage: +(f.rec.landVy || 0).toFixed(2), log: logs.filter((l) => l.startsWith('elytra:')).slice(0, 3) }; }
  console.log(JSON.stringify(res, null, 1)); process.exit(0);
})();
