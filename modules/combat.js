/**
 * Combat : poursuite, coups avec timing critique, strafing, arc,
 * potions, totem, nourriture. Gere aussi la boucle de traque (kill liste).
 */
const { goals } = require('mineflayer-pathfinder');
const config = require('../config');
const lists = require('./lists');
const gear = require('./gear');
const survival = require('./survival');
const { log, stats } = require('./log');

let bot;
let target = null;
let reason = '';
let timer = null; let huntTimer = null;
let chasing = false;
let lastAttack = 0; let jumpAt = 0;
let strafeDir = 1; let strafeUntil = 0;
let lastSurvive = 0; let shooting = false; let drinking = false;
const swings = new Map(); // entityId -> timestamp du dernier coup de bras

function init(b) {
  bot = b;
  target = null; chasing = false;
  if (timer) clearInterval(timer);
  if (huntTimer) clearInterval(huntTimer);
  timer = setInterval(tick, 50);
  huntTimer = setInterval(hunt, 1000);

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
  bot.on('end', () => { clearInterval(timer); clearInterval(huntTimer); });
}

const isBusy = () => !!target;
const getTarget = () => target;
const getReason = () => reason;

function start(entity, why = 'manuel') {
  if (!entity) return false;
  if (entity.type === 'player' && lists.isGod(entity.username)) return false;
  if (target && target.id === entity.id) return true;
  target = entity; reason = why; chasing = false;
  log('combat', `Combat engage -> ${entity.username || entity.name} (${why})`);
  gear.equipArmor(bot).then(() => gear.equipWeapon(bot)).then(() => gear.ensureTotem(bot)).catch(() => {});
  return true;
}

function stop() {
  if (!target && !chasing) return;
  target = null; reason = ''; chasing = false; shooting = false;
  try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
  ['left', 'right', 'forward', 'back', 'sprint', 'jump'].forEach((c) => bot.setControlState(c, false));
  log('combat', 'Combat termine');
}

// Qui a frappe `victim` ? Le joueur proche ayant bouge le bras dans les 700 derniers ms.
function findAttacker(victim) {
  const now = Date.now();
  let best = null; let bestD = 6;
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
    if (e.id === bot.entity.id || e.type === 'player') continue;
    if (e.type !== 'hostile') continue;
    const d = bot.entity.position.distanceTo(e.position);
    if (d < bestD) { best = e; bestD = d; }
  }
  return best;
}

// Traque : la kill liste est verifiee en permanence
function hunt() {
  if (target || !bot.entity) return;
  for (const name of lists.killNames()) {
    const p = Object.values(bot.players).find((pl) => pl.username.toLowerCase() === name);
    if (p && p.entity) { start(p.entity, 'kill liste'); return; }
  }
}

async function survive(dist) {
  const now = Date.now();
  if (now - lastSurvive < 1200 || survival.isEating() || drinking) return;
  lastSurvive = now;

  await gear.ensureTotem(bot);

  // Soin
  if (bot.health <= config.eatBelowHealth) {
    if (await survival.eat(true)) { await gear.equipWeapon(bot); return; }
  }

  // Potions (uniquement si la cible n'est pas collee a nous)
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
        await gear.equipWeapon(bot);
        return;
      }
    }
  }
}

async function shoot(ent) {
  if (shooting) return;
  shooting = true;
  try {
    const bow = gear.find(bot, 'bow');
    await bot.equip(bow, 'hand');
    const d = bot.entity.position.distanceTo(ent.position);
    await bot.lookAt(ent.position.offset(0, ent.height * 0.8 + d * 0.025, 0), true);
    bot.activateItem();
    await new Promise((r) => setTimeout(r, 1100));
    bot.deactivateItem();
  } catch { /* ignore */ }
  shooting = false;
}

function tick() {
  if (!target || !bot.entity) return;
  const ent = bot.entities[target.id];
  if (!ent) { log('combat', 'Cible hors de vue'); stop(); return; }
  target = ent;

  const dist = bot.entity.position.distanceTo(ent.position);
  survive(dist);
  if (survival.isEating() || drinking) return;

  // Arc a longue distance
  if (config.useBow && dist > 9 && dist < 40 && gear.hasBow(bot)) {
    bot.pathfinder.setGoal(null); chasing = false;
    shoot(ent);
    return;
  }
  if (shooting) return;

  if (dist > config.attackRange - 0.3) {
    // Poursuite (le pathfinder creuse / pose des blocs si besoin)
    if (!chasing) {
      bot.pathfinder.setGoal(new goals.GoalFollow(ent, 1.5), true);
      chasing = true;
    }
    bot.setControlState('sprint', true);
    ['left', 'right'].forEach((c) => bot.setControlState(c, false));
    return;
  }

  // A portee : on arrete le pathfinder et on frappe
  if (chasing) { bot.pathfinder.setGoal(null); chasing = false; }
  if (!bot.heldItem || !/sword|axe|mace|trident/.test(bot.heldItem.name)) gear.equipWeapon(bot);
  bot.lookAt(ent.position.offset(0, ent.height * 0.9, 0), true);
  bot.setControlState('sprint', true);
  bot.setControlState('forward', dist > 2);

  const now = Date.now();
  if (config.strafe) {
    if (now > strafeUntil) { strafeDir *= -1; strafeUntil = now + 500 + Math.random() * 700; }
    bot.setControlState('left', strafeDir === 1);
    bot.setControlState('right', strafeDir === -1);
  }

  if (now - lastAttack >= config.attackCooldown) {
    // Coup critique : on saute, on frappe en redescendant
    if (bot.entity.onGround && now - jumpAt > config.attackCooldown) {
      jumpAt = now;
      bot.setControlState('jump', true);
      setTimeout(() => bot.setControlState('jump', false), 120);
    }
    const falling = !bot.entity.onGround && bot.entity.velocity.y < 0;
    if (falling || now - lastAttack > config.attackCooldown + 450) {
      bot.attack(ent);
      lastAttack = now;
    }
  }
}

module.exports = { init, start, stop, isBusy, getTarget, getReason, findAttacker, nearestHostile };
