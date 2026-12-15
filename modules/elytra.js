/**
 * Vol en elytres : decollage (saut + feu d'artifice), croisiere vers un point, evitement d'obstacles,
 * arrondi a l'atterrissage, remise de la plastron ensuite. Sert aussi de parachute en cas de chute.
 * Le pilotage est decide par tactics.elytraSteer (fonction pure testee).
 */
const tactics = require('./tactics');
const gear = require('./gear');
const { log } = require('./log');

let bot = null;
let active = false; let abort = false; let phase = ''; let savedChest = null; let timer = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function init(b) { bot = b; active = false; abort = false; phase = ''; savedChest = null; clearInterval(timer); b.on('end', () => { active = false; clearInterval(timer); }); }

const chest = () => (bot && bot.inventory ? bot.inventory.slots[6] : null);
const wearing = () => { const c = chest(); return !!c && c.name === 'elytra'; };
const hasElytra = () => !!bot && !!bot.inventory && (wearing() || gear.has(bot, 'elytra'));
const fireworks = () => (!bot || !bot.inventory ? [] : bot.inventory.items()).filter((i) => i.name === 'firework_rocket').reduce((n, i) => n + i.count, 0);
const isActive = () => active;
const isFlying = () => !!(bot && bot.entity && bot.entity.elytraFlying);
let broken = null;                                       // raison si le serveur nous a expulse a cause d'un paquet d'elytres : on arrete d'en envoyer
const canFly = () => !!bot && !broken && hasElytra() && fireworks() > 0;
const markBroken = (why) => { broken = why; log('elytra', `Elytres desactivees jusqu'au redemarrage : ${why}`); };

// Demarrage du vol. mineflayer 4.39 envoie l'action 'start_elytra_flying' alors que le protocole 26.x la nomme 'start_fall_flying' :
// le nom inconnu est serialise en action 0 (stop_sleeping) et le serveur expulse le bot. On lit donc le nom dans la definition du protocole.
function elytraActionName() {
  try {
    const t = require('minecraft-data')(bot.version).protocol.play.toServer.types.packet_entity_action;
    const f = t[1].find((x) => x.name === 'actionId');
    const m = Array.isArray(f.type) && f.type[0] === 'mapper' ? f.type[1].mappings : null;
    const e = m && Object.entries(m).find(([, n]) => /fall_flying|elytra/.test(n));
    return e ? e[1] : null;
  } catch { return null; }
}
async function startElytra() {
  if (broken) throw new Error(`elytres desactivees (${broken})`);
  const name = elytraActionName();
  if (!name || !bot._client || typeof bot._client.write !== 'function') return bot.elytraFly();    // protocole a numeros : mineflayer sait deja
  if (bot.entity.elytraFlying) throw new Error('Already elytra flying');
  if (bot.entity.onGround) throw new Error('Unable to fly from ground');
  if (bot.entity.isInWater) throw new Error('Unable to elytra fly while in water');
  const chest = bot.inventory.slots[6];
  if (!chest || chest.name !== 'elytra') throw new Error('Elytra must be equip to start flying');
  bot._client.write('entity_action', { entityId: bot.entity.id, actionId: name, jumpBoost: 0 });
}

function status() {
  if (!bot) return { has: false, fireworks: 0, flying: false, active: false, phase: '' };
  return { has: hasElytra(), fireworks: fireworks(), flying: isFlying(), active, phase };
}

const solid = (b) => !!b && b.boundingBox === 'block';

function openSky(height = 8) {
  const p = bot.entity.position.floored();
  for (let y = 2; y <= height; y++) if (solid(bot.blockAt(p.offset(0, y, 0)))) return false;
  return true;
}
function groundDistance() { // hauteur au-dessus du premier bloc solide (max 80)
  const p = bot.entity.position;
  for (let d = 0; d <= 80; d++) { if (solid(bot.blockAt(p.offset(0, -d, 0).floored()))) return Math.max(0, d - 1 + (p.y - Math.floor(p.y))); }
  return 80;
}
function clearanceAhead(yaw, max = 40) { // distance libre devant (au niveau du bot, +-1)
  const p = bot.entity.position; const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  for (let d = 2; d <= max; d += 2) {
    for (const dy of [-1, 0, 1]) if (solid(bot.blockAt(p.offset(dx * d, dy, dz * d).floored()))) return d;
  }
  return max;
}
function elytraDurabilityLow() {
  const c = chest(); if (!c || c.name !== 'elytra') return false;
  return c.maxDurability && c.durabilityUsed !== undefined ? c.maxDurability - c.durabilityUsed <= 8 : false;
}

