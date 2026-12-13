// Entrainement (prerequis, piqué force), garde anti-expulsion, inventaire range, bouteilles d'XP
const fs = require('fs'); const os = require('os'); const path = require('path');
const { ROOT, Vec3, makeWorld, makeBot } = require('./mock');
const config = require(ROOT + 'config'); const coach = require(ROOT + 'modules/coach'); const combat = require(ROOT + 'modules/combat'); const elytra = require(ROOT + 'modules/elytra');
const survival = require(ROOT + 'modules/survival'); const kickguard = require(ROOT + 'modules/kickguard'); const inventory = require(ROOT + 'modules/inventory'); const xp = require(ROOT + 'modules/xp');
const res = {}; let T = 7e9; const realNow = Date.now.bind(Date); const real = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (x, y, z) => (y < 64 ? 'stone' : 'air');
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 90000);

(async () => {
  // 1) entrainement : meme cas que le signalement (masse + elytres + feux, mob proche)
  const scen = async (kind, dist, inv) => {
    const items = [{ name: 'diamond_sword', count: 1 }]; if (inv.includes('mace')) items.push({ name: 'mace', count: 1 }); if (inv.includes('elytra')) items.push({ name: 'elytra', count: 1 }); if (inv.includes('fw')) items.push({ name: 'firework_rocket', count: 64 });
    const bot = makeBot(makeWorld(flat), { items }); const z = { id: 9, type: 'hostile', name: 'zombie', kind: 'Hostile mobs', position: new Vec3(0.5, 65, -dist), height: 1.9 }; bot.entities[9] = z;
    const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytra.init(bot); combat.init(bot);
    const st = { isActive: () => false }; coach.init(bot, { combat, elytra, mining: st, patrol: st, protect: st, follow: st }); global.setInterval = si;
    let runs = 0; const orig = elytra.maceRun; elytra.maceRun = async () => { runs++; return { ok: true, hits: 0, reason: 'test' }; };
    bot.heldItem = bot._inv[0]; Date.now = () => T; T += 60000; config.elytraMace = true;
    const r = coach.startTraining(kind, { minutes: 1 }); await coach._tick(); for (let i = 0; i < 6; i++) { T += 50; combat._tick(); await real(5); }
    combat.stop(); coach.stopTraining('x'); elytra.maceRun = orig; Date.now = realNow; return { r, runs };
  };
  const a = await scen('elytra', 20, ['mace', 'elytra', 'fw']); const b = await scen('elytra', 6, ['mace', 'elytra', 'fw']);
  const c = await scen('elytra', 20, ['elytra', 'fw']); const d = await scen('elytra', 20, ['mace', 'elytra']); const e = await scen('smash', 6, ['mace', 'elytra', 'fw']);
  res['1_entrainement'] = { piqué_mob_loin: a.runs === 1, piqué_aussi_mob_proche: b.runs === 1, sans_masse_message: c.r.ok === false && /masse/.test(c.r.msg), sans_feux_message: d.r.ok === false && /feux/.test(d.r.msg), smash_proche_pas_de_piqué: e.runs === 0 && e.r.ok === true };

  // 2) garde anti-expulsion : classement, paliers de prudence, protections
  kickguard._reset(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kick-')), 'kicks.json'));
  const cl = kickguard.classify;
  res['2_classement'] = { protocole: cl("Internal Exception: io.netty.handler.codec.DecoderException: Failed to decode packet 'serverbound/minecraft:player_command'") === 'protocole', vol: cl('Flying is not enabled on this server') === 'vol', anticheat: cl('Kicked for cheating: Reach') === 'anticheat', spam: cl('disconnect.spam') === 'spam', timeout: cl('Timed out') === 'timeout', autre: cl('Server closed') === 'autre' };
  Object.assign(config, { aura: true, attackRange: 5, kite: true, wtap: true, elytraMace: true, chainSmash: true, kickGuard: true });
  kickguard.onKick('Kicked: Reach', { inCombat: false }); const p0 = config.aura === true;
  kickguard.onKick('Kicked: Reach', { inCombat: true }); const p1 = config.aura === false && config.attackRange <= 3 && config.kite === true;
  kickguard.onKick('Kicked: Speed hack', { inCombat: true }); const p2 = config.kite === false && config.wtap === false && config.elytraMace === true;
  kickguard.onKick('Kicked: Illegal', { inCombat: true }); const p3 = config.elytraMace === false && config.chainSmash === false;
  const p4 = kickguard.onKick('Kicked: Reach', { inCombat: true }).actions === null;
  res['2_prudence'] = { hors_combat_rien: p0, palier_1: p1, palier_2: p2, palier_3: p3, pas_au_dela: p4, journal: kickguard.summary().last.length === 5 };
  { const rec = []; const sent = []; const fake = { look: async (y, p) => { rec.push([y, p]); }, lookAt: async (pt) => { rec.push(['at', pt]); }, chat: (m) => sent.push([m, realNow()]) };
    kickguard.protect(fake); await fake.look(NaN, 0); await fake.look(1, 9); await fake.look(1, -9); await fake.lookAt({ x: NaN, y: 0, z: 0 }); await fake.lookAt({ x: 1, y: 2, z: 3 });
    fake.chat('a'); fake.chat('b'); fake.chat('c'); await real(3500);
    res['2_protections'] = { nan_ignore: rec.filter((r) => Number.isNaN(r[0])).length === 0, pitch_limite: rec.some((r) => r[1] === Math.PI / 2) && rec.some((r) => r[1] === -Math.PI / 2), lookAt_nan_ignore: rec.filter((r) => r[0] === 'at').length === 1,
      chat_espace: sent.length === 3 && sent[1][1] - sent[0][1] >= 1000 && sent[2][1] - sent[1][1] >= 1000 }; }
  Object.assign(config, { aura: false, attackRange: 3, kite: true, wtap: true, elytraMace: true, chainSmash: true });

  // 3) inventaire : tout le necessaire dans la barre d'acces rapide, sans deplacer ce qui y est deja, rien en combat
  const mkInv = (specs) => { const bot = makeBot(makeWorld(flat), {}); const slots = new Array(46).fill(null); const moves = []; const tossed = [];
    specs.forEach(([slot, name, count = 1]) => { slots[slot] = { slot, name, count, type: bot.registry.itemsByName[name].id }; });
    bot.inventory = { slots, items: () => slots.filter((s, i) => s && i >= 9 && i <= 44), emptySlotCount: () => slots.slice(9, 45).filter((s) => !s).length };
    bot.moveSlotItem = async (x, y) => { const p = slots[x]; const q = slots[y]; slots[y] = p; slots[x] = q; if (p) p.slot = y; if (q) q.slot = x; moves.push([x, y]); };
    bot.toss = async (type) => { const i = slots.findIndex((s) => s && s.type === type); tossed.push(slots[i].name); slots[i] = null; };
    return { bot, slots, moves, tossed }; };
  const need = ['diamond_sword', 'mace', 'diamond_axe', 'wind_charge', 'ender_pearl', 'golden_apple', 'water_bucket', 'firework_rocket', 'bow'];
  { const specs = need.map((n, i) => [10 + i, n]).concat([36, 37, 38, 39, 40, 41, 42, 43, 44].map((s, i) => [s, ['dirt', 'cobblestone', 'stone', 'bread', 'dirt', 'gravel', 'sand', 'dirt', 'cobblestone'][i]]));
    const { bot, slots, moves } = mkInv(specs); const hk = { combat: { isBusy: () => false }, elytra: { isActive: () => false }, mining: { isActive: () => false } };
    const si = global.setInterval; global.setInterval = () => 0; inventory.init(bot, hk); global.setInterval = si;
    const n1 = await inventory.organize(9); const hot = slots.slice(36, 45).filter(Boolean).map((s) => s.name); const n2 = await inventory.organize(9);
    res['3_inventaire'] = { tout_dans_la_barre: need.every((n) => hot.includes(n)), au_plus_9_deplacements: n1 === moves.length && n1 <= 9 && n1 >= 8, deja_range_rien_a_faire: n2 === 0 };
    const busy = mkInv(specs); const hk2 = { combat: { isBusy: () => true }, elytra: { isActive: () => false }, mining: { isActive: () => false } };
    global.setInterval = () => 0; inventory.init(busy.bot, hk2); global.setInterval = si; await inventory._tick(); res['3_inventaire'].rien_en_combat = busy.moves.length === 0; }
  { const specs = [[10, 'mace'], [36, 'diamond_sword']]; for (let s = 11; s <= 34; s++) specs.push([s, s % 2 ? 'dirt' : 'cobblestone'], ); for (let s = 37; s <= 44; s++) specs.push([s, 'bread']);
    const { bot, tossed } = mkInv(specs); const si = global.setInterval; global.setInterval = () => 0; inventory.init(bot, { combat: { isBusy: () => false }, elytra: { isActive: () => false }, mining: { isActive: () => false } }); global.setInterval = si;
    config.invMinFree = 3; const t = await inventory.freeSlots(); res['3_places_libres'] = { jette_des_dechets: t >= 1 && t <= 3, jamais_la_masse: !tossed.includes('mace') && tossed.every((n) => inventory.JUNK.has(n)) }; }

  // 4) bouteilles d'XP : seulement si Mending abime, hors combat, jusqu'a reparation
  { const mkXp = (enchants, bottlesN, busy) => { const bot = makeBot(makeWorld(flat), { items: [{ name: 'experience_bottle', count: bottlesN }, { name: 'diamond_sword', count: 1 }] });
      const chest = { slot: 6, name: 'diamond_chestplate', type: bot.registry.itemsByName.diamond_chestplate.id, count: 1, durabilityUsed: 300, enchants }; bot.inventory.slots[6] = chest;
      const oa = bot.activateItem; let thrown = 0; bot.activateItem = () => { if (bot.heldItem && bot.heldItem.name === 'experience_bottle') { thrown++; chest.durabilityUsed = Math.max(0, chest.durabilityUsed - 150); } oa.call(bot); };
      const hk = { combat: { isBusy: () => !!busy, nearestHostile: () => null }, elytra: { isActive: () => false } }; const si = global.setInterval; global.setInterval = () => 0; xp.init(bot, hk); global.setInterval = si; return { bot, chest, get thrown() { return thrown; } }; };
    const a1 = mkXp([{ name: 'mending', lvl: 1 }], 10); const n1 = await xp.repair(12);
    const a2 = mkXp([], 10); const n2 = await xp.repair(12); const a3 = mkXp([{ name: 'mending', lvl: 1 }], 0); const n3 = await xp.repair(12); const a4 = mkXp([{ name: 'mending', lvl: 1 }], 10, true); const n4 = await xp.repair(12);
    res['4_xp'] = { repare_puis_s_arrete: n1 === 2 && a1.chest.durabilityUsed === 0 && a1.bot._calls.equip.includes('experience_bottle>hand'), pas_de_mending_rien: n2 === 0, sans_bouteille_rien: n3 === 0, en_combat_rien: n4 === 0 }; }

  console.log(JSON.stringify(res, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS GESTION OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
