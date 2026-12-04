/**
 * Survie : faim, feu, lave, chute (eau), etouffement, equipement au repos.
 */
const { goals } = require('mineflayer-pathfinder');
const config = require('../config');
const gear = require('./gear');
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

async function placeWaterHere() {
  const bucket = gear.find(bot, 'water_bucket');
  if (!bucket || busyWater) return false;
  busyWater = true;
  try {
    await bot.equip(bucket, 'hand');
    await bot.look(bot.entity.yaw, -Math.PI / 2, true);
    bot.activateItem();
    log('survival', 'Eau placee sous les pieds');
    // on recupere l'eau ensuite
    setTimeout(async () => {
      try {
        if (!isBurning() && blockName(bot.entity.position) !== 'lava') {
          await bot.look(bot.entity.yaw, -Math.PI / 2, true);
          bot.activateItem();
        }
      } catch { /* ignore */ }
      busyWater = false;
    }, 2500);
    return true;
  } catch { busyWater = false; return false; }
}

async function tick() {
  if (!bot || !bot.entity) return;
  const pos = bot.entity.position;
  const feet = blockName(pos);
  const below = blockName(pos.offset(0, -1, 0));

  // Lave / feu
  if (feet === 'lava' || below === 'lava' || feet === 'fire' || feet === 'soul_fire' || below === 'magma_block') {
    if (feet === 'lava') {
      if (await placeWaterHere()) return;
      bot.setControlState('jump', true);
    }
    const w = bot.findBlock({ matching: (bl) => bl.name !== 'lava' && bl.name !== 'air' && bl.boundingBox === 'block', maxDistance: 5 });
    if (w) bot.pathfinder.setGoal(new goals.GoalNear(w.position.x, w.position.y + 1, w.position.z, 1));
    return;
  } else if (bot.getControlState('jump') && feet !== 'water') {
    bot.setControlState('jump', false);
  }

  // En feu : eau
  if (isBurning() && feet !== 'water') {
    if (await placeWaterHere()) return;
    const water = bot.findBlock({ matching: bot.registry.blocksByName.water.id, maxDistance: 16 });
    if (water) bot.pathfinder.setGoal(new goals.GoalNear(water.position.x, water.position.y, water.position.z, 1));
  }

  // Chute dangereuse : MLG eau
  if (bot.entity.velocity.y < -0.75 && !busyWater && gear.has(bot, 'water_bucket')) {
    const ground = bot.findBlock({ matching: (bl) => bl.boundingBox === 'block', maxDistance: 5, point: pos });
    if (ground && pos.y - ground.position.y < 4) placeWaterHere();
  }

  // Etouffement
  const head = bot.blockAt(pos.offset(0, 1, 0));
  if (head && head.boundingBox === 'block' && !['bedrock', 'barrier'].includes(head.name)) {
    bot.dig(head).catch(() => {});
  }

  // Faim (hors combat gere par combat.js)
  if (!eating && bot.food !== undefined && bot.food <= config.eatBelowFood && !require('./combat').isBusy()) {
    eat();
  }

  // Equipement au repos
  const now = Date.now();
  if (now - lastGear > 4000 && !eating) {
    lastGear = now;
    gear.equipArmor(bot).then(() => gear.ensureTotem(bot)).catch(() => {});
  }
}

module.exports = { init, eat, isEating };
