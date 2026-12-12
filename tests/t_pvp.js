// Tests PvP : anticipation de l'arc, portee etendue + jeu de distance, kill aura, critiques sans sprint
const { ROOT, Vec3, makeWorld, makeBot } = require('./mock');
const config = require(ROOT + 'config');
const combat = require(ROOT + 'modules/combat');
const lists = require(ROOT + 'modules/lists');
const tactics = require(ROOT + 'modules/tactics');
const survival = require(ROOT + 'modules/survival'); const elytraM = require(ROOT + 'modules/elytra');
const res = {}; let T = 1e9;
const flat = (x, y, z) => (y < 64 ? 'stone' : 'air');
const imm = () => new Promise((r) => setImmediate(r));
const ply = (id, name, pos) => ({ id, type: 'player', username: name, name: 'player', position: pos, height: 1.8, equipment: [] });
const initFrozen = (bot) => { const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytraM.init(bot); combat.init(bot); global.setInterval = si; };
const tickN = async (bot, n) => { for (let i = 0; i < n; i++) { T += 50; bot._physics(); combat._tick(); await imm(); } };
Date.now = () => T;

(async () => {
  // 1) arc : on vise devant et au-dessus d'une cible qui court
  const a = tactics.leadAim({ x: 0, y: 65.6, z: 0 }, { x: 30, y: 65, z: 0 }, { x: 0, y: 0, z: 0.25 }, 1);
  const still = tactics.leadAim({ x: 0, y: 65.6, z: 0 }, { x: 30, y: 65, z: 0 }, { x: 0, y: 0, z: 0 }, 1);
  res.arc = { avance_z: a.z > 1.5, plus_haut_que_cible: still.y > 65.5, immobile_pas_de_decalage: Math.abs(still.z) < 1e-6 };

  // 2) portee 5 : frappe a 4,6 blocs, recule quand on est trop pres (kite), critiques sans sprint
  config.attackRange = 5; config.kite = true; config.crits = true; config.wtap = true; config.strafe = false;
  { const w = makeWorld(flat); const bot = makeBot(w, { items: ['diamond_sword'] });
    const sprintAtHit = []; const orig = bot.attack; bot.attack = (e) => { sprintAtHit.push(!!bot._calls.controls.sprint); orig(e); };
    const st = ply(2, 'Steve', new Vec3(0.5, 65, -3.5)); bot.entities[2] = st; initFrozen(bot);
    bot.heldItem = bot._inv[0]; combat.start(st, 'test');
    await tickN(bot, 100);
    res.portee_5 = { coups: bot._calls.attack.length, a_porte_etendue: bot._calls.attack.length >= 5, sprint_off_au_coup: sprintAtHit.length > 1 && sprintAtHit.slice(1).every((s) => s === false) };  // 1er coup ignore : lastAttack=0 au demarrage
    st.position = new Vec3(0.5, 65, -1.5); await tickN(bot, 3);
    res.kite_recule = { back: bot._calls.controls.back === true };
    combat.stop(); }

  // 3) kill aura (hors combat) : kill liste + mobs, jamais god / inconnus
  config.aura = true; config.auraMobs = true; config.attackRange = 5; config.kite = false;
  lists.addKill('Cible'); 
  const aura = async (ents) => { const w = makeWorld(flat); const bot = makeBot(w, { items: ['iron_sword'] }); bot.heldItem = bot._inv[0];
    ents.forEach((e) => { bot.entities[e.id] = e; }); initFrozen(bot); T += 5000; combat._aura(); return bot._calls.attack.map((x) => x.name); };
  res.aura = {
    kill_liste: (await aura([ply(2, 'Cible', new Vec3(0.5, 65, -4))])).join() === 'Cible',
    mob: (await aura([{ id: 3, type: 'hostile', name: 'zombie', position: new Vec3(0.5, 65, -4), height: 1.9 }])).join() === 'zombie',
    inconnu_ignore: (await aura([ply(4, 'Passant', new Vec3(0.5, 65, -2))])).length === 0,
    god_ignore: (await aura([ply(5, 'enoe_one', new Vec3(0.5, 65, -2))])).length === 0,
    hors_portee: (await aura([ply(6, 'Cible', new Vec3(0.5, 65, -7))])).length === 0,
  };
  // 4) declenchement du combo elytres + masse
  const eAll = require(ROOT + 'modules/elytra'); const realRun = eAll.maceRun; let calls = 0; eAll.maceRun = async () => { calls++; return { ok: true, hits: 0, reason: 'test' }; };
  const trig = async (items, opt) => { calls = 0; config.elytraMace = opt; config.aura = false; T += 1e5;
    const w = makeWorld(flat); const bot = makeBot(w, { items }); const st = ply(9, 'Loin', new Vec3(0.5, 65, -40)); bot.entities[9] = st;
    initFrozen(bot); bot.heldItem = bot._inv.find((i) => i.name === 'diamond_sword') || null; combat.start(st, 'test'); T += 50; combat._tick(); combat.stop(); return calls; };
  const full = [{ name: 'diamond_sword', count: 1 }, { name: 'mace', count: 1 }, { name: 'elytra', count: 1 }, { name: 'firework_rocket', count: 5 }];
  res.combo = {
    declenche: (await trig(full, true)) === 1,
    desactive_dans_le_panel: (await trig(full, false)) === 0,
    sans_masse: (await trig(full.filter((i) => i.name !== 'mace'), true)) === 0,
    sans_feux: (await trig(full.filter((i) => i.name !== 'firework_rocket'), true)) === 0,
  };
  eAll.maceRun = realRun; config.elytraMace = true;
  config.aura = false; lists.removeKill('Cible');
  console.log(JSON.stringify(res, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS PVP OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
