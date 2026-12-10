/**
 * Minage intelligent :
 *  - comprend les noms courts / francais ("diamant", "fer", "bois") et les variantes deepslate
 *  - choisit le bon outil, refuse ce qu'il ne peut pas recolter (pioche trop faible)
 *  - ignore les blocs colles a de la lave / de l'eau
 *  - ramasse les objets qui tombent
 *  - si aucun minerai n'est visible : descend au bon niveau Y puis creuse des galeries en cherchant
 */
const { goals } = require('mineflayer-pathfinder');
const config = require('../config');
const combat = require('./combat');
const survival = require('./survival');
const { log } = require('./log');

let bot = null; let running = false; let abort = false;
let info = { target: '', mined: 0, qty: 0, phase: '' };

function init(b) { bot = b; running = false; abort = false; info = { target: '', mined: 0, qty: 0, phase: '' }; }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isActive = () => running;
const getInfo = () => ({ ...info, active: running });
function stop() { if (running) { abort = true; log('mine', 'Arret du minage demande'); } }

// ---------- noms ----------
const FR = { diamant: 'diamond', fer: 'iron', charbon: 'coal', or: 'gold', cuivre: 'copper', emeraude: 'emerald', 'émeraude': 'emerald',
  redstone: 'redstone', lapis: 'lapis', quartz: 'nether_quartz', debris: 'ancient_debris', 'débris': 'ancient_debris',
  bois: 'log', pierre: 'stone', terre: 'dirt', sable: 'sand', gravier: 'gravel', obsidienne: 'obsidian', netherite: 'ancient_debris' };
// niveau Y ou chaque minerai est le plus frequent (overworld, 1.18+)
const ORE_Y = { diamond: -59, redstone: -58, lapis: 0, gold: -16, iron: 16, coal: 45, copper: 48, ancient_debris: 15 };

function resolveTargets(b, input) {
  let n = String(input || '').toLowerCase().trim().replace(/^minecraft:/, '').replace(/\s+/g, '_');
  n = FR[n] || n;
  const B = b.registry.blocksByName; const set = new Set();
  const add = (k) => { if (B[k]) set.add(k); };
  if (['log', 'logs', 'wood'].includes(n)) { Object.keys(B).filter((k) => k.endsWith('_log')).forEach(add); return [...set]; }
  add(n);
  if (n.startsWith('deepslate_')) add(n.slice(10));
  if (!n.endsWith('_ore') && !n.startsWith('raw_') && !n.includes('block')) { add(`${n}_ore`); add(`deepslate_${n}_ore`); }
  if (n.endsWith('_ore') && !n.startsWith('deepslate_')) add(`deepslate_${n}`);
  if (n === 'lapis') { add('lapis_ore'); add('deepslate_lapis_ore'); }
  if (n === 'nether_quartz') { add('nether_quartz_ore'); }
  if (n === 'gold') add('nether_gold_ore');
  return [...set];
}
function oreFamily(n) { return Object.keys(ORE_Y).find((k) => n.includes(k)); }

// ---------- securite ----------
const NEIGH = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const liquid = (b) => !!b && (b.name === 'lava' || b.name === 'water');
function nearLiquid(pos) {
  if (liquid(bot.blockAt(pos))) return true;
  return NEIGH.some(([x, y, z]) => liquid(bot.blockAt(pos.offset(x, y, z))));
}
const solid = (b) => !!b && b.boundingBox === 'block';

// peut-on recolter ce bloc avec ce qu'on a ? (sinon : pioche trop faible)
const TOOL_RE = /_(pickaxe|axe|shovel|hoe)$/;
const remaining = (it) => { const d = bot.registry.items[it.type]; return d && d.maxDurability ? d.maxDurability - (it.durabilityUsed || 0) : Infinity; };
const usable = (it) => remaining(it) > 6;                                   // un outil presque casse n'est plus utilise
function canHarvestWithInventory(block) {
  if (!block.harvestTools) return true;
  return bot.inventory.items().some((i) => block.harvestTools[i.type] && usable(i));
}
// L'outil le plus rapide pour ce bloc parmi ceux qui ne sont pas presque casses
function toolFor(block) {
  const items = bot.inventory.items().filter((i) => TOOL_RE.test(i.name) && usable(i) && (!block.harvestTools || block.harvestTools[i.type]));
  let best = null; let bestT = Infinity;
  for (const it of items) {
    let t = Infinity; try { t = block.digTime(it.type, false, false, false); } catch { t = Infinity; }
    if (t < bestT) { best = it; bestT = t; }
  }
  return best;
}
async function equipFor(block) {
  try {
    const tool = toolFor(block) || (bot.pathfinder.bestHarvestTool ? bot.pathfinder.bestHarvestTool(block) : null);
    if (tool && (!bot.heldItem || bot.heldItem.type !== tool.type)) await bot.equip(tool, 'hand');
    if (tool && !usable(tool) && !toolWarnedLow) { toolWarnedLow = true; log('mine', `Attention : ${tool.name} presque casse`); }
  } catch { /* ignore */ }
}
let toolWarnedLow = false;