async function equipElytra() {
  if (wearing()) return true;
  const e = gear.find(bot, 'elytra'); if (!e) return false;
  const cur = chest(); savedChest = cur ? cur.name : null;
  await bot.equip(e, 'torso');
  return true;
}
async function restoreChest() {
  if (!savedChest) return;
  const it = gear.find(bot, savedChest); savedChest = null;
  if (it) { try { await bot.equip(it, 'torso'); } catch { /* ignore */ } }
}

let lastBoost = 0;
async function useFirework() {
  if (Date.now() - lastBoost < 900) return;
  const fw = gear.find(bot, 'firework_rocket'); if (!fw) return;
  lastBoost = Date.now();
  try {
    if (!bot.heldItem || bot.heldItem.name !== 'firework_rocket') await bot.equip(fw, 'hand');
    bot.activateItem();
  } catch { /* ignore */ }
}

async function takeoff() {
  if (isFlying()) return;
  if (!bot.entity.onGround) { await startElytra(); return; }      // deja en chute : on deploie directement
  bot.setControlState('jump', true); await sleep(120); bot.setControlState('jump', false);
  for (let i = 0; i < 24; i++) { if (!bot.entity.onGround && bot.entity.velocity.y < 0) break; await sleep(50); }
  await startElytra();
}

/**
 * Vole jusqu'a `pos` ({x,y,z}). opts : { stopDist, reason, maxSeconds, rescue }
 * Renvoie { ok, reason }.
 */
async function flyTo(pos, opts = {}) {
  if (!bot || !bot.entity) return { ok: false, reason: 'bot absent' };
  if (active) return { ok: false, reason: 'deja en vol' };
  const stopDist = opts.stopDist || 4;
  active = true; abort = false; phase = 'decollage';
  const result = await (async () => {
    try {
      if (!(await equipElytra())) return { ok: false, reason: "pas d'elytres dans l'inventaire" };
      if (!opts.rescue) {
        if (fireworks() === 0 && groundDistance() < 30) return { ok: false, reason: "pas de feux d'artifice et pas assez haut pour planer" };
        if (!openSky() && !isFlying()) return { ok: false, reason: 'ciel bouche au-dessus du bot (monte a l air libre)' };
      }
      log('elytra', `${opts.reason || 'Vol'} vers ${Math.round(pos.x)} ${Math.round(pos.y)} ${Math.round(pos.z)} (${fireworks()} feux)`);
      await takeoff();
      if (fireworks() > 0 && !opts.rescue) await useFirework();
    } catch (e) { return { ok: false, reason: `decollage impossible : ${e.message}` }; }

    const started = Date.now(); const maxMs = (opts.maxSeconds || 150) * 1000;
    return new Promise((resolve) => {
      let grace = 0;
      clearInterval(timer);
      timer = setInterval(() => {
        try {
          if (!bot.entity) { clearInterval(timer); return resolve({ ok: false, reason: 'bot absent' }); }
          const p = bot.entity.position;
          const hdist = Math.hypot(pos.x - p.x, pos.z - p.z);
          if (!isFlying()) {
            if (bot.entity.onGround || bot.entity.isInWater) { clearInterval(timer); return resolve({ ok: true, reason: hdist <= stopDist + 12 ? 'arrive' : 'atterri' }); }
            if (++grace > 30) { grace = 0; startElytra().catch(() => {}); }
            return undefined;
          }
          grace = 0;
          if (abort) { phase = 'arret'; }
          if (Date.now() - started > maxMs) { clearInterval(timer); return resolve({ ok: false, reason: 'delai de vol depasse' }); }
          const yaw0 = Math.atan2(-(pos.x - p.x), -(pos.z - p.z));
          const target = abort ? { x: p.x, y: p.y - 80, z: p.z } : pos;
          const d = tactics.elytraSteer({
            pos: { x: p.x, y: p.y, z: p.z }, vel: bot.entity.velocity, target, yaw: bot.entity.yaw,
            agl: groundDistance(), clearance: clearanceAhead(yaw0),
            hasFirework: fireworks() > 0, fireworkActive: bot.fireworkRocketDuration > 0, durabilityLow: elytraDurabilityLow(), rescue: !!opts.rescue,
          });
          phase = d.phase;
          bot.look(d.yaw, d.pitch, true).catch(() => {});
          if (d.firework) useFirework();
        } catch (e) { clearInterval(timer); resolve({ ok: false, reason: e.message }); }
        return undefined;
      }, 50);
    });
  })();
  clearInterval(timer);
  active = false; phase = '';
  await sleep(300);
  try { await restoreChest(); await gear.equipWeapon(bot); } catch { /* ignore */ }
  log('elytra', result.ok ? `Atterrissage (${result.reason})` : `Vol annule : ${result.reason}`);
  return result;
}

