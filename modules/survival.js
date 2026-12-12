/**
 * Survie : faim, feu, lave, chute (eau), etouffement, equipement au repos.
 */
const { goals } = require('mineflayer-pathfinder');
const config = require('../config');
const gear = require('./gear');
const elytra = require('./elytra');
const { log } = require('./log');

let bot; let timer = null; let eating = false; let busyWater = false; let lastGear = 0;

function init(b) {
  bot = b;
  if (timer) clearInterval(timer);
  timer = setInterval(tick, 400);
  bot.on('end', () => { clearInterval(timer); timer = null; });
}

const isEating = () => eating;

async function eat(preferGolden = false) {
  if (eating) return false;
  const food = gear.bestFood(bot, preferGolden);
  if (!food) return false;
  eating = true;
  try {
    await bot.equip(food, 'hand');
    log('survival', `Mange : ${food.name}`);
    await bot.consume();
  } catch { /* interrompu */ }
  eating = false;
  return true;
}

function isBurning() {
  const m = bot.entity && bot.entity.metadata && bot.entity.metadata[0];
  return typeof m === 'number' && (m & 0x01) === 1;
}

const blockName = (v) => { const b = bot.blockAt(v); return b ? b.name : 'air'; };

function nearWater() {
  const p = bot.entity.position.floored(); let best = null; let bd = 9;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 0; dy++) for (let dz = -1; dz <= 1; dz++) {
    const b = bot.blockAt(p.offset(dx, dy, dz));
    if (b && b.name === 'water') { const d = b.position.offset(0.5, 0.5, 0.5).distanceTo(bot.entity.position); if (d < bd) { bd = d; best = b; } }
  }
  return best;
}
let drowning = false; let survivalJump = false;           // vrai seulement quand c'est la survie qui maintient la touche saut
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let placing = 0;                                                  // > 0 : la main et la vue sont prises par la pose / reprise d'eau (le combat attend)
const isPlacingWater = () => placing > 0;
async function placeWaterHere() {
  if (!gear.find(bot, 'water_bucket') || busyWater) return false;
  busyWater = true; placing++;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {               // 2 essais : on verifie que l'eau est bien la
      const bucket = gear.find(bot, 'water_bucket'); if (!bucket) break;
      await bot.equip(bucket, 'hand');
      await bot.look(bot.entity.yaw, -Math.PI / 2, true);
      await sleep(70);                                            // laisse partir le paquet de rotation avant d'utiliser le seau
      bot.activateItem();
      await sleep(300);
      if (nearWater()) break;
    }
    log('survival', 'Eau placee sous les pieds');
  } catch { busyWater = false; placing = Math.max(0, placing - 1); return false; }
  placing = Math.max(0, placing - 1);
  // on recupere l'eau ensuite
  setTimeout(async () => {
    placing++;
    try {
      // On ne reprend l'eau que si elle est toujours tout pres (le bot a pu bouger) et qu'on a le seau vide ; on le vise vraiment
      const spot = nearWater(); const bk = gear.find(bot, 'bucket');
      if (spot && bk && !isBurning() && blockName(bot.entity.position) !== 'lava') {
        await bot.equip(bk, 'hand');
        await bot.lookAt(spot.position.offset(0.5, 0.5, 0.5), true);
        await sleep(70);
        bot.activateItem();
        await sleep(150);
      }
    } catch { /* ignore */ }
    placing = Math.max(0, placing - 1); busyWater = false;
  }, 2500);
  return true;
}

async function tick() {
  if (!bot || !bot.entity) return;
  const pos = bot.entity.position;
  const feet = blockName(pos);
  const below = blockName(pos.offset(0, -1, 0));

  // Noyade : peu d'air et tete sous l'eau -> on remonte (la touche saut fait nager vers le haut)
  if (typeof bot.oxygenLevel === 'number') {
    if (bot.oxygenLevel <= 7 && blockName(pos.offset(0, 1.62, 0)) === 'water') { drowning = true; survivalJump = true; bot.setControlState('jump', true); return; }
    if (drowning && bot.oxygenLevel >= 15) { drowning = false; survivalJump = false; bot.setControlState('jump', false); }
  }

  // Lave / feu
  if (feet === 'lava' || below === 'lava' || feet === 'fire' || feet === 'soul_fire' || below === 'magma_block') {
    if (feet === 'lava') {
      if (await placeWaterHere()) return;
      survivalJump = true; bot.setControlState('jump', true);
    }
    const w = bot.findBlock({ matching: (bl) => bl.name !== 'lava' && bl.name !== 'air' && bl.boundingBox === 'block', maxDistance: 5 });
    if (w) bot.pathfinder.setGoal(new goals.GoalNear(w.position.x, w.position.y + 1, w.position.z, 1));
    return;
  } else if (survivalJump && !drowning && feet !== 'water') {          // on ne relache que NOTRE saut (le combat / l'anti-blocage ont les leurs)
    survivalJump = false; bot.setControlState('jump', false);
  }

  // En feu : eau (sinon potion de resistance au feu, sinon l'eau la plus proche)
  if (isBurning() && feet !== 'water') {
    if (await placeWaterHere()) return;
    const fr = !eating && gear.findPotion(bot, 'fire_resistance');
    if (fr) { eating = true; try { await bot.equip(fr, 'hand'); log('survival', 'Potion de resistance au feu'); await bot.consume(); } catch { /* ignore */ } eating = false; return; }
    const water = bot.findBlock({ matching: bot.registry.blocksByName.water.id, maxDistance: 16 });
    if (water) bot.pathfinder.setGoal(new goals.GoalNear(water.position.x, water.position.y, water.position.z, 1));
  }

  // Chute dangereuse : MLG eau (seau), sinon parachute en elytres si la chute est haute
  if (bot.entity.velocity.y < -0.75 && !busyWater) {
    if (gear.has(bot, 'water_bucket')) {
      const ground = bot.findBlock({ matching: (bl) => bl.boundingBox === 'block', maxDistance: 5, point: pos });
      if (ground && pos.y - ground.position.y < 4) placeWaterHere();
    } else if (bot.entity.velocity.y < -0.9 && !elytra.isActive() && elytra.hasElytra() && elytra.groundDistance() > 12) {
      elytra.rescue();
    }
  }

  // Etouffement
  const head = bot.blockAt(pos.offset(0, 1, 0));
  if (head && head.boundingBox === 'block' && !['bedrock', 'barrier'].includes(head.name)) {
    bot.dig(head).catch(() => {});
  }

  // Faim et soin (hors combat gere par combat.js). La regeneration naturelle exige une faim >= 18 : blesse, on mange donc des qu'elle passe sous 18 ;
  // tres bas, pomme doree.
  if (!eating && bot.food !== undefined && !require('./combat').isBusy()) {
    const hurt = bot.health < 20;
    if (bot.health <= 8 && gear.has(bot, 'golden_apple')) eat(true);
    else if (bot.food <= config.eatBelowFood || (hurt && bot.food < 18)) eat();
  }

  // Equipement au repos
  const now = Date.now();
  if (now - lastGear > 4000 && !eating) {
    lastGear = now;
    gear.equipArmor(bot).then(() => gear.ensureTotem(bot)).catch(() => {});
  }
}

module.exports = { init, eat, isEating, isPlacingWater };
