// Le rangement ne se declenche que sur un besoin reel
const { ROOT, makeWorld, makeBot } = require('./mock');
const inventory = require(ROOT + 'modules/inventory');
const res = {}; const realNow = Date.now.bind(Date); let T = realNow();
const mk = (specs, failClicks = false) => { const bot = makeBot(makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')), {}); const slots = new Array(46).fill(null); const moves = []; const tossed = [];
  specs.forEach(([slot, name, count = 1]) => { slots[slot] = { slot, name, count, type: bot.registry.itemsByName[name].id }; });
  bot.inventory = { slots, items: () => slots.filter((s, i) => s && i >= 9 && i <= 44), emptySlotCount: () => slots.slice(9, 45).filter((s) => !s).length };
  bot.moveSlotItem = async (a, b) => { moves.push([a, b]); if (failClicks) return; const p = slots[a]; const q = slots[b]; slots[b] = p; slots[a] = q; if (p) p.slot = b; if (q) q.slot = a; };
  bot.toss = async (type) => { const i = slots.findIndex((s) => s && s.type === type); tossed.push(slots[i].name); slots[i] = null; };
  const st = { combat: { busy: false, isBusy() { return this.busy; } }, elytra: { isActive: () => false }, mining: { isActive: () => false } };
  const si = global.setInterval; global.setInterval = () => 0; inventory.init(bot, st); global.setInterval = si; return { bot, slots, moves, tossed, st }; };
const ok = (specs) => specs; const need = ['diamond_sword', 'mace', 'diamond_axe', 'wind_charge', 'ender_pearl', 'golden_apple', 'water_bucket', 'firework_rocket', 'bow'];
const bar = need.map((n, i) => [36 + i, n]);                                  // tout est deja dans la barre
(async () => {
  Date.now = () => T;
  // 1) deja range : aucun clic ni lancer, meme apres de nombreux passages
  { const x = mk(ok(bar.concat([[10, 'bread', 8], [11, 'stone', 64]]))); for (let i = 0; i < 10; i++) { T += 6000; await inventory._tick(); }
    res['1_deja_range'] = { aucun_clic: x.moves.length === 0, rien_jete: x.tossed.length === 0, plan_vide: inventory.plan().length === 0 }; }
  // 2) un objet manque dans la barre : on le range UNE fois, puis plus rien
  { const specs = bar.slice(0, 8).concat([[44, 'dirt'], [12, 'bow']]); const x = mk(specs); T += 6000; await inventory._tick(); const apres1 = x.moves.length; for (let i = 0; i < 6; i++) { T += 6000; await inventory._tick(); }
    res['2_besoin_reel'] = { arc_range: x.slots.slice(36, 45).some((s) => s && s.name === 'bow'), un_seul_deplacement: apres1 === 1 && x.moves.length === 1 }; }
  // 3) clic refuse par le serveur : une seule tentative, puis attente (5 min) ; reessai si l'inventaire change
  { const specs = bar.slice(0, 8).concat([[44, 'dirt'], [12, 'bow']]); const x = mk(specs, true); for (let i = 0; i < 8; i++) { T += 6000; await inventory._tick(); }
    const t1 = x.moves.length; T += 301000; await inventory._tick(); const t2 = x.moves.length;
    x.slots[20] = { slot: 20, name: 'bread', count: 4, type: x.bot.registry.itemsByName.bread.id }; T += 6000; await inventory._tick(); const t3 = x.moves.length;
    res['3_clic_refuse'] = { une_tentative_en_5_min: t1 === 1, reessai_apres_5_min: t2 === 2, reessai_si_l_inventaire_change: t3 === 3 }; }
  // 4) jamais en combat, ni dans les 3 s qui suivent ; reprise ensuite
  { const specs = bar.slice(0, 8).concat([[44, 'dirt'], [12, 'bow']]); const x = mk(specs); x.st.combat.busy = true; T += 6000; await inventory._tick(); const enCombat = x.moves.length;
    x.st.combat.busy = false; T += 1000; await inventory._tick(); const juste_apres = x.moves.length; T += 4000; await inventory._tick();
    res['4_combat'] = { rien_en_combat: enCombat === 0, rien_juste_apres: juste_apres === 0, reprend_ensuite: x.moves.length === 1 }; }
  // 5) places libres : on jette seulement quand il y en a trop peu (et que des dechets existent), une fois
  { const specs = bar.concat([[9, 'mace']]); for (let s = 10; s <= 34; s++) specs.push([s, s % 2 ? 'dirt' : 'cobblestone']); specs.push([35, 'bread']);   // 36 cases : 1 vide
    const x = mk(specs); const libres0 = x.bot.inventory.emptySlotCount(); T += 6000; await inventory._tick(); const t1 = x.tossed.length; for (let i = 0; i < 5; i++) { T += 6000; await inventory._tick(); }
    res['5_places_libres'] = { peu_de_places_au_depart: libres0 < 3, dechets_jetes: t1 >= 1 && t1 <= 3, pas_la_masse: !x.tossed.includes('mace'), plus_rien_ensuite_si_assez_de_places: x.bot.inventory.emptySlotCount() >= 3 ? x.tossed.length === t1 : true }; }
  Date.now = realNow;
  console.log(JSON.stringify(res, null, 1));
  const good = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(good ? 'TOUS LES TESTS INVENTAIRE OK' : 'ECHEC'); process.exit(good ? 0 : 1);
})();