// Place dans l'inventaire : on jette la roche commune (jamais ce que l'on mine)
const JUNK = new Set(['cobblestone', 'dirt', 'gravel', 'andesite', 'diorite', 'granite', 'tuff', 'deepslate', 'cobbled_deepslate', 'netherrack', 'calcite', 'basalt', 'blackstone', 'sand', 'red_sand']);
async function dropJunk(targetNames) {
  let n = 0;
  for (const it of bot.inventory.items()) {
    if (!JUNK.has(it.name) || targetNames.some((t) => t === it.name || t.includes(it.name))) continue;
    try { await bot.toss(it.type, null, it.count); n += it.count; } catch { /* ignore */ }
  }
  if (n) log('mine', `Inventaire presque plein : ${n} blocs de roche jetes`);
  return n;
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, ko) => setTimeout(() => ko(new Error('delai depasse')), ms))]);
async function goto(goal, ms = 25000) {
  try { await withTimeout(bot.pathfinder.goto(goal), ms); return true; }
  catch { try { bot.pathfinder.setGoal(null); } catch { /* ignore */ } return false; }
}

// ---------- ramassage ----------
async function collectDrops(center) {
  await sleep(350);
  const items = Object.values(bot.entities).filter((e) => e.name === 'item' && e.position.distanceTo(center) < 7)
    .sort((a, c) => a.position.distanceTo(bot.entity.position) - c.position.distanceTo(bot.entity.position)).slice(0, 8);
  for (const it of items) {
    if (abort || !bot.entities[it.id]) continue;
    await goto(new goals.GoalNear(it.position.x, it.position.y, it.position.z, 0.8), 5000);
  }
}

// ---------- minage d'un bloc ----------
async function mineOne(pos, black, collect = true) {
  const key = pos.toString();
  const block = bot.blockAt(pos);
  if (!block || block.name === 'air') return false;
  if (nearLiquid(pos)) { black.add(key); log('mine', `Ignore ${block.name} : lave/eau a cote`); return false; }
  if (!canHarvestWithInventory(block)) { black.add(key); info.phase = 'outil insuffisant'; return 'tool'; }
  info.phase = `va vers ${block.name}`;
  if (!(await goto(new goals.GoalLookAtBlock(pos, bot.world), 25000))) { black.add(key); return false; }
  const b2 = bot.blockAt(pos); if (!b2 || b2.name === 'air') return false;
  await equipFor(b2);
  info.phase = `creuse ${b2.name}`;
  try { await bot.dig(b2); } catch (e) { black.add(key); log('mine', `Echec : ${e.message}`); return false; }
  if (collect) await collectDrops(pos);
  return { ok: true, name: b2.name };
}

// ---------- exploration : galeries ----------
const DIRS = [{ x: 0, z: -1 }, { x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }];
function yawToDir(yaw) { const dx = -Math.sin(yaw), dz = -Math.cos(yaw); if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? 1 : 3; return dz > 0 ? 2 : 0; }

async function digCell(c) {
  for (let k = 0; k < 4; k++) {
    const b = bot.blockAt(c);
    if (!b || !solid(b)) return true;
    if (b.name === 'bedrock' || b.name === 'barrier') return false;
    await equipFor(b);
    try { await bot.dig(b); } catch { return false; }
    await sleep(120); // sable / gravier qui retombe
  }
  return !solid(bot.blockAt(c));
}
async function tunnelStep(dir, down) {
  const p = bot.entity.position.floored();
  const ahead = p.offset(dir.x, 0, dir.z);
  const cells = down ? [ahead.offset(0, 1, 0), ahead, ahead.offset(0, -1, 0)] : [ahead.offset(0, 1, 0), ahead];
  for (const c of cells) if (nearLiquid(c)) return 'danger';
  const floor = down ? ahead.offset(0, -2, 0) : ahead.offset(0, -1, 0);
  if (liquid(bot.blockAt(floor))) return 'danger';
  if (!down && [1, 2, 3].every((d) => !solid(bot.blockAt(ahead.offset(0, -d, 0))))) return 'danger'; // grand trou devant
  for (const c of cells) if (!(await digCell(c))) return 'fail';
  const dest = down ? ahead.offset(0, -1, 0) : ahead;
  return (await goto(new goals.GoalBlock(dest.x, dest.y, dest.z), 8000)) ? 'ok' : 'fail';
}

