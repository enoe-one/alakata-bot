/**
 * Combat : poursuite, frappes au bon rythme selon l'arme, vrais coups critiques (sans sprint), W-tap, portee reglable (jusqu'a 6)
 * avec jeu de distance (kite), kill aura, masse (plongeon avec wind charge), arc avec anticipation de tir,
 * potions, totem, repli prudent, detection de blocage, saut automatique, poursuite en elytres.
 * Gere aussi la boucle de traque (kill liste).
 */
const { goals } = require('mineflayer-pathfinder');
const config = require('../config');
const lists = require('./lists');
const gear = require('./gear');
const survival = require('./survival');
const elytra = require('./elytra');
const tactics = require('./tactics');
const shield = require('./shield');
const coach = require('./coach');
const unstick = require('./unstick');
const { isHostileMob, isFlyingMob } = require('./util');
const { log, stats } = require('./log');

let bot;
let target = null; let reason = '';
let timer = null; let huntTimer = null;
let chasing = false;
let lastAttack = 0; let jumpAt = 0; let lastJump = 0;
let strafeDir = 1; let strafeUntil = 0;
let lastSurvive = 0; let shooting = false; let drinking = false; let lastTotem = 0; let lastWeapon = 0;
let retreatUntil = 0;
let fleeUntil = 0; let lastFleeGoal = 0;
let stuck = { pos: null, t: 0, n: 0 };
let lastMace = 0; let maceCool = 0;
let flyWait = 0; let elyCool = 0; let trainForce = null; let noSprintUntil = 0; let critPrep = 0; let auraTimer = null;
let tvel = { x: 0, y: 0, z: 0 }; let tpos = null;     // vitesse estimee de la cible (blocs/tick), pour la visee de l'arc
const mace = { phase: 'idle', t: 0, apex: 0, hinted: false };
const ignore = new Map();          // pseudo (minuscule) -> timestamp jusqu'auquel on ne le traque plus (blocage)
const swings = new Map();          // entityId -> dernier coup de bras

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function init(b) {
  bot = b; shield.init(b);
  target = null; chasing = false; mace.phase = 'idle'; fleeUntil = 0; stuck = { pos: null, t: 0, n: 0 };
  if (timer) clearInterval(timer);
  if (huntTimer) clearInterval(huntTimer);
  timer = setInterval(tick, 50);
  huntTimer = setInterval(hunt, 1000);
  if (auraTimer) clearInterval(auraTimer);
  auraTimer = setInterval(auraTick, 100);

  bot.on('entitySwingArm', (e) => swings.set(e.id, Date.now()));
  bot.on('entityDead', (e) => {
    if (!target || e.id !== target.id) return;
    const name = e.username || e.name;
    log('combat', `Cible eliminee : ${name}`);
    if (e.type === 'player') stats.kills++;
    if (e.username && lists.removeKill(e.username)) log('combat', `${name} retire de la kill liste`);
    stop();
  });
  bot.on('death', () => stop());
  bot.on('end', () => { clearInterval(timer); clearInterval(huntTimer); clearInterval(auraTimer); });
}

const isBusy = () => !!target;
const getTarget = () => target;
const getReason = () => reason;
const fleeing = () => Date.now() < fleeUntil;
function status() { return { fleeing: Date.now() < fleeUntil, shield: shield.isBlocking(), mace: mace.phase, elytra: elytra.status().phase || '' }; }

// ---------- utilitaires ----------
const heldName = () => (bot.heldItem ? bot.heldItem.name : '');
const solidAt = (v) => { const b = bot.blockAt(v); return !!b && b.boundingBox === 'block'; };
const lavaAt = (v) => { const b = bot.blockAt(v); return !!b && b.name === 'lava'; };
const offhandTotem = () => { const o = bot.inventory.slots[45]; return !!o && o.name === 'totem_of_undying'; };
const equippedNames = () => [5, 6, 7, 8].map((i) => (bot.inventory.slots[i] ? bot.inventory.slots[i].name : null));
const targetNames = (e) => (e && Array.isArray(e.equipment) ? e.equipment.map((i) => (i ? i.name : null)) : []);
function myScore() {
  const w = tactics.bestMelee(bot.inventory.items().map((i) => i.name).concat(heldName()));
  return tactics.gearScore(equippedNames().concat(w, offhandTotem() ? 'totem_of_undying' : null));
}
const hasHeal = () => gear.has(bot, 'golden_apple') || gear.has(bot, 'enchanted_golden_apple');

