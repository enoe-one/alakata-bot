// Phantoms, anti-blocage, suivi (a pied et en elytres)
const { ROOT, Vec3, makeWorld, makeBot, logs } = require('./mock');
const config = require(ROOT + 'config'); const combat = require(ROOT + 'modules/combat'); const util = require(ROOT + 'modules/util');
const survival = require(ROOT + 'modules/survival'); const elytra = require(ROOT + 'modules/elytra'); const unstick = require(ROOT + 'modules/unstick'); const follow = require(ROOT + 'modules/follow');
const res = {}; let T = 3e9; Date.now = () => T; const real = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (x, y, z) => (y < 64 ? 'stone' : 'air');
const initFrozen = (bot) => { const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytra.init(bot); combat.init(bot); unstick.init(bot); follow.init(bot); global.setInterval = si; };
const mob = (id, name, pos, extra) => ({ id, type: 'mob', kind: 'Hostile mobs', name, position: pos, height: 0.6, ...extra });
const tickN = async (bot, n) => { for (let i = 0; i < n; i++) { T += 50; bot._physics(); combat._tick(); await new Promise((r) => setImmediate(r)); } };
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 100000);

(async () => {
  // 1) classification
  res['1_classification'] = {
    phantom: util.isHostileMob(mob(1, 'phantom', new Vec3(0, 0, 0))), slime: util.isHostileMob(mob(2, 'slime', new Vec3(0, 0, 0))),
    zombie: util.isHostileMob({ type: 'hostile', name: 'zombie', kind: 'Hostile mobs' }), ghast: util.isHostileMob({ type: 'mob', name: 'ghast' }),
    vache_non: !util.isHostileMob({ type: 'animal', name: 'cow', kind: 'Passive mobs' }), enderman_non: !util.isHostileMob({ type: 'hostile', name: 'enderman', kind: 'Hostile mobs' }),
    joueur_non: !util.isHostileMob({ type: 'player', username: 'Bob' }), objet_non: !util.isHostileMob({ type: 'other', name: 'item' }),
    phantom_vole: util.isFlyingMob({ name: 'phantom' }),
  };

  // 2) phantom : pas de poursuite a pied, arc si dispo, frappe quand il pique, l'aura le touche aussi
  config.crits = false; config.strafe = false; config.useBow = true; config.elytraMace = false;
  { const w = makeWorld(flat); const bot = makeBot(w, { items: ['diamond_sword', 'bow', { name: 'arrow', count: 20 }] }); const ph = mob(5, 'phantom', new Vec3(0.5, 72, -8)); bot.entities[5] = ph;
    initFrozen(bot); bot.heldItem = bot._inv[0]; combat.start(ph, 'test'); T += 5000; await tickN(bot, 4); await real(80);
    res['2_phantom_loin'] = { pas_de_poursuite_a_pied: !bot._calls.goals.includes('GoalFollow'), arc_equipe: bot._calls.equip.includes('bow>hand') };
    ph.position = new Vec3(0.5, 65, -1.8); combat.stop(); bot._calls.attack.length = 0; bot._calls.equip.length = 0; combat.start(ph, 'test'); T += 5000; await tickN(bot, 30);
    res['2_phantom_pique'] = { frappe: bot._calls.attack.length >= 1 }; combat.stop();
    config.aura = true; config.auraMobs = true; config.attackRange = 5; bot._calls.attack.length = 0; ph.position = new Vec3(0.5, 66, -4); T += 5000; combat._aura();
    res['2_aura_phantom'] = { frappe: bot._calls.attack.length === 1 && bot._calls.attack[0].name === 'phantom' }; config.aura = false; config.attackRange = 3.0; }

  // 3) anti-blocage : saut, nouveau chemin, on casse le bloc, abandon
  { const w = makeWorld(flat); w.set(1, 65, 0, 'stone'); w.set(1, 66, 0, 'stone'); const bot = makeBot(w, {}); initFrozen(bot);
    const goal = { x: 30, y: 65, z: 0, isEnd: () => false }; bot.pathfinder.goal = goal; bot.pathfinder.isMining = () => false; bot.pathfinder.isBuilding = () => false; bot.canDigBlock = () => true;
    bot.entity.yaw = Math.PI / 2; let gaveUp = 0; unstick.setOnGiveUp(() => { gaveUp++; });
    let jumped = false; const so = bot.setControlState; bot.setControlState = (c, v) => { if (c === 'jump' && v) jumped = true; so.call(bot, c, v); };
    const step = async (ms) => { for (let t = 0; t < ms; t += 500) { T += 500; unstick._tick(); await real(2); } };
    await step(3000); const lvl1 = jumped; await step(2500); const lvl2 = bot._calls.goals.includes(null); await real(220);
    await step(3000); const lvl3 = bot._calls.dig.length >= 1; await step(4000);
    res['3_unstick'] = { saut: lvl1, nouveau_chemin: lvl2, bloc_casse: lvl3, abandon: gaveUp === 1 };
    // il avance : rien ne se passe
    const w2 = makeWorld(flat); const b2 = makeBot(w2, {}); initFrozen(b2); b2.pathfinder.goal = goal; b2.pathfinder.isMining = () => false; b2.pathfinder.isBuilding = () => false; b2.canDigBlock = () => true;
    for (let i = 0; i < 30; i++) { T += 500; b2.entity.position = b2.entity.position.offset(0.8, 0, 0); unstick._tick(); }
    res['3_en_marche'] = { rien_a_signaler: b2._calls.dig.length === 0 && !b2._calls.goals.includes(null) }; }

  // 4) suivi : a pied, puis en elytres si le joueur vole ou s'il est loin
  { const run = async (playerPos, meta, items, mark) => { const w = makeWorld(flat); const bot = makeBot(w, { items }); initFrozen(bot); let flights = 0; const realF = elytra.followRun; elytra.followRun = async () => { flights++; return { ok: true }; };
      const st = { id: 7, type: 'player', username: 'Steve', name: 'player', position: playerPos, height: 1.8, equipment: [], metadata: meta }; bot.players = { Steve: { username: 'Steve', entity: st } }; bot.entities[7] = st;
      T += 20000; follow.start('Steve'); follow._tick(); await real(10); elytra.followRun = realF; follow.stop(); return { flights, goals: bot._calls.goals.slice() }; };
    const withFly = [{ name: 'elytra', count: 1 }, { name: 'firework_rocket', count: 8 }];
    const a = await run(new Vec3(20.5, 65, 0.5), {}, withFly);
    const b = await run(new Vec3(40.5, 90, 0.5), { 0: 0x80 }, withFly);
    const c = await run(new Vec3(150.5, 65, 0.5), {}, withFly);
    const d = await run(new Vec3(40.5, 90, 0.5), { 0: 0x80 }, []);
    res['4_suivi'] = { a_pied_si_proche: a.flights === 0 && a.goals.includes('GoalFollow'), vol_si_le_joueur_vole: b.flights === 1, vol_si_trop_loin: c.flights === 1, a_pied_sans_elytres: d.flights === 0 && d.goals.includes('GoalFollow') }; }

  // 5) suivi en vol : le bot rejoint un joueur qui plane puis se pose pres de lui quand il se pose
  { const w = makeWorld(flat); const bot = makeBot(w, { items: [{ name: 'firework_rocket', count: 64 }], slots: [[6, 'elytra']] }); elytra.init(bot);
    bot.entity.position = new Vec3(0.5, 95, 0.5); bot.entity.onGround = false; bot.entity.elytraFlying = true; bot.entity.velocity = new Vec3(0, 0, -1);
    bot.elytraFly = async () => { bot.entity.elytraFlying = true; }; const oa = bot.activateItem; bot.activateItem = () => { if (bot.heldItem && bot.heldItem.name === 'firework_rocket') bot.fireworkRocketDuration = 25; oa.call(bot); };
    const sim = setInterval(() => { const e = bot.entity; if (!e.elytraFlying) return; const dir = new Vec3(-Math.sin(e.yaw) * Math.cos(e.pitch), Math.sin(e.pitch), -Math.cos(e.yaw) * Math.cos(e.pitch));
      let sp = Math.hypot(e.velocity.x, e.velocity.y, e.velocity.z); sp += -dir.y * 0.06 - 0.012 * sp + (bot.fireworkRocketDuration > 0 ? 0.05 : 0); if (bot.fireworkRocketDuration > 0) bot.fireworkRocketDuration--;
      sp = Math.max(0.45, Math.min(3.2, sp)); e.velocity = dir.scaled(sp); e.velocity.y -= 0.03; e.position = e.position.plus(e.velocity);
      if (e.position.y <= 64) { e.position.y = 64; e.onGround = true; e.elytraFlying = false; e.velocity = new Vec3(0, 0, 0); } }, 50);
    const tgt = { x: 0.5, y: 95, z: -120 }; let flying = true; const tv = { x: 0, y: 0, z: -0.8 };
    const mover = setInterval(() => { if (flying) tgt.z += tv.z; }, 50);
    let maxD = 0; const watch = setInterval(() => { const d = Math.hypot(bot.entity.position.x - tgt.x, bot.entity.position.z - tgt.z); if (Date.now() >= 0) maxD = d; }, 200);
    const run = elytra.followRun(() => ({ pos: new Vec3(tgt.x, tgt.y, tgt.z), vel: flying ? tv : { x: 0, y: 0, z: 0 }, flying }), { maxSeconds: 60, reason: 'test' });
    await real(9000); const dFly = Math.hypot(bot.entity.position.x - tgt.x, bot.entity.position.z - tgt.z); const stillFlying = bot.entity.elytraFlying;
    flying = false; tgt.y = 65; const r = await run; clearInterval(sim); clearInterval(mover); clearInterval(watch); void maxD;
    const dEnd = Math.hypot(bot.entity.position.x - tgt.x, bot.entity.position.z - tgt.z);
    res['5_suivi_en_vol'] = { reste_pres_en_vol: dFly < 120 && stillFlying, atterri: r.ok === true && bot.entity.onGround === true, pres_du_joueur: dEnd < 70 }; console.log('dFly', dFly.toFixed(0), 'dEnd', dEnd.toFixed(0)); }

  console.log(JSON.stringify(res, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS NAV OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