// Parachute : en pleine chute sans seau d'eau
async function rescue() {
  if (active || isFlying() || !bot.entity || bot.entity.onGround || bot.entity.isInWater) return false;
  if (!hasElytra()) return false;
  const p = bot.entity.position;
  log('elytra', 'Chute detectee : deploiement des elytres');
  const r = await flyTo({ x: p.x, y: p.y - groundDistance(), z: p.z }, { rescue: true, stopDist: 2, maxSeconds: 90, reason: 'Parachute' });
  return r.ok;
}

// ---------- echange d'armure en vol (clic droit) ----------
// Tenir un plastron ou des elytres et faire clic droit les equipe et rend l'ancienne piece dans la meme case de la barre : un echange tient
// en quelques paquets envoyes dans le meme tick (selection de la case, clic droit, retour a la masse), sans clic d'inventaire ni attente du serveur.
const PLATE_RANK = ['netherite', 'diamond', 'iron', 'chainmail', 'golden', 'leather'];
const plateItems = () => bot.inventory.items().filter((i) => /_chestplate$/.test(i.name)).sort((a, b) => PLATE_RANK.indexOf(a.name.split('_')[0]) - PLATE_RANK.indexOf(b.name.split('_')[0]));
let swapIdx = null; let maceIdx = null;            // cases de la barre (0-8) : piece non portee / masse
const inBar = (it) => !!it && it.slot >= 36 && it.slot <= 44;
async function prepareSwap() {                      // plastron de rechange et masse dans la barre d'acces rapide (au sol ou en vol, avant le piqué)
  swapIdx = null; maceIdx = null;
  try {
    let plate = plateItems()[0]; let mace = gear.pickMace(bot, 2);
    if (!plate || !mace || typeof bot.moveSlotItem !== 'function' || typeof bot.setQuickBarSlot !== 'function') return false;
    const free = (avoid) => {
      for (let sl = 36; sl <= 44; sl++) if (!bot.inventory.slots[sl] && !avoid.includes(sl)) return sl;
      for (let sl = 36; sl <= 44; sl++) { const c = bot.inventory.slots[sl]; if (c && !avoid.includes(sl) && !['firework_rocket', 'ender_pearl', 'golden_apple'].includes(c.name)) return sl; }
      return null;
    };
    if (!inBar(mace)) { const dst = free([plate.slot]); if (dst === null) return false; await bot.moveSlotItem(mace.slot, dst); mace = gear.pickMace(bot, 2); }
    plate = plateItems()[0];
    if (!inBar(plate)) { const dst = free([mace.slot]); if (dst === null) return false; await bot.moveSlotItem(plate.slot, dst); plate = plateItems()[0]; }
    if (!inBar(mace) || !inBar(plate)) return false;
    const fw = bot.inventory.items().find((i) => i.name === 'firework_rocket');   // feux dans la barre aussi : les tenir ne doit pas deloger la masse
    if (fw && !inBar(fw)) { const dst = free([mace.slot, plate.slot]); if (dst !== null) await bot.moveSlotItem(fw.slot, dst); }
    swapIdx = plate.slot - 36; maceIdx = mace.slot - 36;
    return swapIdx !== maceIdx;
  } catch { swapIdx = null; maceIdx = null; return false; }
}
function quickSwap() { const back = maceIdx; bot.setQuickBarSlot(swapIdx); bot.activateItem(); bot.setQuickBarSlot(back); }
const backToMace = () => { if (maceIdx !== null && bot.quickBarSlot !== maceIdx) bot.setQuickBarSlot(maceIdx); };
function deployNow() {                              // demarre le vol sans verifier l'inventaire local (il a quelques ms de retard) : le serveur traite les paquets dans l'ordre
  const name = elytraActionName();
  if (name && bot._client && typeof bot._client.write === 'function') bot._client.write('entity_action', { entityId: bot.entity.id, actionId: name, jumpBoost: 0 });
  else if (typeof bot.elytraFly === 'function') bot.elytraFly().catch(() => {});
}