function start(entity, why = 'manuel', opts = {}) {
  if (!entity) return false;
  if (entity.type === 'player' && lists.isGod(entity.username) && !opts.allowGod) return false;   // un god n'est une cible que pour un sparring explicite
  if (target && target.id === entity.id) return true;
  try { bot.stopDigging(); } catch { /* ignore */ }    // le combat prend la main sur le minage
  target = entity; reason = why; chasing = false; stuck = { pos: null, t: 0, n: 0 }; tpos = null; tvel = { x: 0, y: 0, z: 0 };
  log('combat', `Combat engage -> ${entity.username || entity.name} (${why})`);
  gear.equipArmor(bot).then(() => pickWeapon(entity, true)).then(() => (shield.wantsShieldOffhand() ? shield.ensureOffhand() : gear.ensureTotem(bot))).catch(() => {});
  return true;
}

function stop() {
  if (!target && !chasing) return;
  shield.release();
  target = null; reason = ''; chasing = false; shooting = false; mace.phase = 'idle'; fleeUntil = 0; critPrep = 0; noSprintUntil = 0;
  try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
  ['left', 'right', 'forward', 'back', 'sprint', 'jump'].forEach((c) => bot.setControlState(c, false));
  log('combat', 'Combat termine');
}

// Qui a frappe `victim` ? Le joueur proche ayant bouge le bras dans les 700 derniers ms.
function findAttacker(victim) {
  const now = Date.now(); let best = null; let bestD = 6;
  for (const e of Object.values(bot.entities)) {
    if (e.type !== 'player' || e.id === victim.id || e.id === bot.entity.id) continue;
    if ((swings.get(e.id) || 0) < now - 700) continue;
    const d = e.position.distanceTo(victim.position);
    if (d < bestD) { best = e; bestD = d; }
  }
  return best;
}
function nearestHostile(maxDist) {
  let best = null; let bestD = maxDist;
  for (const e of Object.values(bot.entities)) {
    if (e.id === bot.entity.id || !isHostileMob(e)) continue;
    const d = bot.entity.position.distanceTo(e.position);
    if (d < bestD) { best = e; bestD = d; }
  }
  return best;
}

// Traque : la kill liste est verifiee en permanence
function hunt() {
  if (target || !bot.entity || elytra.isActive()) return;
  const now = Date.now();
  for (const name of lists.killNames()) {
    if ((ignore.get(name) || 0) > now) continue;
    const p = Object.values(bot.players).find((pl) => pl.username.toLowerCase() === name);
    if (p && p.entity) { start(p.entity, 'kill liste'); return; }
  }
}

// ---------- arme ----------
let weaponBusy = false;
async function pickWeapon(ent, force = false) {
  if (weaponBusy || survival.isEating() || drinking) return;
  const now = Date.now();
  if (!force && now - lastWeapon < 500) return;
  lastWeapon = now;
  const inMaceMode = mace.phase === 'air' || mace.phase === 'launch';
  const names = bot.inventory.items().map((i) => i.name).concat(heldName() || []);
  const want = inMaceMode && names.includes('mace') ? 'mace' : tactics.bestMelee(names, { preferAxe: tactics.hasShield(targetNames(ent)) });
  if (!want || heldName() === want) return;
  const it = (want === 'mace' ? maceItem() : gear.find(bot, want)) || (bot.heldItem && bot.heldItem.name === want ? bot.heldItem : null);
  if (!it) return;
  weaponBusy = true;
  try { await bot.equip(it, 'hand'); } catch { /* ignore */ }
  weaponBusy = false;
}

// ---------- survie en combat ----------
function ensureTotemFast() {
  if (shield.wantsShieldOffhand()) return;             // mode bouclier : le totem n'est repris que sous 9 PV
  const now = Date.now();
  if (offhandTotem() || now - lastTotem < 300) return;
  const t = gear.find(bot, 'totem_of_undying');
  if (t) { lastTotem = now; bot.equip(t, 'off-hand').catch(() => {}); }
}

