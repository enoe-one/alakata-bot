/**
 * Bouteilles d'experience : lancees sous les pieds, elles donnent de l'XP dont les orbes reparent (Mending) l'equipement porte
 * (armure, objets en main). Utilise seulement hors combat, quand l'equipement a Mending et qu'il est abime (< 75 %), jusqu'a reparation.
 * Si les enchantements de l'objet ne sont pas lisibles, on suppose Mending (les bouteilles ne sont alors pas perdues pour rien : elles donnent des niveaux).
 */
const config = require('../config');
const gear = require('./gear');
const { log } = require('./log');

const THRESHOLD = 0.75;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bot = null; let hooks = null; let timer = null; let busy = false; let stopFlag = false;

const bottles = () => bot.inventory.items().filter((i) => i.name === 'experience_bottle').reduce((n, i) => n + i.count, 0);
const hasMending = (it) => (Array.isArray(it.enchants) ? gear.enchantLevel(it, 'mending') > 0 : true);
function damaged() {
  const items = [5, 6, 7, 8, 45].map((s) => bot.inventory.slots[s]).concat(bot.heldItem || []).filter(Boolean);
  return items.filter((it) => {
    const d = bot.registry.items[it.type]; const max = d && d.maxDurability; if (!max) return false;
    return 1 - (it.durabilityUsed || 0) / max < THRESHOLD && hasMending(it);
  });
}
const safeNow = () => !hooks.combat.isBusy() && !hooks.elytra.isActive() && !hooks.combat.nearestHostile(12) && bot.health >= 10;

// Lance des bouteilles jusqu'a reparation (ou plus de bouteilles). Renvoie le nombre de bouteilles lancees.
async function repair(maxBottles = 12) {
  if (busy || !bot) return 0; busy = true; stopFlag = false; let thrown = 0;
  try {
    while (thrown < maxBottles && !stopFlag && bottles() > 0 && damaged().length && safeNow()) {
      const b = gear.find(bot, 'experience_bottle');
      await bot.equip(b, 'hand'); await bot.look(bot.entity.yaw, -Math.PI / 2, true); await sleep(70);
      bot.activateItem(); thrown++; await sleep(800);                   // laisse les orbes arriver et reparer
    }
  } catch { /* ignore */ }
  busy = false;
  try { await gear.equipWeapon(bot); } catch { /* ignore */ }
  if (thrown) log('xp', `${thrown} bouteille(s) d'XP lancee(s) : equipement ${damaged().length ? 'encore abime' : 'repare'}`);
  return thrown;
}
async function tick() {
  if (!bot || !bot.entity || busy || config.useXp === false) return;
  if (!safeNow() || bottles() === 0 || !damaged().length || Date.now() - (hooks.lastActivity ? hooks.lastActivity() : 0) < 5000) return;
  await repair(8);
}
function init(b, h) { bot = b; hooks = h; busy = false; if (timer) clearInterval(timer); timer = setInterval(() => { tick().catch(() => {}); }, 10000); b.on('end', () => clearInterval(timer)); }
module.exports = { init, repair, damaged, bottles, stop: () => { stopFlag = true; }, _tick: tick };