// ---------- boucle principale ----------
async function run(input, qty = 1, opts = {}) {
  if (running) return log('mine', 'Un minage est deja en cours');
  const names = resolveTargets(bot, input);
  if (!names.length) return log('mine', `Bloc inconnu : ${input}`);
  const ids = names.map((n) => bot.registry.blocksByName[n].id);
  const family = oreFamily(names[0]);
  const maxMs = (opts.maxMinutes || 25) * 60000;
  running = true; abort = false;
  info = { target: names.join(', '), mined: 0, qty, phase: 'recherche' };
  const black = new Set(); const started = Date.now();
  let dirIdx = yawToDir(bot.entity.yaw), stepsInDir = 0, fails = 0, toolWarned = false;
  let vein = []; let lastMined = null; let pendingDrops = false; toolWarnedLow = false;
  log('mine', `Minage : ${names.join(' / ')} x${qty}`);

  try {
    while (info.mined < qty && !abort && Date.now() - started < maxMs) {
      if (combat.isBusy() || survival.isEating()) { await sleep(800); continue; }
      if (bot.inventory.emptySlotCount() <= 1 && config.mineDropJunk !== false) await dropJunk(names);
      if (bot.inventory.emptySlotCount() === 0) { log('mine', 'Inventaire plein : arret'); break; }
      if (bot.health <= 6) { info.phase = 'pv bas : pause'; await sleep(1500); continue; }

      // 1) la suite du filon en cours, sinon le minerai connu le plus proche
      let next = null; let pool = null;
      while (vein.length && !next) { const v = vein.shift(); const bl = bot.blockAt(v); if (bl && ids.includes(bl.type) && !black.has(v.toString())) next = v; }
      if (!next) {
        pool = bot.findBlocks({ matching: ids, maxDistance: 48, count: 24 }).filter((p) => !black.has(p.toString()));
        pool.sort((x, c) => x.distanceTo(bot.entity.position) - c.distanceTo(bot.entity.position));
        next = pool[0] || null;
      }
      if (next) {
        const r = await mineOne(next, black, false);
        if (r && r.ok) {
          info.mined++; fails = 0; lastMined = next; pendingDrops = true; log('mine', `Mine ${info.mined}/${qty} : ${r.name}`);
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {   // voisins du meme minerai : on suit le filon
            if (!dx && !dy && !dz) continue;
            const q = next.offset(dx, dy, dz); const nb = bot.blockAt(q);
            if (nb && ids.includes(nb.type) && !black.has(q.toString())) vein.push(q);
          }
        } else if (r === 'tool') {
          if (!toolWarned) { toolWarned = true; log('mine', `Outil insuffisant pour ${names[0]} : il me faut une meilleure pioche (ou la mienne est presque cassee)`); }
          if (!(pool || [next]).some((p) => { const bl = bot.blockAt(p); return bl && canHarvestWithInventory(bl); })) break;
        } else if (++fails > 12) { log('mine', 'Trop d\'echecs : arret'); break; }
        if (pendingDrops && (!vein.length || info.mined % 12 === 0)) { await collectDrops(lastMined); pendingDrops = false; }
        continue;
      }
      if (pendingDrops) { await collectDrops(lastMined); pendingDrops = false; }

      // 2) rien en vue : on explore (descente puis galerie)
      info.phase = 'exploration';
      const dim = String((bot.game && bot.game.dimension) || '');
      const targetY = family && dim.includes('overworld') ? ORE_Y[family] : (family === 'ancient_debris' && dim.includes('nether') ? 15 : null);
      const down = targetY !== null && bot.entity.position.y > targetY + 2;
      const res = await tunnelStep(DIRS[dirIdx], down);
      if (res === 'ok') { stepsInDir++; if (stepsInDir >= 32) { dirIdx = (dirIdx + 1) % 4; stepsInDir = 0; } }
      else { dirIdx = (dirIdx + 1) % 4; stepsInDir = 0; if (res === 'danger') log('mine', 'Danger devant (lave/eau/vide) : je change de direction'); if (++fails > 40) { log('mine', 'Impossible de continuer'); break; } }
    }
  } catch (e) { log('mine', `Erreur : ${e.message}`); }
  finally {
    running = false; info.phase = '';
    try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
    log('mine', `Minage termine (${info.mined}/${qty})${Date.now() - started >= maxMs ? ' : temps maximum atteint' : ''}`);
  }
}

module.exports = { init, mine: run, stop, isActive, getInfo, resolveTargets };
