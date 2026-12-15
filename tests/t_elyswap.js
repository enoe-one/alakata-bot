// Echange d'armure en vol : plastron (chute libre) -> elytres (on fonce) -> plastron (avant le smash) -> elytres (remontee)
const { ROOT, Vec3, makeWorld, makeBot } = require('./mock');
const elytra = require(ROOT + 'modules/elytra'); const tactics = require(ROOT + 'modules/tactics');
const res = {}; const real = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 90000);

(async () => {
  const run = async ({ withPlate, swap, targetY = 65 }) => {
    const bot = makeBot(makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')), {});
    const slots = new Array(46).fill(null); const id = (n) => bot.registry.itemsByName[n].id;
    const put = (slot, name, count = 1) => { slots[slot] = { slot, name, count, type: id(name) }; };
    put(6, 'elytra'); if (withPlate) put(12, 'diamond_chestplate'); put(13, 'mace'); put(14, 'firework_rocket', 64); put(15, 'diamond_sword');
    bot.inventory = { slots, items: () => slots.filter((s, i) => s && i >= 9 && i <= 44), emptySlotCount: () => slots.slice(9, 45).filter((s) => !s).length };
    bot.quickBarSlot = 0; Object.defineProperty(bot, 'heldItem', { get: () => slots[36 + bot.quickBarSlot] || null, set: () => {}, configurable: true });
    bot.setQuickBarSlot = (i) => { bot.quickBarSlot = i; };
    const swapSlots = (a, b) => { const x = slots[a]; const y = slots[b]; slots[a] = y; slots[b] = x; if (x) x.slot = b; if (y) y.slot = a; };
    bot.moveSlotItem = async (a, b) => swapSlots(a, b);
    bot.equip = async (item, dest) => { if (dest === 'torso') swapSlots(item.slot, 6); else if (item.slot >= 36 && item.slot <= 44) bot.quickBarSlot = item.slot - 36; else swapSlots(item.slot, 36 + bot.quickBarSlot); };
    const swaps = []; const writes = []; const attacks = [];
    bot.activateItem = () => { const h = bot.heldItem; if (!h) return;
      if (/_chestplate$/.test(h.name) || h.name === 'elytra') { swapSlots(36 + bot.quickBarSlot, 6); swaps.push({ worn: slots[6].name, t: Date.now() }); if (slots[6].name !== 'elytra') bot.entity.elytraFlying = false; }
      else if (h.name === 'firework_rocket') bot.fireworkRocketDuration = 25; };
    bot._client = { write: (n, p) => { writes.push([n, p]); if (n === 'entity_action' && p.actionId === 'start_fall_flying' && slots[6] && slots[6].name === 'elytra' && !bot.entity.onGround) bot.entity.elytraFlying = true; } };
    const oa = bot.attack; bot.attack = (e) => { attacks.push({ held: bot.heldItem && bot.heldItem.name, worn: slots[6] && slots[6].name, vy: bot.entity.velocity.y }); oa(e); };
    bot.entity.id = 7; bot.entity.position = new Vec3(0.5, 70, 0.5); bot.entity.onGround = false; bot.entity.elytraFlying = true; bot.entity.velocity = new Vec3(0, 0, -1);
    elytra.init(bot);
    const sim = setInterval(() => { const e = bot.entity; if (e.onGround) return;
      if (e.elytraFlying) { const dir = new Vec3(-Math.sin(e.yaw) * Math.cos(e.pitch), Math.sin(e.pitch), -Math.cos(e.yaw) * Math.cos(e.pitch));
        let sp = Math.hypot(e.velocity.x, e.velocity.y, e.velocity.z); sp += -dir.y * 0.06 - 0.012 * sp + (bot.fireworkRocketDuration > 0 ? 0.05 : 0); if (bot.fireworkRocketDuration > 0) bot.fireworkRocketDuration--;
        sp = Math.max(0.45, Math.min(3.2, sp)); e.velocity = dir.scaled(sp); e.velocity.y -= 0.03; }
      else { e.velocity = new Vec3(e.velocity.x * 0.99, (e.velocity.y - 0.08) * 0.98, e.velocity.z * 0.99); }       // chute libre
      e.position = e.position.plus(e.velocity);
      if (e.position.y <= 64) { e.position.y = 64; e.onGround = true; e.elytraFlying = false; e.velocity = new Vec3(0, 0, 0); } }, 50);
    const ent = { id: 2, type: 'player', username: 'Steve', name: 'player', position: new Vec3(0.5, targetY, -60), height: 1.8, equipment: [] };
    const dives = [];
    const r = await elytra.maceRun(() => (attacks.length >= 1 && Date.now() - tEnd.t > 0 && attacks.length >= 2 ? null : { ent, vel: { x: 0, y: 0, z: 0 } }),
      { diveHeight: 30, reach: 3, swap, swapDist: 12, freefallMs: 200, maxSeconds: 60, reason: 'test', onDive: (d) => dives.push(d) });
    clearInterval(sim); return { r, swaps, writes, attacks, dives, bot, slots };
  };
  const tEnd = { t: 0 };

  const a = await run({ withPlate: true, swap: true });
  const worn = a.swaps.map((s) => s.worn);
  const gap12 = a.swaps.length >= 2 ? a.swaps[1].t - a.swaps[0].t : -1;
  const deploys = a.writes.filter((w) => w[0] === 'entity_action' && w[1].actionId === 'start_fall_flying').length;
  res['1_cible_au_sol'] = { termine_ok: a.r.ok === true, au_moins_un_smash: a.r.hits >= 1 && a.attacks.length >= 1,
    ordre_plastron_elytres_plastron: worn.slice(0, 3).join() === 'diamond_chestplate,elytra,diamond_chestplate',
    masse_en_main_au_coup: a.attacks.every((x) => x.held === 'mace'), plastron_porte_au_coup: a.attacks.every((x) => x.worn === 'diamond_chestplate'), en_chute_rapide: a.attacks.every((x) => x.vy < -0.4),
    chute_libre_environ_200ms: gap12 >= 150 && gap12 <= 450, redeploiement_envoye: deploys >= 1, resultat_rapporte: a.dives.length >= 1 && a.dives[0].hit === true && a.dives[0].swapDist === 12 && a.dives[0].freefallMs === 200,
    atterri_arme_pres_du_sol: a.bot.entity.onGround === true && a.slots[6].name === 'diamond_chestplate' };

  // cible en hauteur (tour, mob volant) : apres le smash, on remet les elytres pour remonter au lieu de s'ecraser
  const h = await run({ withPlate: true, swap: true, targetY: 100 });
  const wornH = h.swaps.map((s) => s.worn); const deploysH = h.writes.filter((w) => w[0] === 'entity_action' && w[1].actionId === 'start_fall_flying').length;
  res['1b_cible_en_hauteur'] = { termine_ok: h.r.ok === true, smash: h.r.hits >= 1, quatre_echanges_dans_l_ordre: wornH.slice(0, 4).join() === 'diamond_chestplate,elytra,diamond_chestplate,elytra', deux_redeploiements: deploysH >= 2 };

  const b = await run({ withPlate: false, swap: true });
  res['2_sans_plastron'] = { termine_ok: b.r.ok === true, aucun_echange: b.swaps.length === 0, smash_quand_meme: b.r.hits >= 1 };
  const c = await run({ withPlate: true, swap: false });
  res['3_option_desactivee'] = { aucun_echange: c.swaps.length === 0, smash_quand_meme: c.r.hits >= 1 };

  console.log(JSON.stringify({ res, ordre: worn, ordre_hauteur: wornH, ecart_ms: gap12 }, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS ECHANGE ARMURE OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