/**
 * Combo elytres + masse : monte au-dessus de la cible, pique avec la masse en main, frappe en chute, remonte, recommence.
 * getAim() -> { ent, vel } (vel = vitesse de la cible en blocs/tick) ou null si la cible est perdue.
 * opts : { diveHeight, reach, maxSeconds, shouldAbort(), reason }.  Renvoie { ok, hits, reason }.
 */
async function maceRun(getAim, opts = {}) {
  if (!bot || !bot.entity) return { ok: false, hits: 0, reason: 'bot absent' };
  if (active) return { ok: false, hits: 0, reason: 'deja en vol' };
  const diveHeight = opts.diveHeight || 35; const reach = Math.max(opts.reach || 3, 3);
  const swapDist = opts.swapDist || 12; const freefallMs = opts.freefallMs == null ? 200 : opts.freefallMs;
  active = true; abort = false; phase = 'decollage';
  let hits = 0; let swapOn = false;
  const failed = await (async () => {
    try {
      if (!gear.has(bot, 'mace') && !(bot.heldItem && bot.heldItem.name === 'mace')) return 'pas de masse';
      if (!(await equipElytra())) return "pas d'elytres dans l'inventaire";
      if (fireworks() === 0) return "pas de feux d'artifice";
      if (!isFlying() && !openSky(10)) return 'ciel bouche au-dessus du bot';
      swapOn = opts.swap !== false && await prepareSwap();
      log('elytra', `${opts.reason || 'Elytres + masse'} : hauteur de piqué ${diveHeight} (${fireworks()} feux), echange d'armure en vol ${swapOn ? `actif (plastron a ${swapDist} blocs, chute libre ${freefallMs} ms)` : 'inactif (pas de plastron de rechange ou de barre libre)'}`);
      await takeoff(); await useFirework();
    } catch (e) { return `decollage impossible : ${e.message}`; }
    return null;
  })();
  let result;
  if (failed) result = { ok: false, hits: 0, reason: failed };
  else {
    const started = Date.now(); const maxMs = (opts.maxSeconds || 120) * 1000;
    result = await new Promise((resolve) => {
      let mode = 'climb'; let diveStartY = 0; let lastHit = 0; let equipping = false; let grace = 0; let ending = null;
      let sw = 'elytra'; let swPhase = null; let swT = 0; let redeployUntil = 0; let dive = null;      // etat de l'echange d'armure
      const endDive = (hit) => { if (dive && opts.onDive) { try { opts.onDive({ swapDist: dive.swapDist, freefallMs: dive.freefallMs, hit }); } catch { /* ignore */ } } dive = null; };
      const toElytra = (why) => {                                       // plastron -> elytres et redeploiement (apres le smash, ou avant un atterrissage doux)
        if (!swapOn || sw !== 'plate') return;
        quickSwap(); deployNow(); sw = 'elytra'; swPhase = null; redeployUntil = Date.now() + 700; log('elytra', `Echange : elytres (${why})`);
      };
      const finish = (reason) => { clearInterval(timer); endDive(false); resolve({ ok: true, hits, reason }); };
      clearInterval(timer);
      timer = setInterval(() => {
        try {
          if (!bot.entity) { clearInterval(timer); return resolve({ ok: false, hits, reason: 'bot absent' }); }
          const p = bot.entity.position; const now = Date.now();
          const swapBusy = swapOn && (swPhase === 'free' || swPhase === 'armor' || now < redeployUntil);
          if (swapBusy && (bot.entity.onGround || bot.entity.isInWater)) return finish(ending || 'atterri');
          if (!isFlying() && !swapBusy) {
            if (bot.entity.onGround || bot.entity.isInWater) return finish(ending || 'atterri');
            if (++grace > 30) { grace = 0; startElytra().catch(() => {}); }
            return undefined;
          }
          grace = 0;
          const aim = getAim();
          if (!ending) {
            if (!aim) ending = 'cible perdue';
            else if (abort) ending = 'arret demande';
            else if (opts.shouldAbort && opts.shouldAbort()) ending = 'repli';
            else if (elytraDurabilityLow()) ending = 'elytres usees';
            else if (fireworks() === 0 && mode === 'climb' && p.y - aim.ent.position.y < diveHeight) ending = "plus de feux d'artifice";
            else if (now - started > maxMs) ending = 'delai depasse';
            if (ending) log('elytra', `Fin du combo elytres + masse : ${ending}`);
          }
          if (ending) {                                                      // atterrissage doux (avec les elytres : on les remet d'abord)
            if (sw === 'plate' && groundDistance() > 6) toElytra('atterrissage');
            const d = tactics.elytraSteer({
              pos: { x: p.x, y: p.y, z: p.z }, vel: bot.entity.velocity, target: { x: p.x, y: p.y - 80, z: p.z }, yaw: bot.entity.yaw,
              agl: groundDistance(), clearance: clearanceAhead(bot.entity.yaw), hasFirework: false, fireworkActive: false, durabilityLow: elytraDurabilityLow(), rescue: true,
            });
            phase = d.phase; bot.look(d.yaw, d.pitch, true).catch(() => {});
            return undefined;
          }
          const ent = aim.ent; const v = aim.vel || { x: 0, y: 0, z: 0 };
          const speed = Math.max(0.8, Math.hypot(bot.entity.velocity.x, bot.entity.velocity.y, bot.entity.velocity.z));
          const body = ent.position.offset(0, ent.height * 0.5, 0);
          const d3 = p.offset(0, 1.62, 0).distanceTo(body);
          const t = Math.min(25, d3 / speed);                                // ticks avant l'impact : on vise devant la cible
          const lead = { x: ent.position.x + v.x * t, y: ent.position.y + Math.max(-3, Math.min(3, (v.y || 0) * t)), z: ent.position.z + v.z * t };
          const yawT = Math.atan2(-(lead.x - p.x), -(lead.z - p.z));
          const d = tactics.maceDiveSteer({
            mode, pos: { x: p.x, y: p.y, z: p.z }, vel: bot.entity.velocity, target: lead, yaw: bot.entity.yaw,
            agl: groundDistance(), clearance: clearanceAhead(yawT), hasFirework: fireworks() > 0, fireworkActive: bot.fireworkRocketDuration > 0,
            diveHeight,
          });
          if (d.mode !== mode) {
            if (d.mode === 'dive') {
              diveStartY = p.y; log('elytra', `Pique sur ${ent.username || ent.name} depuis ${(p.y - ent.position.y).toFixed(0)} blocs`);
              if (swapOn) {
                dive = { swapDist, freefallMs }; backToMace();
                if (d3 > swapDist + 6) { quickSwap(); sw = 'plate'; swPhase = 'free'; swT = now; log('elytra', 'Echange 1 : plastron (chute libre : la distance de chute se cumule)'); }
              }
            } else if (mode === 'dive') {                                   // piqué termine sans smash (rate) ou apres le smash
              endDive(false); toElytra('remontee');
            }
            mode = d.mode;
          }
          phase = d.phase;
          bot.look(d.yaw, d.pitch, true).catch(() => {});
          if (swapOn && swPhase === 'free' && now - swT >= freefallMs) {     // fin de la chute libre : on reprend les elytres et on fonce
            quickSwap(); deployNow(); sw = 'elytra'; swPhase = null; redeployUntil = now + 700; log('elytra', 'Echange 2 : elytres (je fonce vers la cible)');
          }
          if (mode === 'dive') {
            if (swapOn && sw === 'elytra' && swPhase === null && now >= redeployUntil && d3 <= swapDist) {   // juste avant le coup : le plastron
              quickSwap(); sw = 'plate'; swPhase = 'armor'; log('elytra', `Echange 3 : plastron (cible a ${d3.toFixed(0)} blocs)`);
            }
            const held = bot.heldItem && bot.heldItem.name === 'mace';
            if (!held && !equipping) {                                        // la masse en main pour le coup (le feu d'artifice l'a remplacee)
              if (swapOn) backToMace();
              else { const m = gear.find(bot, 'mace'); if (m) { equipping = true; bot.equip(m, 'hand').catch(() => {}).finally(() => { equipping = false; }); } }
            }
            const maxReach = Math.min(5.5, reach + Math.min(1.5, speed * 0.5));
            if (held && d3 <= maxReach && bot.entity.velocity.y < -0.4 && now - lastHit > 800) {
              bot.attack(ent); lastHit = now; hits++;
              log('elytra', `Smash en piqué ! chute ~${(diveStartY - p.y).toFixed(1)} blocs (~ +${tactics.maceBonus(diveStartY - p.y)} degats)`);
              endDive(true); mode = 'recover';
              if (groundDistance() > 6) toElytra('apres le smash');
            }
          } else if (d.firework) useFirework();
        } catch (e) { clearInterval(timer); resolve({ ok: false, hits, reason: e.message }); }
        return undefined;
      }, 50);
    });
  }
  clearInterval(timer);
  active = false; phase = ''; swapIdx = null; maceIdx = null;
  await sleep(300);
  try { await restoreChest(); await gear.equipWeapon(bot); } catch { /* ignore */ }
  log('elytra', result.ok ? `Combo termine (${result.hits} smash, ${result.reason})` : `Combo annule : ${result.reason}`);
  return result;
}

