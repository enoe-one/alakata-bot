const { ROOT, Vec3, makeWorld, makeBot, logs } = require('./mock');
const config = require(ROOT + 'config');
const combat = require(ROOT + 'modules/combat');
const lists = require(ROOT + 'modules/lists');
const res = {}; let T = 1e6; const realNow = Date.now.bind(Date);
const flat = (x, y, z) => (y < 64 ? 'stone' : 'air');
const imm = () => new Promise((r) => setImmediate(r));
const player = (id, name, pos, equipment) => ({ id, type: 'player', username: name, name: 'player', position: pos, height: 1.8, equipment: equipment || [] });
const survival = require(ROOT + 'modules/survival'); const elytraM = require(ROOT + 'modules/elytra');
const initFrozen = (bot) => { const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytraM.init(bot); combat.init(bot); global.setInterval = si; };
const tickFake = async (bot, n, each) => { for (let i = 0; i < n; i++) { T += 50; bot._physics(); combat._tick(); if (each) each(i); await imm(); } };
const withItems = (names) => names;
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 120000);

(async () => {
  // ---------- 1) rythme d'attaque selon l'arme + coups critiques (horloge simulee) ----------
  for (const [label, items, minGap, held] of [['epee_diamant', ['diamond_sword'], config.attackCooldown + 30, 'diamond_sword'], ['hache_diamant', ['diamond_axe'], 1030, 'diamond_axe']]) {
    Date.now = () => T; T += 1e7;
    const w = makeWorld(flat); const bot = makeBot(w, { items });
    const st = player(2, 'Steve', new Vec3(0.5, 65, -1.7)); bot.entities[2] = st; initFrozen(bot);
    bot.heldItem = bot._inv[0]; combat.start(st, 'test');
    await tickFake(bot, 130); // 6,5 s
    const at = bot._calls.attack; const gaps = at.slice(1).map((a, i) => a.t - at[i].t);
    res[`1_${label}`] = { coups: at.length, ecart_min_ms: Math.min(...gaps), ecart_respecte: Math.min(...gaps) >= minGap, coups_critiques: at.filter((a) => a.vy < 0).length, arme: [...new Set(at.map((a) => a.held))] };
    combat.stop();
  }

  // ---------- 2) saut automatique devant un obstacle ----------
  Date.now = () => T;
  { const w = makeWorld(flat); const bot = makeBot(w, { items: ['iron_sword'] }); initFrozen(bot);
    w.set(0, 65, -1, 'stone'); // marche d'un bloc devant (yaw 0 = nord)
    bot._calls.controls.jump = false; combat._autoJump(); res['2_marche_1_bloc'] = { saute: bot._calls.controls.jump === true };
    const w2 = makeWorld(flat); const b2 = makeBot(w2, { items: ['iron_sword'] }); initFrozen(b2);
    w2.set(0, 65, -1, 'stone'); w2.set(0, 66, -1, 'stone'); combat._autoJump(); res['2_mur_de_2'] = { saute: b2._calls.controls.jump === true };
    const w3 = makeWorld(flat); const b3 = makeBot(w3, { items: ['iron_sword'] }); initFrozen(b3);
    w3.set(0, 65, -1, 'stone'); w3.set(0, 67, -1, 'stone'); combat._autoJump(); res['2_plafond_bas'] = { saute: b3._calls.controls.jump === true };
    // pas de strafe vers le vide / la lave
    const w4 = makeWorld((x, y, z) => (y < 64 ? (x >= 1 ? 'air' : 'stone') : 'air')); const b4 = makeBot(w4, { items: ['iron_sword'] }); initFrozen(b4);
    res['2_strafe_droite_vers_le_vide'] = { sur: combat._sideIsSafe(1) }; res['2_strafe_gauche_sol'] = { sur: combat._sideIsSafe(-1) };
    const w5 = makeWorld((x, y, z) => (y < 64 ? 'stone' : (x === 1 && y === 64 ? 'lava' : 'air'))); const b5 = makeBot(w5, {}); initFrozen(b5);
    res['2_strafe_vers_lave'] = { sur: combat._sideIsSafe(1) }; }

  // ---------- 3) repli prudent puis retour au combat ----------
  { T += 1e7; const w = makeWorld(flat); const bot = makeBot(w, { items: ['iron_sword'] }); bot.health = 4; initFrozen(bot);
    const strong = player(2, 'Boss', new Vec3(0.5, 65, -2), [null, null, { name: 'netherite_boots' }, { name: 'netherite_leggings' }, { name: 'netherite_chestplate' }, { name: 'netherite_helmet' }]);
    bot.entities[2] = strong; bot.heldItem = bot._inv[0]; logs.length = 0; combat.start(strong, 'test');
    await tickFake(bot, 40);
    const a1 = bot._calls.attack.length; const fled = bot._calls.goals.includes('GoalNear');
    bot.health = 19; await tickFake(bot, 40);
    res['3_repli'] = { attaques_pendant_repli: a1, objectif_de_fuite: fled, repli_logue: logs.some((l) => /Repli/.test(l)), retour_logue: logs.some((l) => /retour au combat/.test(l)), attaques_apres_soin: bot._calls.attack.length - a1 > 0 };
    combat.stop(); }
  { T += 1e7; const w = makeWorld(flat); const bot = makeBot(w, { items: ['iron_sword', 'totem_of_undying'], slots: [[45, 'totem_of_undying']] }); bot.health = 4; initFrozen(bot);
    const e = player(2, 'Boss', new Vec3(0.5, 65, -2)); bot.entities[2] = e; bot.heldItem = bot._inv[0]; combat.start(e, 'test'); await tickFake(bot, 30);
    res['3_totem_en_offhand_pas_de_repli'] = { attaque: bot._calls.attack.length > 0 }; combat.stop(); }

  // ---------- 4) bloque -> debloquage puis abandon temporaire ----------
  { T += 1e7; logs.length = 0; const w = makeWorld(flat); const bot = makeBot(w, { items: ['iron_sword'] }); initFrozen(bot);
    const far = player(2, 'Steve', new Vec3(0.5, 65, -12)); bot.entities[2] = far; bot.heldItem = bot._inv[0]; lists.addKill('Steve'); combat.start(far, 'kill liste');
    await tickFake(bot, 260); // 13 s : la position ne change jamais
    res['4_bloque'] = { debloquage_tente: logs.some((l) => /Bloque/.test(l)), abandon: logs.some((l) => /abandon temporaire/.test(l)), combat_arrete: !combat.isBusy() }; lists.removeKill('Steve'); }

  // ---------- 5) creeper : on frappe puis on recule ----------
  { T += 1e7; const w = makeWorld(flat); const bot = makeBot(w, { items: ['diamond_sword'] }); initFrozen(bot);
    const cr = { id: 2, type: 'hostile', name: 'creeper', position: new Vec3(0.5, 65, -1.8), height: 1.7 }; bot.entities[2] = cr; bot.heldItem = bot._inv[0]; combat.start(cr, 'test');
    let backSeen = false; await tickFake(bot, 60, () => { if (bot._calls.controls.back) backSeen = true; });
    res['5_creeper'] = { coups: bot._calls.attack.length, recule_apres_coup: backSeen }; combat.stop(); }

  // ---------- 6) masse : plongeon avec wind charge (temps reel) ----------
  Date.now = realNow;
  { const w = makeWorld(flat); const bot = makeBot(w, { items: ['diamond_sword', 'mace', 'wind_charge'] }); logs.length = 0;
    { const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytraM.init(bot); global.setInterval = si; } combat.init(bot); // vraie boucle interne (50 ms)
    const tgt = player(2, 'Steve', new Vec3(0.5, 65, -6.5)); bot.entities[2] = tgt; bot.heldItem = bot._inv[0];
    const phy = setInterval(() => bot._physics(), 50); combat.start(tgt, 'test');
    await new Promise((r) => setTimeout(r, 6000)); clearInterval(phy);
    const mc = bot._calls.attack.filter((a) => a.held === 'mace');
    res['6_masse'] = { plongeon_logue: logs.some((l) => /Plongeon a la masse/.test(l)), smash_logue: logs.filter((l) => /Smash/.test(l)), coups_masse: mc.length, descendant: mc.every((a) => a.vy < 0), hauteur_max_atteinte: +(Math.max(...[bot.entity.position.y]) ).toFixed(1), equip: bot._calls.equip.filter((e) => /wind|mace|sword/.test(e)).slice(0, 6), regarde_vers_le_bas: bot._calls.look.some((l) => l.pitch < -1.5) };
    combat.stop(); }
  // sans wind charge : pas de plongeon, l'epee reste en main
  { const w = makeWorld(flat); const bot = makeBot(w, { items: ['diamond_sword', 'mace'] }); logs.length = 0; { const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytraM.init(bot); global.setInterval = si; } combat.init(bot);
    const tgt = player(2, 'Steve', new Vec3(0.5, 65, -2)); bot.entities[2] = tgt; bot.heldItem = bot._inv[1]; const phy = setInterval(() => bot._physics(), 50); combat.start(tgt, 'test');
    await new Promise((r) => setTimeout(r, 2500)); clearInterval(phy);
    res['6_masse_sans_wind_charge'] = { coups_avec_epee: bot._calls.attack.filter((a) => a.held === 'diamond_sword').length, coups_masse: bot._calls.attack.filter((a) => a.held === 'mace').length, a_change_pour_epee: bot._calls.equip.includes('diamond_sword>hand') }; combat.stop(); }
  // masse seule dans l'inventaire : elle sert quand meme (sinon le bot ne ferait rien)
  { const w = makeWorld(flat); const bot = makeBot(w, { items: ['mace'] }); { const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytraM.init(bot); global.setInterval = si; } combat.init(bot);
    const tgt = player(2, 'Steve', new Vec3(0.5, 65, -2)); bot.entities[2] = tgt; bot.heldItem = bot._inv[0]; const phy = setInterval(() => bot._physics(), 50); combat.start(tgt, 'test');
    await new Promise((r) => setTimeout(r, 2500)); clearInterval(phy);
    res['6_masse_seule'] = { coups: bot._calls.attack.length }; combat.stop(); }

  console.log(JSON.stringify(res, null, 1)); process.exit(0);
})();
