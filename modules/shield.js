/**
 * Bouclier du bot (main secondaire) : on le leve pendant l'attente entre deux coups, on le baisse avant de frapper
 * (le sprint est impossible bouclier leve). Un coup de hache le desactive : on ne le releve pas pendant 5 s.
 * Par defaut le totem garde la main secondaire (shieldMode 'totem') ; en mode 'shield' le totem n'est repris que sous 9 PV.
 */
const config = require('../config');
const gear = require('./gear');
const { log } = require('./log');

let bot = null; let blocking = false; let downUntil = 0; let lastHp = 20; let enemyAxe = false; let swapping = false;

function init(b) {
  bot = b; blocking = false; downUntil = 0; lastHp = b.health || 20; enemyAxe = false; swapping = false;
  b.on('health', () => {
    if (blocking && b.health < lastHp && enemyAxe && Date.now() >= downUntil) {   // touche bouclier leve par un porteur de hache : bouclier desactive
      downUntil = Date.now() + 5000; release(); log('combat', 'Bouclier desactive par une hache : je ne le leve plus 5 s');
    }
    lastHp = b.health;
  });
  b.on('end', () => { blocking = false; });
}

const offhand = () => (bot && bot.inventory ? bot.inventory.slots[45] : null);
const hasShield = () => !!bot && config.useShield !== false && (gear.has(bot, 'shield') || (!!offhand() && offhand().name === 'shield'));
const isBlocking = () => blocking;
const setEnemyAxe = (v) => { enemyAxe = !!v; };

// Que doit contenir la main secondaire ? 'shield' | 'totem' | null (ne rien changer)
function wantedOffhand() {
  if (!bot || !hasShield()) return null;
  const totem = gear.has(bot, 'totem_of_undying') || (!!offhand() && offhand().name === 'totem_of_undying');
  if (!totem) return 'shield';
  if ((config.shieldMode || 'totem') === 'totem') return 'totem_of_undying';
  return bot.health <= 8 ? 'totem_of_undying' : 'shield';
}
// En mode 'shield', le totem n'est pas remis d'office (sauf PV bas) : combat.js consulte ceci
const wantsShieldOffhand = () => wantedOffhand() === 'shield';

function ensureOffhand() {
  if (swapping || !bot) return;
  const want = wantedOffhand(); const cur = offhand();
  if (!want || (cur && cur.name === want)) return;
  const it = gear.find(bot, want); if (!it) return;
  swapping = true;
  bot.equip(it, 'off-hand').catch(() => {}).finally(() => { swapping = false; });
}

function release() {
  if (!blocking) return;
  blocking = false;
  try { bot.deactivateItem(); } catch { /* ignore */ }
}

// Appele a chaque tick de melee. readyIn = ms avant notre prochain coup. busy = occupe (mange, plonge...). Renvoie true si le bouclier est leve.
function update({ dist, readyIn, busy }) {
  if (!bot || config.useShield === false) { release(); return false; }
  ensureOffhand();
  const o = offhand();
  if (!o || o.name !== 'shield') { release(); return false; }
  const now = Date.now();
  const hold = readyIn > (config.crits !== false ? 340 : 140);              // on baisse a temps pour sauter / frapper
  const want = !busy && now >= downUntil && dist <= 5.5 && hold && bot.health > 0;
  if (want && !blocking) { blocking = true; try { bot.activateItem(true); } catch { blocking = false; } }
  else if (!want && blocking) release();
  return blocking;
}

module.exports = { init, update, release, ensureOffhand, hasShield, isBlocking, setEnemyAxe, wantsShieldOffhand, wantedOffhand };