async function survive(dist) {
  const now = Date.now();
  if (now - lastSurvive < 1000 || survival.isEating() || drinking) return;
  lastSurvive = now;

  // Soin : en melee on ne mange que si c'est vraiment urgent (manger prend ~1,6 s)
  const urgent = bot.health <= 6;
  if (bot.health <= config.eatBelowHealth && (dist > 3.5 || urgent)) {
    if (await survival.eat(true)) { await pickWeapon(target, true); return; }
  }
  // Potions (cible pas collee a nous)
  if (config.usePotions && dist > 5 && bot.entity.effects) {
    const eff = bot.registry.effectsByName;
    const active = (n) => eff[n] && bot.entity.effects[eff[n].id];
    for (const [kw, effName] of [['strength', 'strength'], ['swiftness', 'speed']]) {
      if (active(effName)) continue;
      const pot = gear.findPotion(bot, kw);
      if (pot) {
        drinking = true;
        try { await bot.equip(pot, 'hand'); log('combat', `Boit une potion de ${kw}`); await bot.consume(); } catch { /* ignore */ }
        drinking = false;
        await pickWeapon(target, true);
        return;
      }
    }
  }
}

// ---------- repli prudent ----------
function fleeStep(ent, dist) {
  const now = Date.now();
  if (now >= fleeUntil) {
    const flee = tactics.shouldFlee({
      hp: bot.health, hasTotem: offhandTotem() || gear.has(bot, 'totem_of_undying'), hasHeal: hasHeal(),
      cautious: config.cautious !== false, fleeBelow: config.fleeBelow || 7,
      enemyScore: tactics.gearScore(targetNames(ent)), myScore: myScore(),
    });
    if (!flee) return false;
    fleeUntil = now + 20000;
    log('combat', `Repli : ${bot.health.toFixed(0)} PV, pas de totem/soin suffisant face a ${ent.username || ent.name}`);
    if (bot.entity.position.distanceTo(ent.position) < 12) escapePearl(ent);
  } else if (bot.health >= Math.max(14, (config.fleeBelow || 7) + 7)) {
    fleeUntil = 0; chasing = false; log('combat', 'PV retrouves : retour au combat');
    return false;
  }
  // on court a l'oppose, et on se soigne des qu'on a de la distance
  if (now - lastFleeGoal > 1500) {
    lastFleeGoal = now; chasing = false;
    const away = bot.entity.position.minus(ent.position); away.y = 0;
    const len = Math.hypot(away.x, away.z) || 1;
    const dest = bot.entity.position.offset((away.x / len) * 26, 0, (away.z / len) * 26);
    try { bot.pathfinder.setGoal(new goals.GoalNear(dest.x, dest.y, dest.z, 3)); } catch { /* ignore */ }
    bot.setControlState('sprint', true);
  }
  if (dist > 5 && !survival.isEating() && bot.health < 16) survival.eat(true);
  return true;
}

// ---------- masse : plongeon (wind charge) ----------
async function launchMace() {
  mace.phase = 'launch'; mace.t = Date.now();
  try {
    const wc = gear.find(bot, 'wind_charge'); if (!wc) throw new Error('pas de wind charge');
    await bot.equip(wc, 'hand');
    await bot.look(bot.entity.yaw, -Math.PI / 2, true);      // on lance vers le sol, sous les pieds
    const y0 = bot.entity.position.y; const delay = coach.pick('wcDelay', 140);
    bot.setControlState('jump', true); bot.activateItem();
    await sleep(delay); bot.setControlState('jump', false);
    mace.apex = bot.entity.position.y; mace.phase = 'air'; mace.t = Date.now();
    (async () => {                                           // mesure : de combien de blocs le bot est-il monte ?
      let top = y0; for (let i = 0; i < 9; i++) { await sleep(100); if (bot.entity) top = Math.max(top, bot.entity.position.y); }
      coach.report('wcDelay', delay, top - y0 >= 4);
    })();
    const m = maceItem(); if (m) await bot.equip(m, 'hand');
    log('combat', 'Plongeon a la masse : propulse');
  } catch (e) { mace.phase = 'idle'; maceCool = Date.now() + 3000; log('combat', `Plongeon impossible : ${e.message}`); }
}

// ---------- masse : choix, Wind Burst, stun slam ----------
const maceItem = () => gear.pickMace(bot, config.windBurstPref || 2);
function wbLevel() {
  if (config.windBurst > 0) return config.windBurst;
  return gear.enchantLevel(bot.heldItem && bot.heldItem.name === 'mace' ? bot.heldItem : maceItem(), 'wind_burst');
}
const bestAxe = () => ['netherite_axe', 'diamond_axe', 'iron_axe', 'stone_axe', 'golden_axe', 'wooden_axe'].map((n) => gear.find(bot, n)).find(Boolean);

