/**
 * Anti-blocage global : si le pathfinder a un objectif mais que le bot n'avance plus, on monte d'un cran toutes les quelques secondes :
 *   1) saut + pas de cote   2) nouveau calcul du chemin   3) on casse le bloc qui gene   4) on abandonne l'objectif (et on le dit)
 * Inactif pendant les combats (combat.js a sa propre logique), le vol en elytres, et quand le pathfinder creuse / construit lui-meme.
 */
const combat = { isBusy: () => require('./combat').isBusy() };   // chargement paresseux : combat.js importe aussi ce module
const elytra = require('./elytra');
const { log } = require('./log');

let bot = null; let timer = null; let st = { pos: null, t: 0, lvl: 0 }; let digging = false; let giveUps = 0;
let onGiveUp = null;

const solidBlock = (b) => !!b && b.boundingBox === 'block';
const reset = () => { st = { pos: null, t: 0, lvl: 0 }; };

function goalPos(g) {
  if (!g) return null;
  if (g.entity && g.entity.position) return g.entity.position;
  if (typeof g.x === 'number' && typeof g.z === 'number') return { x: g.x, y: typeof g.y === 'number' ? g.y : bot.entity.position.y, z: g.z };
  return null;
}

function nudge() {                                      // saut + sprint + pas de cote
  if (!bot) return;
  bot.setControlState('jump', true); bot.setControlState('sprint', true);
  bot.setControlState(Math.random() < 0.5 ? 'left' : 'right', true);
  setTimeout(() => ['jump', 'left', 'right'].forEach((c) => { try { bot.setControlState(c, false); } catch { /* ignore */ } }), 500);
}

function repath(g) {
  try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
  setTimeout(() => { try { bot.pathfinder.setGoal(g, !!g.entity); } catch { /* ignore */ } }, 150);
}

// Casse le (ou les deux) blocs pleins juste devant, dans la direction de l'objectif (jamais de lave ou d'eau derriere)
async function breakAhead(gp) {
  if (digging || !bot || !bot.entity) return;
  const p = bot.entity.position.floored();
  const dx = gp.x - bot.entity.position.x, dz = gp.z - bot.entity.position.z;
  const step = Math.abs(dx) > Math.abs(dz) ? { x: Math.sign(dx), z: 0 } : { x: 0, z: Math.sign(dz) };
  digging = true;
  try {
    for (const dy of [0, 1]) {                          // toile d'araignee / buisson autour de lui : on s'en degage d'abord
      const w = bot.blockAt(p.offset(0, dy, 0));
      if (w && ['cobweb', 'sweet_berry_bush', 'powder_snow'].includes(w.name)) { log('unstick', `Je me degage de ${w.name}`); try { await bot.dig(w); } catch { /* ignore */ } }
    }
    for (const dy of [1, 0]) {                          // la tete d'abord, puis les pieds
      const b = bot.blockAt(p.offset(step.x, dy, step.z));
      if (!solidBlock(b) || b.name === 'bedrock' || b.name === 'barrier' || !bot.canDigBlock(b)) continue;
      const beyond = bot.blockAt(p.offset(step.x * 2, dy, step.z * 2));
      if (beyond && (beyond.name === 'lava' || beyond.name === 'water')) continue;
      try { const tool = bot.pathfinder.bestHarvestTool && bot.pathfinder.bestHarvestTool(b); if (tool) await bot.equip(tool, 'hand'); } catch { /* ignore */ }
      log('unstick', `Je casse ${b.name} pour passer`);
      await bot.dig(b);
    }
  } catch { /* ignore */ }
  digging = false;
}

function act(lvl, g, gp) {
  if (lvl === 1) { log('unstick', 'Bloque : saut + pas de cote'); nudge(); }
  else if (lvl === 2) { log('unstick', 'Bloque : nouveau calcul du chemin'); repath(g); }
  else if (lvl === 3) { breakAhead(gp); }
  else {
    giveUps++; log('unstick', 'Toujours bloque : j\'abandonne cet objectif');
    try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
    if (onGiveUp) try { onGiveUp(gp); } catch { /* ignore */ }
    reset();
  }
}

function tick() {
  if (!bot || !bot.entity || !bot.pathfinder) return;
  const g = bot.pathfinder.goal; const gp = goalPos(g);
  const busy = !gp || digging || elytra.isActive() || combat.isBusy() || bot.pathfinder.isMining() || bot.pathfinder.isBuilding();
  if (busy) { if (!digging) reset(); return; }
  const p = bot.entity.position;
  const flat = Math.hypot(gp.x - p.x, gp.z - p.z);
  if (g.entity ? flat < 3.5 : flat < 2 && Math.abs((gp.y ?? p.y) - p.y) < 3) { reset(); return; }   // arrive
  const now = Date.now();
  if (!st.pos || p.distanceTo(st.pos) > 0.6) { st = { pos: p.clone(), t: now, lvl: 0 }; return; }   // ca avance
  const idle = now - st.t;
  const lvl = idle > 7000 ? 4 : idle > 4500 ? 3 : idle > 3000 ? 2 : idle > 1500 ? 1 : 0;
  if (lvl > st.lvl) { st.lvl = lvl; act(lvl, g, gp); }
}

function init(b) { bot = b; reset(); digging = false; if (timer) clearInterval(timer); timer = setInterval(tick, 500); b.on('end', () => clearInterval(timer)); }
module.exports = { breakAhead, nudge, init, _tick: tick, setOnGiveUp: (fn) => { onGiveUp = fn; }, stats: () => ({ giveUps }) };
