/**
 * Suivi d'un joueur : a pied (GoalFollow dynamique), et en elytres quand il vole ou qu'il est trop loin.
 * Priorite au combat. Si le joueur n'est plus visible, on file vers sa derniere position connue.
 */
const { goals } = require('mineflayer-pathfinder');
const config = require('../config');
const elytra = require('./elytra');
const combat = require('./combat');
const { log } = require('./log');

let bot = null; let who = null; let timer = null; let walking = false; let flightCool = 0; let blockedUntil = 0;
let lastPos = null; let lastSeen = 0; let prev = null; let vel = { x: 0, y: 0, z: 0 }; let lostLogged = false; let gotoLast = false;

function init(b) { bot = b; who = null; walking = false; if (timer) clearInterval(timer); timer = setInterval(tick, 400); b.on('end', () => clearInterval(timer)); }

const findEntity = () => {
  if (!who || !bot) return null;
  const p = Object.values(bot.players).find((pl) => pl.username.toLowerCase() === who.toLowerCase());
  return p && p.entity ? p.entity : null;
};
// bit 7 du premier octet de metadonnees = vol en elytres (drapeaux communs des entites)
const isGliding = (e) => !!(e && e.metadata && typeof e.metadata[0] === 'number' && (e.metadata[0] & 0x80));

function start(name) {
  who = name; walking = false; lastPos = null; lastSeen = 0; prev = null; vel = { x: 0, y: 0, z: 0 }; lostLogged = false; gotoLast = false; flightCool = 0;
  log('follow', `Je suis ${name}`); tick();
}
function stop() {
  if (!who) return;
  log('follow', `Je ne suis plus ${who}`); who = null; walking = false;
  try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
  if (elytra.isActive()) elytra.stop();
}

function startFlight() {
  flightCool = Date.now() + 3000; walking = false; gotoLast = false;
  try { bot.pathfinder.setGoal(null); } catch { /* ignore */ }
  elytra.followRun(() => {
    const e = findEntity(); if (!e || !who) return null;
    return { pos: e.position, vel, flying: isGliding(e) };
  }, { reason: `Suivi de ${who}` }).then((r) => { flightCool = Date.now() + (r.ok ? 1500 : 10000); }).catch(() => {});
}

function tick() {
  if (!who || !bot || !bot.entity) return;
  if (combat.isBusy() || elytra.isActive()) { walking = false; return; }
  const now = Date.now(); const e = findEntity();
  if (e) {
    if (prev && now > prev.t) { const dt = (now - prev.t) / 50; vel = { x: vel.x * 0.5 + 0.5 * (e.position.x - prev.x) / dt, y: vel.y * 0.5 + 0.5 * (e.position.y - prev.y) / dt, z: vel.z * 0.5 + 0.5 * (e.position.z - prev.z) / dt }; }
    prev = { x: e.position.x, y: e.position.y, z: e.position.z, t: now };
    lastPos = e.position.clone(); lastSeen = now; lostLogged = false; gotoLast = false;
  }
  const canFly = config.useElytra !== false && elytra.canFly();
  if (!e) {                                                                // hors de vue : derniere position connue
    if (!lastPos) { if (!lostLogged) { lostLogged = true; log('follow', `${who} n'est pas visible`); } return; }
    const far = bot.entity.position.distanceTo(lastPos);
    if (far > 40 && canFly && now > flightCool) { flightCool = now + 8000; elytra.flyTo(lastPos, { stopDist: 6, reason: `Recherche de ${who}` }).catch(() => {}); return; }
    if (far > 4 && !gotoLast && now > blockedUntil) { gotoLast = true; walking = false; bot.pathfinder.setGoal(new goals.GoalNear(lastPos.x, lastPos.y, lastPos.z, 3)); }
    if (!lostLogged && now - lastSeen > 15000) { lostLogged = true; log('follow', `Je ne retrouve plus ${who} (derniere position connue atteinte)`); }
    return;
  }
  const d = bot.entity.position.distanceTo(e.position);
  const gliding = isGliding(e);
  if (canFly && now > flightCool && ((gliding && d > 12) || d > 70)) { startFlight(); return; }
  if (now < blockedUntil) return;
  if (d > 3.5 && (!walking || !bot.pathfinder.goal)) { bot.pathfinder.setGoal(new goals.GoalFollow(e, 3), true); walking = true; }
}

const onBlocked = () => { blockedUntil = Date.now() + 6000; walking = false; gotoLast = false; };
module.exports = { init, start, stop, isActive: () => !!who, getWho: () => who, onBlocked, _tick: tick };