/**
 * Suivi en elytres. getAim() -> { pos, vel, flying } (le joueur suivi) ou null. Tant qu'il vole, on vise un point 40 blocs devant lui
 * (le pilote ne cherche pas a atterrir) ; des qu'il se pose, on se pose pres de lui. Renvoie { ok, reason }.
 */
async function followRun(getAim, opts = {}) {
  if (!bot || !bot.entity) return { ok: false, reason: 'bot absent' };
  if (active) return { ok: false, reason: 'deja en vol' };
  active = true; abort = false; phase = 'decollage';
  const prelude = await (async () => {
    try {
      if (!(await equipElytra())) return "pas d'elytres dans l'inventaire";
      if (!isFlying()) {
        if (fireworks() === 0 && groundDistance() < 30) return "pas de feux d'artifice et pas assez haut pour planer";
        if (!openSky()) return 'ciel bouche au-dessus du bot';
      }
      log('elytra', `${opts.reason || 'Suivi en vol'} (${fireworks()} feux)`);
      await takeoff(); if (fireworks() > 0) await useFirework();
    } catch (e) { return `decollage impossible : ${e.message}`; }
    return null;
  })();
  let result = { ok: false, reason: prelude };
  if (!prelude) {
    const started = Date.now(); const maxMs = (opts.maxSeconds || 900) * 1000;
    result = await new Promise((resolve) => {
      let grace = 0; clearInterval(timer);
      timer = setInterval(() => {
        try {
          if (!bot.entity) { clearInterval(timer); return resolve({ ok: false, reason: 'bot absent' }); }
          const p = bot.entity.position;
          if (!isFlying()) {
            if (bot.entity.onGround || bot.entity.isInWater) { clearInterval(timer); return resolve({ ok: true, reason: 'atterri' }); }
            if (++grace > 30) { grace = 0; startElytra().catch(() => {}); }
            return undefined;
          }
          grace = 0;
          const aim = getAim();
          const ending = abort || !aim || Date.now() - started > maxMs;
          let target;
          if (ending) target = { x: p.x, y: p.y - 80, z: p.z };                 // on se pose doucement ici
          else if (aim.flying) {
            const sp = Math.hypot(aim.vel.x, aim.vel.z);
            target = sp > 0.15 ? { x: aim.pos.x + (aim.vel.x / sp) * 40, y: aim.pos.y, z: aim.pos.z + (aim.vel.z / sp) * 40 } : aim.pos;
          } else target = aim.pos;                                              // il s'est pose : on atterrit pres de lui
          phase = ending ? 'arret' : (aim.flying ? 'suivi' : 'atterrissage');
          const yaw0 = Math.atan2(-(target.x - p.x), -(target.z - p.z));
          const d = tactics.elytraSteer({
            pos: { x: p.x, y: p.y, z: p.z }, vel: bot.entity.velocity, target, yaw: bot.entity.yaw,
            agl: groundDistance(), clearance: clearanceAhead(yaw0),
            hasFirework: fireworks() > 0, fireworkActive: bot.fireworkRocketDuration > 0, durabilityLow: elytraDurabilityLow(), rescue: ending,
          });
          bot.look(d.yaw, d.pitch, true).catch(() => {});
          if (d.firework) useFirework();
        } catch (e) { clearInterval(timer); resolve({ ok: false, reason: e.message }); }
        return undefined;
      }, 50);
    });
  }
  clearInterval(timer);
  active = false; phase = '';
  await sleep(300);
  try { await restoreChest(); await gear.equipWeapon(bot); } catch { /* ignore */ }
  log('elytra', result.ok ? `Suivi termine (${result.reason})` : `Suivi annule : ${result.reason}`);
  return result;
}

function stop() { if (active) { abort = true; log('elytra', 'Atterrissage demande'); } }

module.exports = { init, status, canFly, hasElytra, fireworks, isActive, isFlying, flyTo, maceRun, followRun, markBroken, isBroken: () => broken, _startElytra: startElytra, _elytraActionName: elytraActionName, rescue, stop, groundDistance };
