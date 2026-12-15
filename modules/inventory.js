/**
 * Inventaire range : les objets de combat sont toujours dans la barre d'acces rapide (cases 36-44), ce qui rend le changement d'arme instantane
 * (un objet hors barre oblige a un clic de fenetre, lent et mal vu des anti-cheats en plein combat). On range donc HORS combat, par petits lots,
 * en deplacant seulement ce qui manque. Quelques cases restent libres : la roche commune et les objets inutiles sont jetes.
 * Declenchement : uniquement sur un besoin reel (voir tick), pas en continu.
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

// Deplacements necessaires (sans les faire) : chaque objet prioritaire absent de la barre va dans une case vide, sinon dans une case non prioritaire
function plan(max = 5) {
  const need = wanted(); const keep = new Set(need.filter(inHotbar).map((i) => i.slot));
  const occupied = new Set(); for (let sl = 36; sl <= 44; sl++) if (bot.inventory.slots[sl]) occupied.add(sl);
  const moves = [];
  for (const it of need.filter((i) => !inHotbar(i))) {
    if (moves.length >= max) break;
    let dst = null;
    for (let sl = 36; sl <= 44 && dst === null; sl++) if (!occupied.has(sl)) dst = sl;
    for (let sl = 36; sl <= 44 && dst === null; sl++) if (!keep.has(sl)) dst = sl;
    if (dst === null) break;                                          // barre pleine d'objets prioritaires
    moves.push([it.slot, dst]); keep.add(dst); occupied.add(dst);
  }
  return moves;
}
const minFree = () => (config.invMinFree == null ? 3 : config.invMinFree);
const needFree = () => bot.inventory.emptySlotCount() < minFree() && bot.inventory.items().some((i) => JUNK.has(i.name) && !inHotbar(i));

// Range : renvoie le nombre de deplacements (maximum `max` par passage)
async function organize(max = 5) {
  if (running || !bot) return 0; running = true; let moved = 0;
  try {
    for (const [from, to] of plan(max)) { await bot.moveSlotItem(from, to); moved++; await sleep(150); }
  } catch { /* ignore */ }
  running = false;
  if (moved) log('inventaire', `Barre rangee : ${moved} objet(s) deplace(s)`);
  return moved;
}
// Libere des cases : on jette la roche commune et les objets inutiles (jamais ce que la mission mine)
async function freeSlots(min = minFree()) {
  if (!bot || bot.inventory.emptySlotCount() >= min) return 0;
  let tossed = 0;
  for (const it of bot.inventory.items()) {
    if (tossed >= 3 || bot.inventory.emptySlotCount() >= min) break;           // le serveur confirme chaque jet : le compteur est a jour
    if (!JUNK.has(it.name) || inHotbar(it)) continue;
    try { await bot.toss(it.type, null, it.count); tossed++; await sleep(120); } catch { /* ignore */ }
  }
  if (tossed) log('inventaire', `${tossed} pile(s) de roche / dechets jetee(s) pour garder de la place`);
  return tossed;
}

// Le rangement ne se declenche que sur un BESOIN reel (objet de combat absent de la barre, trop peu de cases libres), jamais en continu :
//  - rien a faire -> aucun clic, aucun message ;
//  - jamais en combat / en vol, ni dans les 3 s qui suivent (le butin se stabilise) ;
//  - une seule tentative par etat d'inventaire : si rien ne change (clic refuse par le serveur), on attend 5 min ou un changement.
let lastSig = ''; let lastAttempt = 0; let lastBusy = 0;
const signature = () => bot.inventory.items().map((i) => `${i.slot}:${i.name}:${i.count}`).join('|');
async function tick() {
  if (!bot || !bot.entity || config.autoOrganize === false || running) return;
  const { combat, elytra, mining } = hooks; const now = Date.now();
  if (combat.isBusy() || elytra.isActive()) { lastBusy = now; return; }
  if (now - lastBusy < 3000) return;
  const moves = plan(); const free = !(mining && mining.isActive()) && needFree();
  if (!moves.length && !free) { lastSig = ''; return; }
  const sig = signature();
  if (sig === lastSig && now - lastAttempt < 300000) return;
  lastSig = sig; lastAttempt = now;
  if (moves.length) await organize();
  if (free) await freeSlots();
}
function init(b, h) {
  bot = b; hooks = h; running = false; lastSig = ''; lastAttempt = 0; lastBusy = 0; if (timer) clearInterval(timer);
  timer = setInterval(() => { tick().catch(() => {}); }, 6000); b.on('end', () => clearInterval(timer));
}
module.exports = { init, organize, freeSlots, wanted, plan, _tick: tick, JUNK };