// Vrai si l'entite est blessee (evenement entityHurt) dans les `ms` millisecondes : sert a mesurer si un coup a touche
function awaitHurt(ent, ms) {
  return new Promise((resolve) => {
    let done = false; let tm = null;
    const h = (e) => { if (e && e.id === ent.id) fin(true); };
    const fin = (v) => { if (done) return; done = true; clearTimeout(tm); if (bot.removeListener) bot.removeListener('entityHurt', h); resolve(v); };
    tm = setTimeout(() => fin(false), ms); bot.on('entityHurt', h);
  });
}

function smashHit(ent, fall) {
  const now = Date.now();
  mace.phase = 'after'; mace.t = now; lastMace = now; lastAttack = now;
  const axe = config.stunSlam !== false ? bestAxe() : null;
  if (axe && tactics.isBlocking(targetNames(ent), ent.metadata)) { stunSlam(ent, axe, fall); return; }
  bot.attack(ent);
  awaitHurt(ent, 500).then((ok) => coach.report('smash', 'normal', ok));
  log('combat', `Smash ! chute de ${fall.toFixed(1)} blocs (~ +${tactics.maceBonus(fall)} degats)`);
}
// Stun slam : la hache desactive le bouclier, puis la masse frappe quelques ms plus tard (stunDelay)
async function stunSlam(ent, axe, fall) {
  try {
    await bot.equip(axe, 'hand'); bot.attack(ent);
    log('combat', 'Stun slam : hache sur le bouclier');
    const delay = coach.pick('stunDelay', config.stunDelay || 100);
    await sleep(delay);
    const m = maceItem(); if (m) await bot.equip(m, 'hand');
    bot.attack(ent); lastMace = Date.now();
    awaitHurt(ent, 600).then((ok) => coach.report('stunDelay', delay, ok));
    log('combat', `Stun slam : smash de ${fall.toFixed(1)} blocs (~ +${tactics.maceBonus(fall)} degats)`);
  } catch { /* ignore */ }
}

function maceTick(ent) {
  if (config.useMace === false) { mace.phase = 'idle'; return false; }
  const hasMace = gear.has(bot, 'mace') || heldName() === 'mace';
  if (!hasMace) { mace.phase = 'idle'; return false; }
  const now = Date.now(); const p = bot.entity.position;
  const hdist = Math.hypot(ent.position.x - p.x, ent.position.z - p.z);
  const cdMs = tactics.weaponCooldown('mace');
  const ready = now - lastMace >= cdMs + 60 && now >= maceCool;

  if (mace.phase === 'idle') {
    if (!ready) return false;
    const falling = !bot.entity.onGround && bot.entity.velocity.y < -0.1;
    if (falling && p.y - ent.position.y >= 2.5 && hdist <= 6) {                // piste 1 : on tombe deja sur la cible
      mace.phase = 'air'; mace.apex = p.y; mace.t = now;
      const m = maceItem(); if (m) bot.equip(m, 'hand').catch(() => {});
      return true;
    }
    if (bot.entity.onGround && hdist >= 2.5 && hdist <= 9 && Math.abs(ent.position.y - p.y) <= 2) {
      if (gear.has(bot, 'wind_charge')) { launchMace(); return true; }          // piste 2 : propulsion
      if (!mace.hinted) { mace.hinted = true; log('combat', 'Masse : sans wind charge elle ne frappe fort que depuis une hauteur (chute >= 1,5 bloc)'); }
    }
    return false;
  }
  if (mace.phase === 'launch') return true;

  if (mace.phase === 'after') {                                                 // apres un smash : Wind Burst => on enchaine
    if (now - mace.t <= 350) return true;
    if (config.chainSmash !== false && wbLevel() > 0 && !bot.entity.onGround) {
      mace.phase = 'air'; mace.apex = p.y; mace.t = now;
      log('combat', `Wind Burst ${wbLevel()} : j'enchaine`);
      return true;
    }
    mace.phase = 'idle'; ['forward', 'sprint'].forEach((c) => bot.setControlState(c, false)); pickWeapon(ent, true);
    return true;
  }

  // phase "air" : on se dirige vers la cible et on frappe en descendant
  const y = p.y; mace.apex = Math.max(mace.apex, y);
  bot.lookAt(ent.position.offset(0, ent.height * 0.6, 0), true);
  bot.setControlState('forward', hdist > 1.2); bot.setControlState('sprint', hdist > 1.2);
  const fall = mace.apex - y;
  const reach = p.offset(0, 1.6, 0).distanceTo(ent.position.offset(0, ent.height * 0.5, 0));
  const wait = now - lastMace < cdMs * 0.85 && y - ent.position.y > 5;          // la masse se recharge : on attend tant qu'il reste de la hauteur
  if (!bot.entity.onGround && bot.entity.velocity.y < 0 && reach <= 3.2 && tactics.maceSmashReady(fall) && heldName() === 'mace' && !wait) {
    smashHit(ent, fall);
  } else if ((bot.entity.onGround && now - mace.t > 500) || now - mace.t > 5500) {
    mace.phase = 'idle'; maceCool = now + 1500; ['forward', 'sprint'].forEach((c) => bot.setControlState(c, false));
  }
  return true;
}

