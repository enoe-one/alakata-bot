/**
 * Garde anti-expulsion.
 *  - Protections permanentes (protect) : jamais de rotation NaN / hors limites (paquet invalide = expulsion), chat espace d'au moins 1,1 s.
 *  - Journal des expulsions (data/kicks.json) classees : protocole, vol, anticheat, spam, timeout, autre.
 *  - Prudence progressive : une expulsion de type anti-cheat / vol pendant (ou juste apres) un combat desactive des options agressives,
 *    palier par palier (aura + portee -> W-tap + garde de distance -> combo elytres + enchainement). Retour a zero apres 30 min sans incident.
 *    Les reglages modifies sont ecrits dans les reglages (visibles dans le panel) : a toi de les reactiver une fois le bot exempte de l'anti-cheat.
 */
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { writeJsonAtomic } = require('./util');
const { log } = require('./log');

let FILE = path.join(config.dataDir || path.join(__dirname, '..', 'data'), 'kicks.json');
let data = { kicks: [], ladder: 0, lastLadder: 0 };
try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (d && Array.isArray(d.kicks)) data = d; } catch { /* premier lancement */ }
const save = () => { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); writeJsonAtomic(FILE, data); } catch { /* ignore */ } };

const CATS = [
  ['protocole', /decode|encode|invalid .*packet|malformed|netty|player_command|entity_action/i],
  ['vol', /flying is not enabled|floating/i],
  ['spam', /spam|too fast|too many|rate.?limit/i],
  ['timeout', /timed out|keep.?alive/i],
  ['anticheat', /cheat|hack|kill.?aura|reach|speed|illegal|unfair|exploit|grim|nocheat|vulcan|matrix|spartan|aac|suspicious|auto.?click|bad.?packets|invalid (move|player|position)/i],
];
const classify = (text) => { const t = String(text || ''); const c = CATS.find(([, re]) => re.test(t)); return c ? c[0] : 'autre'; };

const LADDER = [
  () => ({ aura: false, attackRange: Math.min(config.attackRange || 3, 3) }),
  () => ({ kite: false, wtap: false }),
  () => ({ elytraMace: false, chainSmash: false }),
];
function mitigate() {
  const now = Date.now(); if (now - data.lastLadder > 30 * 60000) data.ladder = 0;
  if (data.ladder >= LADDER.length) return null;
  const patch = LADDER[data.ladder](); data.ladder++; data.lastLadder = now;
  const { applied } = require('./settings').update(patch);
  log('bot', `Prudence niveau ${data.ladder}/${LADDER.length} apres expulsion : ${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(', ')} (reactivable dans le panel)`);
  return applied;
}

// ctx : { inCombat, target }
function onKick(reason, ctx = {}) {
  const text = String(reason || ''); const cat = classify(text);
  data.kicks.push({ t: Date.now(), cat, reason: text.slice(0, 160), inCombat: !!ctx.inCombat, target: ctx.target || null });
  data.kicks = data.kicks.slice(-30);
  let actions = null;
  if (config.kickGuard !== false && ctx.inCombat && (cat === 'anticheat' || cat === 'vol')) actions = mitigate();
  save(); return { cat, actions };
}

function summary() {
  const counts = {}; for (const k of data.kicks) counts[k.cat] = (counts[k.cat] || 0) + 1;
  return { counts, ladder: data.ladder, last: data.kicks.slice(-5).reverse().map((k) => ({ t: k.t, cat: k.cat, inCombat: k.inCombat, reason: k.reason })) };
}
function describe() {
  const s = summary(); if (!data.kicks.length) return 'Aucune expulsion enregistree.';
  const advice = { protocole: 'paquet refuse par le serveur (versions mineflayer / ViaVersion)', vol: 'mets allow-flight=true dans server.properties', anticheat: "exempte le bot de l'anti-cheat", spam: 'trop de messages', timeout: 'serveur ou bot surcharge' };
  const top = Object.entries(s.counts).sort((a, b) => b[1] - a[1])[0][0];
  return `${data.kicks.length} expulsion(s) : ${Object.entries(s.counts).map(([k, n]) => `${k} ${n}`).join(', ')}. Derniere : ${s.last[0].cat}${s.last[0].inCombat ? ' (en combat)' : ''}. Conseil (${top}) : ${advice[top] || 'voir le log'}. Prudence : ${data.ladder}/${LADDER.length}.`;
}

// Protections permanentes du bot
function protect(bot) {
  if (!bot || bot.__kickguard || typeof bot.look !== 'function' || typeof bot.chat !== 'function') return false;
  bot.__kickguard = true;
  const origLook = bot.look.bind(bot);
  bot.look = (yaw, pitch, force) => (Number.isFinite(yaw) && Number.isFinite(pitch)
    ? origLook(yaw, Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch)), force) : Promise.resolve());
  if (bot.lookAt) { const origAt = bot.lookAt.bind(bot); bot.lookAt = (p, force) => (p && Number.isFinite(p.x + p.y + p.z) ? origAt(p, force) : Promise.resolve()); }
  const origChat = bot.chat.bind(bot); const queue = []; let last = 0; let timer = null;
  const pump = () => {
    if (timer || !queue.length) return;
    const wait = Math.max(0, 1100 - (Date.now() - last));
    timer = setTimeout(() => { timer = null; last = Date.now(); const m = queue.shift(); try { origChat(m); } catch { /* ignore */ } pump(); }, wait);
  };
  bot.chat = (m) => { if (queue.length >= 8) queue.shift(); queue.push(m); pump(); };
}

module.exports = { classify, onKick, summary, describe, protect, LADDER_SIZE: LADDER.length,
  _reset: (f) => { if (f) FILE = f; data = { kicks: [], ladder: 0, lastLadder: 0 }; } };
