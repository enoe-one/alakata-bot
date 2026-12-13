/**
 * Sparring (!training <pseudo>) : combat d'entrainement contre un joueur consentant, MEME un god (le combat refuse d'habitude de cibler un god).
 * Arret immediat quand :
 *   - le joueur fait sauter un totem (paquet entity_status 35 sur son entite) ;
 *   - le joueur (ou un god) ecrit !stop / !sotp / !arret dans le chat ;
 * et, par securite : mon propre totem saute, mes PV passent a 6 ou moins, le joueur meurt, il reste introuvable 15 s, ou le temps est ecoule.
 */
const { log } = require('./log');

let bot = null; let hooks = null; let timer = null; let session = null;
const STOP_RE = /^(stop|sotp|arr[eê]te?|arret)(?![a-z])/i;

const findPlayer = (name) => { const p = Object.values(bot.players || {}).find((x) => x.username.toLowerCase() === String(name).toLowerCase()); return p || null; };
const partnerEntity = () => { const p = session && findPlayer(session.name); return p && p.entity ? p.entity : null; };

function start(name, minutes = 10) {
  if (!name) return { ok: false, msg: 'Usage : !training <pseudo> [minutes] | !training stop' };
  const p = findPlayer(name);
  if (!p) return { ok: false, msg: `${name} n'est pas connecte.` };
  if (p.username.toLowerCase() === String(bot.username).toLowerCase()) return { ok: false, msg: 'Je ne peux pas m\'entrainer contre moi-meme.' };
  if (bot.health < 14) return { ok: false, msg: `Je ne suis pas en forme (${Math.round(bot.health)} PV) : il me faut au moins 14 PV.` };
  if (session) stop('nouveau sparring', true);
  if (hooks.coach) hooks.coach.stopTraining('sparring');
  if (hooks.combat.isBusy()) hooks.combat.stop();
  const m = Math.min(60, Math.max(1, minutes || 10));
  session = { name: p.username, startedAt: Date.now(), until: Date.now() + m * 60000, startHp: bot.health, hitsOn: 0, hitsTaken: 0, lostAt: 0 };
  log('sparring', `Sparring contre ${p.username} pendant ${m} min. Arret : totem de ${p.username}, !stop dans le chat, ou mes PV <= 6.`);
  tick();
  return { ok: true, msg: `Sparring contre ${p.username} pendant ${m} min. Il s'arrete au premier totem de ${p.username} ou sur !stop.` };
}

function stop(reason = 'arret demande', silentCombat = false) {
  if (!session) return false;
  const s = session; session = null;
  log('sparring', `Sparring termine (${reason}) : ${Math.round((Date.now() - s.startedAt) / 1000)} s, ${s.hitsOn} coup(s) sur ${s.name}, ${s.hitsTaken} coup(s) recu(s), PV ${Math.round(s.startHp)} -> ${Math.round(bot.health)}`);
  if (!silentCombat && hooks.combat.isBusy()) hooks.combat.stop();
  return true;
}

function onStatus(p) {                                                 // 35 = animation du totem d'immortalite
  if (!session || !p || p.entityStatus !== 35) return;
  const e = partnerEntity();
  if (e && p.entityId === e.id) stop(`${session.name} a fait sauter un totem`);
  else if (bot.entity && p.entityId === bot.entity.id) stop('mon totem a saute');
}

function tick() {
  if (!session || !bot || !bot.entity) return;
  const now = Date.now();
  if (now > session.until) { stop('temps ecoule'); return; }
  if (bot.health <= 6) { stop('mes PV sont trop bas'); return; }
  const e = partnerEntity();
  if (!e) { if (!session.lostAt) session.lostAt = now; if (now - session.lostAt > 15000) stop(`${session.name} est introuvable`); return; }
  session.lostAt = 0;
  if (!hooks.combat.isBusy()) hooks.combat.start(e, 'sparring', { allowGod: true });
}

function init(b, h) {
  bot = b; hooks = h; session = null; if (timer) clearInterval(timer);
  timer = setInterval(tick, 1000);
  if (b._client && b._client.on) b._client.on('entity_status', onStatus);
  b.on('entityHurt', (e) => { if (!session || !e) return; const pe = partnerEntity(); if (pe && e.id === pe.id) session.hitsOn++; else if (b.entity && e.id === b.entity.id) session.hitsTaken++; });
  b.on('entityDead', (e) => { const pe = session && partnerEntity(); if (pe && e && e.id === pe.id) stop(`${session.name} est mort`); });
  b.on('end', () => { clearInterval(timer); session = null; });
}

module.exports = { init, start, stop, isActive: () => !!session, isPartner: (u) => !!session && String(u).toLowerCase() === session.name.toLowerCase(),
  isStopMessage: (msg) => STOP_RE.test(String(msg || '')), status: () => (session ? { name: session.name, secondsLeft: Math.max(0, Math.round((session.until - Date.now()) / 1000)), hitsOn: session.hitsOn, hitsTaken: session.hitsTaken } : null), _tick: tick, _onStatus: onStatus };