// ---------- entrainement (appele par le coach) ----------
async function trainLaunch() {                         // propulsion a la wind charge sans cible : mesure la hauteur gagnee
  if (!gear.has(bot, 'wind_charge') || !(gear.has(bot, 'mace') || heldName() === 'mace')) { log('coach', 'Propulsion : il me faut une masse et des wind charges'); return false; }
  if (!bot.entity.onGround || mace.phase !== 'idle') return true;
  await launchMace(); await sleep(2800);
  mace.phase = 'idle'; try { await gear.equipWeapon(bot); } catch { /* ignore */ }
  return true;
}
const resetCooldowns = () => { elyCool = 0; maceCool = 0; };

// ---------- perles d'ender ----------
let lastPearl = 0; let pearlBusy = false;
const hasPearl = () => gear.has(bot, 'ender_pearl');
const solidXYZ = (x, y, z) => { const b = bot.blockAt(bot.entity.position.offset(x - bot.entity.position.x, y - bot.entity.position.y, z - bot.entity.position.z)); return !!b && b.boundingBox === 'block'; };
// Lance une perle vers `point`. Renvoie true si le lancer est parti (la perle inflige ~5 degats a l'arrivee : jamais sous 7 PV).
function throwPearl(point, why) {
  if (config.usePearls === false || pearlBusy || bot.health <= 6.5 || Date.now() - lastPearl < 1200 || !hasPearl()) return false;
  const eye = bot.entity.position.offset(0, 1.62, 0);
  const aim = tactics.pearlAim(eye, point, solidXYZ);
  if (!aim) return false;
  pearlBusy = true; lastPearl = Date.now();
  (async () => {
    try {
      await bot.equip(gear.find(bot, 'ender_pearl'), 'hand');
      await bot.look(aim.yaw, aim.pitch, true);
      bot.activateItem();
      log('combat', `Perle d'ender (${why}) : ecart prevu ${aim.miss.toFixed(1)} bloc`);
      await sleep(200);
    } catch { /* ignore */ }
    pearlBusy = false;
    if (target) pickWeapon(target, true);
  })();
  return true;
}
function escapePearl(ent) {                            // fuite : perle loin de l'ennemi, sur un sol sur
  if (config.usePearls === false || bot.health <= 6.5 || !hasPearl()) return;
  const away = bot.entity.position.minus(ent.position); away.y = 0; const len = Math.hypot(away.x, away.z) || 1;
  for (const d of [26, 20, 14]) {
    const dx = (away.x / len) * d, dz = (away.z / len) * d;
    for (let dy = 8; dy >= -12; dy--) {
      const b = bot.blockAt(bot.entity.position.offset(dx, dy, dz)); const up = bot.blockAt(bot.entity.position.offset(dx, dy + 1, dz));
      if (b && b.boundingBox === 'block' && up && up.boundingBox !== 'block') { if (throwPearl(bot.entity.position.offset(dx, dy + 1.5, dz), 'fuite')) return; break; }
    }
  }
}

// ---------- combo elytres + masse ----------
function startMaceRun() {
  elyCool = Date.now() + 12000;                        // evite de reessayer en boucle si le decollage echoue
  chasing = false; try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
  const id = target.id; const diveH = coach.pick('diveHeight', config.diveHeight || 35);
  const swapDist = coach.pick('swapDist', config.swapDist || 12); const freefallMs = coach.pick('freefallMs', config.freefallMs == null ? 200 : config.freefallMs);
  elytra.maceRun(() => { const e = bot.entities[id]; return e && target && target.id === id ? { ent: e, vel: tvel } : null; }, {
    diveHeight: diveH, reach: config.attackRange, swap: config.elytraSwap !== false, swapDist, freefallMs,
    onDive: (r) => { coach.report('swapDist', r.swapDist, r.hit); coach.report('freefallMs', r.freefallMs, r.hit); }, reason: `Elytres + masse sur ${target.username || target.name}`,
    shouldAbort: () => !target || (bot.health <= 6 && !offhandTotem()),
  }).then((r) => { elyCool = Date.now() + (r.ok ? 2500 : 12000); if (r.ok) coach.report('diveHeight', diveH, r.hits > 0); }).catch(() => {});
}

