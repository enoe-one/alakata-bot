/**
 * Protection : escorte un joueur, riposte contre qui le frappe
 * (sauf god liste, et seulement si pas trop loin), attaque les mobs hostiles proches.
 */
const { goals } = require('mineflayer-pathfinder');
const config = require('../config');
const lists = require('./lists');
const combat = require('./combat');
const { isHostileMob } = require('./util');
const { log } = require('./log');

let bot; let timer = null;
let who = null; let following = false;

function init(b) {
  bot = b;
  if (timer) clearInterval(timer);
  timer = setInterval(tick, 300);

  bot.on('entityHurt', (e) => {
    if (!who || e.type !== 'player' || e.username !== who) return;
    const attacker = combat.findAttacker(e);
    if (!attacker || attacker.username === who || lists.isGod(attacker.username)) return;
    if (bot.entity.position.distanceTo(e.position) > config.protectLeash) {
      log('protect', `${attacker.username} frappe ${who} mais je suis trop loin`);
      return;
    }
    log('protect', `${attacker.username} attaque ${who} : intervention`);
    combat.start(attacker, 'protection');
  });
  bot.on('end', () => { clearInterval(timer); timer = null; });
}

function start(name) {
  who = name; following = false;
  log('protect', `Protection de ${name} activee`);
}

function stop() {
  if (!who) return;
  log('protect', `Protection de ${who} desactivee`);
  who = null; following = false;
  try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
}

const playerEntity = () => (who ? Object.values(bot.entities).find((e) => e.type === 'player' && e.username === who) : null);

function tick() {
  if (!who || !bot.entity) return;
  const p = playerEntity();
  if (!p) return;
  const d = bot.entity.position.distanceTo(p.position);

  // Laisse : on abandonne un combat de protection si on s'eloigne trop
  if (combat.isBusy()) {
    if (combat.getReason() === 'protection' && d > config.protectLeash) {
      log('protect', 'Trop loin du protege : retour');
      combat.stop();
    }
    following = false;
    return;
  }

  // Mobs hostiles pres du protege
  for (const e of Object.values(bot.entities)) {
    if (!isHostileMob(e)) continue;
    if (p.position.distanceTo(e.position) < config.protectMobRadius) {
      combat.start(e, 'protection');
      return;
    }
  }

  // Suivi du protege
  if (d > config.protectFollowDistance && !following) {
    bot.pathfinder.setGoal(new goals.GoalFollow(p, 2), true);
    following = true;
  }
}

module.exports = { init, start, stop, isActive: () => !!who, getProtected: () => who };
