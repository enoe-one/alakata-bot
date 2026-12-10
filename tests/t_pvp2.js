// Stun slam, enchainement Wind Burst, perles d'ender, bouclier, modele de comparaison Wind Burst I/II/III
const { ROOT, Vec3, makeWorld, makeBot, logs } = require('./mock');
const config = require(ROOT + 'config'); const combat = require(ROOT + 'modules/combat'); const tactics = require(ROOT + 'modules/tactics');
const survival = require(ROOT + 'modules/survival'); const elytraM = require(ROOT + 'modules/elytra'); const shield = require(ROOT + 'modules/shield');
const res = {}; let T = 2e9; const real = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (x, y, z) => (y < 64 ? 'stone' : 'air'); Date.now = () => T;
const ply = (id, name, pos, equipment, metadata) => ({ id, type: 'player', username: name, name: 'player', position: pos, height: 1.8, equipment: equipment || [], metadata });
const initFrozen = (bot) => { const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytraM.init(bot); combat.init(bot); global.setInterval = si; };
const tickN = async (bot, n, pause = 0) => { for (let i = 0; i < n; i++) { T += 50; bot._physics(); combat._tick(); await (pause ? real(pause) : new Promise((r) => setImmediate(r))); } };
const items = (...n) => n.map((x) => (typeof x === 'string' ? { name: x, count: 1 } : x));
const falling = (bot, y) => { bot.entity.position = new Vec3(0.5, y, 0.5); bot.entity.onGround = false; bot.entity.velocity = new Vec3(0, -0.4, 0); };
const log = (re) => logs.some((l) => re.test(l));
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 100000);

(async () => {
  config.crits = false; config.strafe = false; config.useMace = true; config.stunSlam = true; config.stunDelay = 40; config.windBurst = 0; config.chainSmash = true; config.usePearls = true;
  // 1) stun slam : cible qui bloque => hache puis masse ; cible sans bouclier => masse seule
  for (const [label, equip, md] of [['bloque', [null, { name: 'shield' }], { 8: 1 }], ['sans_bouclier', [], undefined]]) {
    T += 20000; const w = makeWorld(flat); const bot = makeBot(w, { items: items('diamond_sword', 'diamond_axe', 'mace') });
    const st = ply(2, 'Steve', new Vec3(0.5, 65, -1.5), equip, md); bot.entities[2] = st; initFrozen(bot);
    bot.heldItem = bot._inv[0]; combat.start(st, 'test'); falling(bot, 78);
    await tickN(bot, 22, 15); await real(100);
    const helds = bot._calls.attack.map((a) => a.held);
    res[`1_stun_${label}`] = label === 'bloque' ? { hache_puis_masse: helds[0] === 'diamond_axe' && helds[1] === 'mace' } : { masse_seule: helds[0] === 'mace' && !helds.includes('diamond_axe'), _helds: helds.join() };
    combat.stop();
  }

  // 2) Wind Burst : apres un smash, rebond => on enchaine un second smash
  { config.windBurst = 2; T += 20000; const w = makeWorld(flat); const bot = makeBot(w, { items: items('diamond_sword', 'mace') });
    const st = ply(2, 'Steve', new Vec3(0.5, 65, -1.5)); bot.entities[2] = st; initFrozen(bot);
    const orig = bot.attack; let n = 0; bot.attack = (e) => { orig(e); if (++n === 1) { bot.entity.velocity.y = 1.4; bot.entity.onGround = false; } };
    bot.heldItem = bot._inv[1]; combat.start(st, 'test'); falling(bot, 78);
    await tickN(bot, 160);
    res['2_wind_burst'] = { enchaine_logue: log(/Wind Burst 2/), deux_smashs_au_moins: bot._calls.attack.filter((a) => a.held === 'mace').length >= 2 };
    combat.stop(); config.windBurst = 0; }

  // 3) perle d'ender : visee + declenchement
  { const from = { x: 0, y: 66.6, z: 0 }; const a = tactics.pearlAim(from, { x: 0, y: 65, z: -30 }); const far = tactics.pearlAim(from, { x: 0, y: 65, z: -140 });
    const blocked = tactics.pearlAim(from, { x: 0, y: 65, z: -30 }, (x, y, z) => z < -10 && y < 75);
    res['3_perle_visee'] = { atteint_30_blocs: !!a && a.miss < 1.5, hors_portee_refuse: far === null, mur_detecte: blocked === null };
    const t = async (hp, usePearls) => { const w = makeWorld(flat); const bot = makeBot(w, { items: items('diamond_sword', 'ender_pearl') }); bot.health = hp; config.usePearls = usePearls;
      const st = ply(2, 'Loin', new Vec3(0.5, 65, -30)); bot.entities[2] = st; initFrozen(bot); bot.heldItem = bot._inv[0]; T += 20000; combat.start(st, 'test'); combat._tick(); await real(120); combat.stop();
      return bot._calls.equip.includes('ender_pearl>hand') && bot._calls.activate > 0; };
    res['3_perle_engagement'] = { lance: await t(20, true), pas_si_pv_bas: !(await t(9, true)), pas_si_desactive: !(await t(20, false)) };
    config.usePearls = true; }

  // 4) bouclier : leve entre deux coups, jamais si totem prioritaire ou pas de bouclier
  { const run = async (opts, mode, label) => { config.shieldMode = mode; config.useShield = true; T += 50000;
      const w = makeWorld(flat); const bot = makeBot(w, opts); let up = 0; let down = 0;
      bot.activateItem = () => { up++; }; bot.deactivateItem = () => { down++; };
      const st = ply(2, 'Steve', new Vec3(0.5, 65, -2.0)); bot.entities[2] = st; initFrozen(bot); bot.heldItem = bot._inv.find((i) => /sword/.test(i.name)); combat.start(st, 'test');
      await tickN(bot, 100); const hits = bot._calls.attack.length; combat.stop(); return { up, down, hits }; };
    const a = await run({ items: items('diamond_sword'), slots: [[45, 'shield']] }, 'totem', 'a');
    res['4_bouclier'] = { leve_et_baisse: a.up >= 2 && a.down >= 2, frappe_quand_meme: a.hits >= 4 };
    const b = await run({ items: items('diamond_sword', 'totem_of_undying', 'shield') }, 'totem', 'b');
    res['4_totem_prioritaire'] = { jamais_leve: b.up === 0 };
    const c = await run({ items: items('diamond_sword') }, 'totem', 'c');
    res['4_sans_bouclier'] = { jamais_leve: c.up === 0 };
    config.shieldMode = 'totem'; }

  // 5) Wind Burst I / II / III : modele de comparaison
  const table = [1, 2, 3].map((l) => tactics.windBurstModel(l));
  const bestDps = table.reduce((m, r) => (r.effDps > m.effDps ? r : m)); const bestHit = table.reduce((m, r) => (r.effHit > m.effHit ? r : m));
  res['5_modele'] = { trois_niveaux: table.length === 3, cycle_croit_avec_le_niveau: table[0].cycleSec < table[1].cycleSec && table[1].cycleSec < table[2].cycleSec, plus_gros_coup_niveau_3: bestHit.level === 3 };
  console.log(JSON.stringify({ res, table, meilleur_dps: bestDps.level, meilleur_coup: bestHit.level }, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS PVP2 OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
