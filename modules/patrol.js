/**
 * Patrouille : passif | actif | agressif
 *  passif   : n'attaque personne, riposte seulement si on le frappe (sauf safe/god)
 *  actif    : attaque tout joueur hors safe liste
 *  agressif : attaque tout le monde sauf la god liste (defense de base)
 */
const { goals } = require('mineflayer-pathfinder');
const config = require('../config');
const lists = require('./lists');
const combat = require('./combat');
const { log } = require('./log');

let bot; let timer = null;
let mode = 'passif'; let points = []; let idx = 0; let active = false; let goalSet = false;

function init(b) {
  bot = b;
  if (timer) clearInterval(timer);
  timer = setInterval(tick, 500);
  bot.on('end', () => { clearInterval(timer); timer = null; });
}

function start(m, wps) {
  mode = m; points = wps; idx = 0; active = true; goalSet = false;
  log('patrol', `Patrouille ${m.toUpperCase()} : ${wps.length} point(s)`);
}

function stop() {
  if (!active) return;
  active = false; goalSet = false;
  try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
  log('patrol', 'Patrouille arretee');
}

function scan() {
  if (mode === 'passif') return null;
  for (const e of Object.values(bot.entities)) {
    if (e.type !== 'player' || e.id === bot.entity.id) continue;
    if (bot.entity.position.distanceTo(e.position) > config.alertRadius) continue;
    if (mode === 'actif' && !lists.isSafe(e.username)) return e;
    if (mode === 'agressif' && !lists.isGod(e.username)) return e;
  }
  return null;
}

function tick() {
  if (!active || !bot.entity) return;
  if (combat.isBusy()) { goalSet = false; return; }

  const threat = scan();
  if (threat) { combat.start(threat, `patrouille ${mode}`); return; }

  if (!points.length) return;
  const wp = points[idx];
  const d = bot.entity.position.distanceTo({ x: wp.x, y: wp.y, z: wp.z });
  if (d < 3) { idx = (idx + 1) % points.length; goalSet = false; return; }
  if (!goalSet) {
    bot.pathfinder.setGoal(new goals.GoalNear(wp.x, wp.y, wp.z, 2));
    goalSet = true;
  }
}

module.exports = { init, start, stop, isActive: () => active, getMode: () => mode };