// ---------- mouvement ----------
function autoJump() {
  const now = Date.now();
  if (!bot.entity.onGround || now - lastJump < 400) return;
  const p = bot.entity.position; const yaw = bot.entity.yaw;
  // Direction reelle du deplacement (avant / arriere / pas de cote), pas seulement le regard : sinon il oublie de sauter en reculant ou en esquivant
  const fwd = (bot.getControlState('forward') ? 1 : 0) - (bot.getControlState('back') ? 1 : 0);
  const side = (bot.getControlState('left') ? 1 : 0) - (bot.getControlState('right') ? 1 : 0);
  let mx = -Math.sin(yaw) * fwd - Math.cos(yaw) * side; let mz = -Math.cos(yaw) * fwd + Math.sin(yaw) * side;
  let len = Math.hypot(mx, mz);
  if (len < 0.01) { mx = -Math.sin(yaw); mz = -Math.cos(yaw); len = 1; }      // pas de touche enfoncee : on regarde devant
  mx /= len; mz /= len;
  const f = p.offset(mx * 0.9, 0, mz * 0.9).floored();
  if (tactics.needsJump({ feetSolid: solidAt(f), headSolid: solidAt(f.offset(0, 1, 0)), aboveSolid: solidAt(f.offset(0, 2, 0)) })) {
    lastJump = now; bot.setControlState('jump', true); setTimeout(() => bot.setControlState('jump', false), 150);
  }
}
function sideIsSafe(dir) { // dir : 1 = droite, -1 = gauche
  const yaw = bot.entity.yaw; const p = bot.entity.position;
  const rx = Math.cos(yaw) * dir, rz = -Math.sin(yaw) * dir;
  const c = p.offset(rx * 1.3, 0, rz * 1.3).floored();
  if (lavaAt(c) || lavaAt(c.offset(0, -1, 0))) return false;
  return solidAt(c.offset(0, -1, 0)) || solidAt(c.offset(0, -2, 0));
}

function checkStuck(dist) {
  const now = Date.now();
  if (stuck.pos && now - stuck.t < 600) return false;
  if (stuck.pos && dist > 3) stuck.n = bot.entity.position.distanceTo(stuck.pos) < 0.25 ? stuck.n + 1 : 0;
  stuck.pos = bot.entity.position.clone(); stuck.t = now;
  if (stuck.n === 3) {                       // debloque : on relance le chemin, saut + pas de cote
    log('combat', 'Bloque : je tente de me debloquer');
    try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
    chasing = false;
    bot.setControlState('jump', true); bot.setControlState(Math.random() < 0.5 ? 'left' : 'right', true);
    setTimeout(() => ['jump', 'left', 'right'].forEach((c) => bot.setControlState(c, false)), 450);
    if (target) unstick.breakAhead(target.position);   // et on casse ce qui gene vers la cible
  } else if (stuck.n === 5 && target) {
    unstick.breakAhead(target.position);
  } else if (stuck.n === 6 && target && bot.entity.position.distanceTo(target.position) < 45 && throwPearl(target.position.offset(0, 0.5, 0), 'blocage')) {
    log('combat', 'Bloque : perle pour passer');
  } else if (stuck.n >= 9) {                 // vraiment coince : on laisse tomber un moment
    const name = (target.username || '').toLowerCase();
    if (name) ignore.set(name, now + 12000);
    log('combat', `Impossible d'atteindre ${target.username || target.name} : abandon temporaire`);
    stop();
    return true;
  }
  return false;
}

// ---------- frappe (commune au combat et a l'aura) ----------
function swing(ent, now) {
  bot.attack(ent); lastAttack = now; critPrep = 0;
  if (config.wtap) noSprintUntil = now + 90;           // W-tap : sprint relache brievement apres le coup (recul renforce)
}
const weaponDelay = () => { const h = heldName(); return (/_sword$/.test(h) ? config.attackCooldown : tactics.weaponCooldown(h)) + 30; };

