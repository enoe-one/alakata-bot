/**
 * Inventaire range : les objets de combat sont toujours dans la barre d'acces rapide (cases 36-44), ce qui rend le changement d'arme instantane
 * (un objet hors barre oblige a un clic de fenetre, lent et mal vu des anti-cheats en plein combat). On range donc HORS combat, par petits lots,
 * en deplacant seulement ce qui manque. Quelques cases restent libres : la roche commune et les objets inutiles sont jetes.
 * Priorite de la barre : epee, masse, hache, wind charges, perles, pomme doree, seau d'eau, feux d'artifice, arc.
 */
const config = require('../config');
const gear = require('./gear');
const { log } = require('./log');

const RANK = ['netherite', 'diamond', 'iron', 'stone', 'golden', 'wooden'];
const JUNK = new Set(['dirt', 'gravel', 'andesite', 'diorite', 'granite', 'tuff', 'deepslate', 'cobbled_deepslate', 'netherrack', 'calcite', 'basalt', 'blackstone',
  'sand', 'red_sand', 'cobblestone', 'rotten_flesh', 'spider_eye', 'poisonous_potato', 'bone', 'grass_block', 'dripstone_block']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bot = null; let hooks = null; let timer = null; let running = false;

const bestOf = (re) => bot.inventory.items().filter((i) => re.test(i.name)).sort((a, b) => RANK.indexOf(a.name.split('_')[0]) - RANK.indexOf(b.name.split('_')[0]))[0] || null;
function wanted() {
  const by = (n) => bot.inventory.items().find((i) => i.name === n) || null;
  const list = [bestOf(/_sword$/), gear.pickMace(bot, config.windBurstPref || 2), bestOf(/_axe$/), by('wind_charge'), by('ender_pearl'),
    by('golden_apple') || by('enchanted_golden_apple'), by('water_bucket'), by('firework_rocket'), by('bow') || by('crossbow')].filter(Boolean);
  return [...new Map(list.map((i) => [i.slot, i])).values()];
}
const inHotbar = (it) => it.slot >= 36 && it.slot <= 44;

// Range : renvoie le nombre de deplacements (maximum `max` par passage)
async function organize(max = 5) {
  if (running || !bot) return 0; running = true; let moved = 0;
  try {
    const need = wanted(); const keep = new Set(need.filter(inHotbar).map((i) => i.slot));
    for (const it of need.filter((i) => !inHotbar(i))) {
      if (moved >= max) break;
      let dst = null;
      for (let s = 36; s <= 44 && dst === null; s++) if (!bot.inventory.slots[s]) dst = s;
      for (let s = 36; s <= 44 && dst === null; s++) if (!keep.has(s)) dst = s;
      if (dst === null) break;                                          // barre pleine d'objets prioritaires
      await bot.moveSlotItem(it.slot, dst); keep.add(dst); moved++; await sleep(150);
    }
  } catch { /* ignore */ }
  running = false;
  if (moved) log('inventaire', `Barre rangee : ${moved} objet(s) deplace(s)`);
  return moved;
}
// Libere des cases : on jette la roche commune et les objets inutiles (jamais ce que la mission mine)
async function freeSlots(minFree = config.invMinFree == null ? 3 : config.invMinFree) {
  if (!bot || bot.inventory.emptySlotCount() >= minFree) return 0;
  let tossed = 0;
  for (const it of bot.inventory.items()) {
    if (tossed >= 3 || bot.inventory.emptySlotCount() + tossed >= minFree) break;
    if (!JUNK.has(it.name) || inHotbar(it)) continue;
    try { await bot.toss(it.type, null, it.count); tossed++; await sleep(120); } catch { /* ignore */ }
  }
  if (tossed) log('inventaire', `${tossed} pile(s) de roche / dechets jetee(s) pour garder de la place`);
  return tossed;
}
async function tick() {
  if (!bot || !bot.entity || config.autoOrganize === false || running) return;
  const { combat, elytra, mining } = hooks;
  if (combat.isBusy() || elytra.isActive()) return;                     // jamais de clic d'inventaire en plein combat ou en vol
  await organize();
  if (!(mining && mining.isActive())) await freeSlots();
}
function init(b, h) {
  bot = b; hooks = h; running = false; if (timer) clearInterval(timer);
  timer = setInterval(() => { tick().catch(() => {}); }, 6000); b.on('end', () => clearInterval(timer));
}
module.exports = { init, organize, freeSlots, wanted, _tick: tick, JUNK };
