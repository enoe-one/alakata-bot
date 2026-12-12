// Soin au repos, eau quand il brule (sans que le combat lui reprenne la main), saut, deblocage des toiles
const { ROOT, Vec3, makeWorld, makeBot } = require('./mock');
const config = require(ROOT + 'config'); const survival = require(ROOT + 'modules/survival'); const combat = require(ROOT + 'modules/combat');
const elytraM = require(ROOT + 'modules/elytra'); const unstick = require(ROOT + 'modules/unstick');
const res = {}; const real = (ms) => new Promise((r) => setTimeout(r, ms)); let T = 5e9; const realNow = Date.now.bind(Date);
const flat = (x, y, z) => (y < 64 ? 'stone' : 'air');
const items = (...n) => n.map((x) => (typeof x === 'string' ? { name: x, count: 1 } : x));
const capture = (bot) => { const fns = []; const si = global.setInterval; global.setInterval = (fn) => { fns.push(fn); return 0; }; survival.init(bot); elytraM.init(bot); combat.init(bot); unstick.init(bot); global.setInterval = si; return fns; };
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 60000);

(async () => {
  config.eatBelowFood = 14;
  // 1) soin : la regeneration naturelle demande une faim >= 18
  const eatCase = async (health, food, inv) => { const bot = makeBot(makeWorld(flat), { items: inv }); bot.health = health; bot.food = food; const fns = capture(bot);
    for (const fn of fns) await fn(); await real(30); return bot._calls.equip; };
  const bread = items({ name: 'bread', count: 8 });
  const a = await eatCase(15, 16, bread); const b = await eatCase(20, 16, bread); const c = await eatCase(15, 19, bread);
  const d = await eatCase(6, 19, items({ name: 'bread', count: 8 }, { name: 'golden_apple', count: 2 })); const e = await eatCase(20, 12, bread);
  res['1_soin'] = { blesse_et_faim_16_mange: a.includes('bread>hand'), pas_blesse_faim_16_ne_mange_pas: !b.includes('bread>hand'), faim_19_regenere_seul: !c.includes('bread>hand'),
    pv_tres_bas_pomme_doree: d.includes('golden_apple>hand'), faim_basse_mange_toujours: e.includes('bread>hand') };

  // 2) en feu : l'eau est posee seau en main meme si le combat tourne en meme temps
  { const bot = makeBot(makeWorld(flat), { items: items('diamond_sword', 'water_bucket') }); const acts = []; const oa = bot.activateItem; bot.activateItem = () => { acts.push(bot.heldItem && bot.heldItem.name); oa.call(bot); };
    const fns = capture(bot); bot.heldItem = bot._inv[0]; bot.entity.metadata = { 0: 1 };
    const zomb = { id: 9, type: 'hostile', name: 'zombie', kind: 'Hostile mobs', position: new Vec3(0.5, 65, -2), height: 1.9 }; bot.entities[9] = zomb; Date.now = () => T; combat.start(zomb, 'test');
    const run = fns[0](); const prise = survival.isPlacingWater();
    for (let i = 0; i < 14; i++) { T += 50; combat._tick(); await real(70); }
    await run; Date.now = realNow;
    res['2_feu'] = { main_et_vue_reservees: prise === true, seau_en_main_a_chaque_essai: acts.length >= 1 && acts.every((n) => n === 'water_bucket'), deux_essais_si_pas_d_eau: acts.length === 2, libere_ensuite: survival.isPlacingWater() === false };
    combat.stop(); }

  // 3) la survie ne coupe plus le saut des autres modules
  { const bot = makeBot(makeWorld(flat), {}); const fns = capture(bot); bot.setControlState('jump', true); for (const fn of fns) await fn(); res['3_saut_conserve'] = { saut_toujours_actif: bot._calls.controls.jump === true }; }

  // 4) saut dans le sens du deplacement (recul, pas de cote)
  { const w = makeWorld(flat); w.set(-1, 65, 0, 'stone'); w.set(0, 65, 1, 'stone');           // marche a gauche et derriere le bot (il regarde vers -z)
    const bot = makeBot(w, {}); capture(bot); bot.entity.yaw = 0; bot.entity.onGround = true; Date.now = () => T;
    const essai = (ctrls) => { T += 2000; bot.entity.onGround = true; bot.entity.velocity = new Vec3(0, 0, 0); ['forward', 'back', 'left', 'right', 'jump'].forEach((k) => { bot._calls.controls[k] = false; }); ctrls.forEach((k) => { bot._calls.controls[k] = true; }); combat._autoJump(); return bot._calls.controls.jump === true; };
    const devant = essai(['forward']); const gauche = essai(['left']); const arriere = essai(['back']); const droite = essai(['right']); Date.now = realNow;
    res['4_saut_directionnel'] = { rien_devant_pas_de_saut: devant === false, saute_pas_de_cote_vers_la_marche: gauche === true, saute_en_reculant_vers_la_marche: arriere === true, pas_de_saut_cote_libre: droite === false }; }

  // 5) toile d'araignee : il s'en degage
  { const w = makeWorld(flat); w.set(0, 65, 0, 'cobweb'); const bot = makeBot(w, {}); capture(bot); bot.canDigBlock = () => true;
    await unstick.breakAhead({ x: 20, y: 65, z: 0 }); res['5_toile'] = { toile_cassee: bot._calls.dig.includes('cobweb') }; }

  console.log(JSON.stringify(res, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS SURVIE OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