// ---------- kill aura : frappe les cibles valides a portee, meme hors combat actif ----------
function auraTick() {
  if (!config.aura || target || !bot || !bot.entity || bot.health <= 0) return;
  if (elytra.isActive() || survival.isEating() || survival.isPlacingWater() || drinking || weaponBusy) return;
  const reach = config.attackRange; let best = null; let bestD = reach;
  for (const e of Object.values(bot.entities)) {
    if (e.id === bot.entity.id) continue;
    let ok = false;
    if (e.type === 'player') ok = !!e.username && lists.isKill(e.username) && !lists.isGod(e.username);
    else if (isHostileMob(e)) ok = config.auraMobs !== false;
    if (!ok) continue;
    const d = bot.entity.position.distanceTo(e.position);
    if (d < bestD) { best = e; bestD = d; }
  }
  if (!best) return;
  pickWeapon(best);
  const now = Date.now();
  if (now - lastAttack < weaponDelay()) return;
  bot.lookAt(best.position.offset(0, best.height * 0.9, 0), true);
  swing(best, now);
}

// ---------- arc ----------
async function shoot(ent) {
  if (shooting) return;
  shooting = true;
  try {
    const bow = gear.find(bot, 'bow'); await bot.equip(bow, 'hand');
    const aimAt = async () => {                          // anticipe le deplacement de la cible + chute de la fleche
      const eye = bot.entity.position.offset(0, 1.62, 0);
      const c = ent.position.offset(0, ent.height * 0.7, 0);
      const a = tactics.leadAim(eye, c, tvel, 1);
      await bot.lookAt(ent.position.offset(a.x - ent.position.x, a.y - ent.position.y, a.z - ent.position.z), true);
    };
    await aimAt();
    bot.activateItem(); await sleep(850);
    if (bot.entities[ent.id]) await aimAt();             // reglage final juste avant le tir
    await sleep(250); bot.deactivateItem();
  } catch { /* ignore */ }
  shooting = false;
}

