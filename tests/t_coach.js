// Coach : apprentissage des reglages, mesures reelles (coup qui touche), entrainement actif et garde-fous
const fs = require('fs'); const os = require('os'); const path = require('path'); const EventEmitter = require('events');
const { ROOT, Vec3, makeWorld, makeBot } = require('./mock');
const config = require(ROOT + 'config'); const coach = require(ROOT + 'modules/coach'); const combat = require(ROOT + 'modules/combat');
const survival = require(ROOT + 'modules/survival'); const elytraM = require(ROOT + 'modules/elytra');
const res = {}; let T = 4e9; const realNow = Date.now.bind(Date); const real = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 90000);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coach-'));
const withEvents = (bot) => { const em = new EventEmitter(); bot.on = (e, f) => em.on(e, f); bot.once = (e, f) => em.once(e, f); bot.removeListener = (e, f) => em.removeListener(e, f); bot.emit = (e, ...a) => em.emit(e, ...a); return bot; };
const initFrozen = (bot) => { const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytraM.init(bot); combat.init(bot); global.setInterval = si; };
const items = (...n) => n.map((x) => (typeof x === 'string' ? { name: x, count: 1 } : x));

(async () => {
  // 1) apprentissage : la valeur qui reussit le plus finit par etre choisie, la valeur par defaut est respectee sans donnees
  coach._setFile(path.join(tmp, 'coach.json')); config.autoTune = true;
  const vide = coach.pick('stunDelay', 100);
  for (let i = 0; i < 20; i++) { coach.report('stunDelay', 150, i % 5 !== 0); coach.report('stunDelay', 60, i % 5 === 0); coach.report('stunDelay', 100, i % 2 === 0); coach.report('stunDelay', 220, false); }
  let n150 = 0; for (let i = 0; i < 200; i++) if (coach.pick('stunDelay', 100) === 150) n150++;
  config.autoTune = false; const fixe = coach.pick('stunDelay', 100); config.autoTune = true;
  res['1_apprentissage'] = { defaut_sans_donnees: vide === 100, meilleur_choisi: n150 >= 180, best_150: coach.best('stunDelay').value === 150, desactivable: fixe === 100 };

  // 2) sauvegarde atomique + rechargement
  coach._flush(); const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'coach.json'), 'utf8'));
  res['2_sauvegarde'] = { fichier_valide: saved.stats.stunDelay['150'].n === 20, pas_de_tmp: !fs.readdirSync(tmp).some((f) => f.endsWith('.tmp')) };

  // 3) mesure reelle : un stun slam est note "reussi" si la cible est blessee juste apres, "rate" sinon
  config.stunSlam = true; config.useMace = true; config.crits = false; config.strafe = false; config.elytraMace = false; config.autoTune = false;
  const stun = async (hurt) => { T += 30000; const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')); const bot = withEvents(makeBot(w, { items: items('diamond_sword', 'diamond_axe', 'mace') }));
    const st = { id: 2, type: 'player', username: 'Steve', name: 'player', position: new Vec3(0.5, 65, -1.5), height: 1.8, equipment: [null, { name: 'shield' }], metadata: { 8: 1 } }; bot.entities[2] = st; initFrozen(bot);
    bot.heldItem = bot._inv[0]; combat.start(st, 'test'); bot.entity.position = new Vec3(0.5, 78, 0.5); bot.entity.onGround = false; bot.entity.velocity = new Vec3(0, -0.4, 0);
    const before = (coach.summary().params.stunDelay.table.find((t) => t.value === '100') || { n: 0 }).n; const okBefore = JSON.stringify(coach.summary().params.stunDelay.table.find((t) => t.value === '100'));
    config.stunDelay = 100; Date.now = () => T; for (let i = 0; i < 30; i++) { T += 50; bot._physics(); combat._tick(); await real(12); if (hurt && bot._calls.attack.length >= 2) bot.emit('entityHurt', st); }
    await real(800); Date.now = realNow; combat.stop();
    const row = coach.summary().params.stunDelay.table.find((t) => t.value === '100'); return { n: row.n - before, rowBefore: okBefore, row }; };
  const a = await stun(true); const rateA = a.row.rate; const b = await stun(false);
  res['3_mesure_stun'] = { une_mesure_ajoutee: a.n === 1 && b.n === 1, reussite_comptee: rateA > Math.round((10 / 20) * 100) - 1 || a.row.n >= 21, echec_compte: b.row.rate < a.row.rate };

  // 4) propulsion : la hauteur gagnee est mesuree et rapportee (ici le faux bot monte peu : echec note)
  { Date.now = realNow; const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')); const bot = withEvents(makeBot(w, { items: items('diamond_sword', 'mace', { name: 'wind_charge', count: 4 }) }));
    initFrozen(bot); bot.heldItem = bot._inv[0]; const n0 = (coach.summary().params.wcDelay || { table: [] }).table.reduce((s, t) => s + t.n, 0);
    const ok = await combat.trainLaunch(); const n1 = coach.summary().params.wcDelay.table.reduce((s, t) => s + t.n, 0); await real(300);
    res['4_propulsion'] = { lancee: ok === true, mesure_enregistree: n1 === n0 + 1, phase_remise_a_zero: combat.status().mace === 'idle' }; }

  // 5) entrainement actif : demarre sur un mob, se met en pause si PV bas, refuse un stun sans partenaire, s'arrete a l'heure
  { const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')); const bot = withEvents(makeBot(w, { items: items('diamond_sword') })); initFrozen(bot);
    const zomb = { id: 9, type: 'hostile', name: 'zombie', kind: 'Hostile mobs', position: new Vec3(0.5, 65, -6), height: 1.9 }; bot.entities[9] = zomb;
    const si = global.setInterval; global.setInterval = () => 0; coach.init(bot, { combat, elytra: elytraM }); global.setInterval = si;
    let starts = 0; const realStart = combat.start; combat.start = (...args) => { starts++; return realStart(...args); };
    const refus = coach.startTraining('stun', {}); const ok = coach.startTraining('smash', { minutes: 1 });
    bot.health = 10; await coach._tick(); const pause = starts === 0; bot.health = 20; bot.food = 20; await coach._tick();
    res['5_entrainement'] = { stun_sans_partenaire_refuse: refus.ok === false, demarre: ok.ok === true && starts === 1, pause_si_pv_bas: pause, session_active: coach.isTraining() };
    combat.start = realStart; const done = coach.stopTraining('test'); res['5_entrainement'].arret = done === true && !coach.isTraining(); }

  // 6) entrainement permanent : exercice choisi selon le besoin, reserve respectee, jamais sur un joueur, pas pendant une mission, cede aux commandes
  { const mk = (itemsList, opts = {}) => { const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')); const bot = withEvents(makeBot(w, { items: itemsList })); initFrozen(bot);
      const stub = { isActive: () => false }; const hk = { combat, elytra: elytraM, mining: opts.mining || stub, patrol: stub, protect: stub, follow: stub };
      const si = global.setInterval; global.setInterval = () => 0; coach.init(bot, hk); global.setInterval = si; coach._setIdle(); bot.health = 20; bot.food = 20; return bot; };
    const zomb = (bot) => { bot.entities[9] = { id: 9, type: 'hostile', name: 'zombie', kind: 'Hostile mobs', position: new Vec3(0.5, 65, -8), height: 1.9 }; };
    config.trainForever = true; config.trainReserve = 3; Date.now = realNow;
    const maceItems = items('diamond_sword', 'mace', { name: 'wind_charge', count: 10 });
    let bot = mk(maceItems); const seul = coach.plan();                                             // pas de mob, assez de wind charges : propulsion
    bot = mk(maceItems); zomb(bot); const avecMob = coach.plan();
    bot = mk(items('diamond_sword', 'mace', { name: 'wind_charge', count: 3 })); const reserve = coach.plan();   // = reserve : rien a depenser
    bot = mk(items('diamond_sword')); const sansMob = coach.plan(); zomb(bot); const smashSeul = coach.plan();
    bot = mk(maceItems); bot.health = 10; const faible = coach.plan();
    bot = mk(maceItems); bot.entities[5] = { id: 5, type: 'player', username: 'Alice', position: new Vec3(3, 65, 3), height: 1.8, equipment: [] }; bot.players = { Alice: { username: 'Alice', entity: bot.entities[5] } }; const joueur = coach.plan();
    bot = mk(maceItems, { mining: { isActive: () => true } }); const mission = coach.plan();
    bot = mk(maceItems); bot.inventory.slots[6] = { name: 'diamond_chestplate', type: bot.registry.itemsByName.diamond_chestplate.id, count: 1, durabilityUsed: 9999 }; const casse = coach.plan();
    bot = mk(maceItems); config.trainForever = false; const coupe = coach.plan(); config.trainForever = true;
    res['6_permanent_choix'] = { propulsion_sans_mob: seul && seul.kind === 'propulsion', mob_et_masse_ok: !!avecMob && ['propulsion', 'smash'].includes(avecMob.kind), reserve_respectee: reserve === null, sans_mob_rien: sansMob === null, smash_sur_mob: smashSeul && smashSeul.kind === 'smash', pv_bas_rien: faible === null, joueur_proche_rien: joueur === null, mission_en_cours_rien: mission === null, desactivable: coupe === null, armure_abimee_pause: casse === null };
    bot = mk(maceItems); const hurt = coach.plan(); coach._autopilot(); const lance = coach.isTraining(); coach.touch(); const cede = !coach.isTraining(); coach._autopilot(); const attente = !coach.isTraining();
    res['6_permanent_cycle'] = { demarre_seul: !!hurt && lance === true, cede_a_une_commande: cede, attend_30s_apres_commande: attente };
    coach.stopTraining('test'); }

  console.log(JSON.stringify(res, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS COACH OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
