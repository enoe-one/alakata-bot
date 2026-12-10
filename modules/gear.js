/**
 * Equipement : armure, arme, totem, nourriture, outils.
 */
const ARMOR = ['netherite', 'diamond', 'iron', 'chainmail', 'golden', 'leather'];
const PIECES = [
  { part: 'helmet', dest: 'head', slot: 5 },
  { part: 'chestplate', dest: 'torso', slot: 6 },
  { part: 'leggings', dest: 'legs', slot: 7 },
  { part: 'boots', dest: 'feet', slot: 8 },
];
const WEAPONS = [
  'netherite_sword', 'diamond_sword', 'iron_sword', 'stone_sword', 'golden_sword', 'wooden_sword',
  'netherite_axe', 'diamond_axe', 'iron_axe', 'stone_axe',
];
const FOOD = [
  'enchanted_golden_apple', 'golden_apple', 'golden_carrot', 'cooked_beef', 'cooked_porkchop',
  'cooked_mutton', 'cooked_salmon', 'cooked_chicken', 'cooked_cod', 'bread', 'baked_potato',
  'pumpkin_pie', 'carrot', 'apple', 'melon_slice', 'sweet_berries',
];

const rankOf = (name, part) => {
  const i = ARMOR.findIndex((m) => name === `${m}_${part}`);
  return i === -1 ? 99 : i;
};

const find = (bot, name) => bot.inventory.items().find((i) => i.name === name);
const has = (bot, name) => !!find(bot, name);

async function equipArmor(bot) {
  for (const p of PIECES) {
    const worn = bot.inventory.slots[p.slot];
    const wornRank = worn ? rankOf(worn.name, p.part) : 100;
    let best = null; let bestRank = wornRank;
    for (const it of bot.inventory.items()) {
      const r = rankOf(it.name, p.part);
      if (r < bestRank) { best = it; bestRank = r; }
    }
    if (best) { try { await bot.equip(best, p.dest); } catch { /* ignore */ } }
  }
}

async function equipWeapon(bot) {
  const held = bot.heldItem;
  if (held && WEAPONS.includes(held.name)) {
    const heldRank = WEAPONS.indexOf(held.name);
    const better = WEAPONS.slice(0, heldRank).map((n) => find(bot, n)).find(Boolean);
    if (!better) return;
  }
  for (const n of WEAPONS) {
    const w = find(bot, n);
    if (w) { try { await bot.equip(w, 'hand'); } catch { /* ignore */ } return; }
  }
}

async function ensureTotem(bot) {
  const off = bot.inventory.slots[45];
  if (off && off.name === 'totem_of_undying') return;
  const t = find(bot, 'totem_of_undying');
  if (t) { try { await bot.equip(t, 'off-hand'); } catch { /* ignore */ } }
}

function bestFood(bot, preferGolden = false) {
  const order = preferGolden ? FOOD : [...FOOD].filter((n) => !n.includes('golden_apple')).concat(['golden_apple']);
  for (const n of order) { const f = find(bot, n); if (f) return f; }
  return null;
}

function hasBow(bot) {
  return has(bot, 'bow') && (has(bot, 'arrow') || has(bot, 'spectral_arrow') || has(bot, 'tipped_arrow'));
}

// Identifie une potion (force/vitesse) via son contenu serialise (marche sur toutes versions)
function findPotion(bot, keyword) {
  return bot.inventory.items().find((i) => {
    if (i.name !== 'potion') return false;
    try { return JSON.stringify(i).toLowerCase().includes(keyword); } catch { return false; }
  });
}

// Niveau d'un enchantement (0 si inconnu). Depend de ce que prismarine-item sait lire de l'objet.
function enchantLevel(item, name) {
  if (!item) return 0;
  try {
    const list = item.enchants;
    if (Array.isArray(list)) {
      const e = list.find((x) => x && (x.name === name || x.name === `minecraft:${name}`));
      if (e) return Number(e.lvl || e.level || 1) || 1;
    }
  } catch { /* ignore */ }
  return 0;
}
// Masse la plus adaptee : Wind Burst le plus proche du niveau prefere (2 par defaut = meilleur compromis PvP)
function pickMace(bot, pref = 2) {
  const all = bot.inventory.items().filter((i) => i.name === 'mace');
  if (bot.heldItem && bot.heldItem.name === 'mace' && !all.includes(bot.heldItem)) all.push(bot.heldItem);
  let best = null; let bestV = -1;
  for (const m of all) {
    const l = enchantLevel(m, 'wind_burst');
    const v = (l === 0 ? 0 : 10 - Math.abs(l - pref) * 3 + (l > pref ? 0.5 : 0)) + enchantLevel(m, 'density') * 0.2 + enchantLevel(m, 'breach') * 0.2;
    if (v > bestV) { best = m; bestV = v; }
  }
  return best;
}

module.exports = { enchantLevel, pickMace, equipArmor, equipWeapon, ensureTotem, bestFood, hasBow, findPotion, find, has };