// ---------- boucle ----------
function tick() {
  if (!target || !bot.entity) return;
  const ent = bot.entities[target.id];
  if (!ent) { log('combat', 'Cible hors de vue'); stop(); return; }
  target = ent;
  if (tpos && tpos.id === ent.id) {                     // vitesse lissee de la cible (blocs/tick)
    const dt = Math.max(1, (Date.now() - tpos.t) / 50);
    tvel.x = tvel.x * 0.6 + 0.4 * (ent.position.x - tpos.x) / dt;
    tvel.y = tvel.y * 0.6 + 0.4 * (ent.position.y - tpos.y) / dt;
    tvel.z = tvel.z * 0.6 + 0.4 * (ent.position.z - tpos.z) / dt;
  } else tvel = { x: 0, y: 0, z: 0 };
  tpos = { id: ent.id, x: ent.position.x, y: ent.position.y, z: ent.position.z, t: Date.now() };
  if (survival.isPlacingWater()) return;               // pose d'eau en cours (feu / chute) : la survie a la main et la vue
  ensureTotemFast();                                   // le totem reste en main secondaire meme en vol
  if (elytra.isActive()) return;                       // le pilote d'elytres a la main

  const dist = bot.entity.position.distanceTo(ent.position);
  ensureTotemFast();
  survive(dist);
  if (survival.isEating() || drinking) { shield.release(); return; }
  if (fleeStep(ent, dist)) { shield.release(); return; }
  if (config.elytraMace !== false && dist > (trainForce === 'elytra' ? 4 : 10) && Date.now() > elyCool && mace.phase === 'idle' && !shooting
      && (gear.has(bot, 'mace') || heldName() === 'mace') && elytra.canFly()) { startMaceRun(); return; }
  if (maceTick(ent)) return;
  if (ent.type === 'player' && dist > 20 && dist < 48 && bot.health > 10 && Date.now() - lastPearl > 4000 && !shooting && !fleeing()
      && throwPearl(ent.position.offset(0, 0.5, 0), 'engagement')) return;

  // Cible tres loin : on y va en elytres
  if (dist > 60 && config.useElytra !== false && elytra.canFly() && !shooting) {
    chasing = false; try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
    elytra.flyTo(ent.position, { stopDist: 8, reason: `Poursuite de ${ent.username || ent.name}` });
    return;
  }
  // Arc a longue distance
  if (config.useBow && dist > 9 && dist < 40 && gear.hasBow(bot)) { bot.pathfinder.setGoal(null); chasing = false; shoot(ent); return; }
  if (shooting || pearlBusy) return;                   // tir a l'arc ou lancer de perle en cours : la main est prise

  // Mob volant hors de portee (phantom, ghast...) : on ne le poursuit pas a pied. Arc si possible, sinon on l'attend (il pique vers nous).
  if (isFlyingMob(ent) && dist > config.attackRange - 0.3) {
    chasing = false; try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
    ['forward', 'back', 'left', 'right', 'sprint'].forEach((c) => bot.setControlState(c, false));
    shield.release();
    if (!flyWait) flyWait = Date.now();
    if (Date.now() - flyWait > 25000) { log('combat', `${ent.name} reste hors de portee : j'abandonne`); flyWait = 0; stop(); return; }
    bot.lookAt(ent.position.offset(0, ent.height * 0.5, 0), true);
    if (config.useBow !== false && dist < 45 && gear.hasBow(bot)) shoot(ent); else pickWeapon(ent);
    return;
  }
  flyWait = 0;

  if (dist > config.attackRange - 0.3) {
    shield.release();
    if (!chasing) { bot.pathfinder.setGoal(new goals.GoalFollow(ent, 1.5), true); chasing = true; }
    bot.setControlState('sprint', true);
    ['left', 'right'].forEach((c) => bot.setControlState(c, false));
    if (checkStuck(dist)) return;
    return;
  }
  stuck.n = 0;

  // ---- melee ----
  if (chasing) { bot.pathfinder.setGoal(null); chasing = false; }
  pickWeapon(ent);
  bot.lookAt(ent.position.offset(0, ent.height * 0.9, 0), true);
  const now = Date.now();
  const creeper = ent.name === 'creeper';
  if (now < retreatUntil) { bot.setControlState('forward', false); bot.setControlState('back', true); bot.setControlState('sprint', false); return; }
  const reach = config.attackRange;
  const kite = config.kite !== false && reach > 3.4 && !creeper;      // portee etendue : on garde ses distances
  const wantDist = kite ? Math.min(reach - 0.5, 5.5) : 2;
  bot.setControlState('back', kite && dist < wantDist - 0.9);
  bot.setControlState('sprint', now >= noSprintUntil);
  bot.setControlState('forward', dist > wantDist + (kite ? 0.4 : 0));
  autoJump();

  if (config.strafe && !creeper) {
    if (now > strafeUntil) { strafeDir *= -1; strafeUntil = now + 500 + Math.random() * 700; }
    const dir = sideIsSafe(strafeDir) ? strafeDir : (sideIsSafe(-strafeDir) ? -strafeDir : 0);
    bot.setControlState('right', dir === 1); bot.setControlState('left', dir === -1);
  } else { bot.setControlState('left', false); bot.setControlState('right', false); }

  const held = heldName();
  const cd = weaponDelay();
  shield.setEnemyAxe(targetNames(ent).some((n) => /_axe$/.test(n || '')));
  shield.update({ dist, readyIn: Math.max(0, cd - (now - lastAttack)), busy: mace.phase !== 'idle' || elytra.isActive() });
  if (held === 'mace' && tactics.bestMelee(bot.inventory.items().map((i) => i.name))) return; // la masse ne sert qu'en plongeon (maceTick) sauf si c'est la seule arme
  const ready = now - lastAttack >= cd;
  const headroom = !solidAt(bot.entity.position.offset(0, 2.2, 0).floored()) && !bot.entity.isInWater;
  if (!config.crits || creeper || !headroom) {
    if (ready) { swing(ent, now); if (creeper) retreatUntil = now + 450; }   // creeper : on frappe puis on recule
    return;
  }
  // Coup critique : saut, puis frappe en redescendant et SANS sprint (le sprint annule le critique)
  if (bot.entity.onGround) {
    if (now - lastAttack >= cd - 320 && now - jumpAt > 700) { jumpAt = now; bot.setControlState('jump', true); setTimeout(() => bot.setControlState('jump', false), 120); }
    else if (ready && now - lastAttack > cd + 500) swing(ent, now);          // saut impossible : on frappe quand meme
    return;
  }
  if (bot.entity.velocity.y < -0.05) {
    if (now - lastAttack >= cd - 60) { noSprintUntil = now + 250; if (!critPrep) critPrep = now; }
    if (ready && critPrep && now - critPrep >= 60) swing(ent, now);
    else if (now - lastAttack > cd + 600) swing(ent, now);
  }
}

module.exports = { setForce: (k) => { trainForce = k || null; }, trainLaunch, resetCooldowns, _aura: auraTick, init, start, stop, isBusy, getTarget, getReason, status, findAttacker, nearestHostile, _tick: tick, _autoJump: autoJump, _sideIsSafe: sideIsSafe };
