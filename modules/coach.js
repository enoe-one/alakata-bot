/**
 * Coach : le bot mesure ce qui reussit et regle seul ses techniques.
 *  - Mesure : chaque tentative (parametre, valeur essayee, reussie ou non) est enregistree dans data/coach.json.
 *      stunDelay  : delai hache -> masse du stun slam (reussi si la masse touche)
 *      diveHeight : hauteur de piqué en elytres (reussi si le smash touche)
 *      wcDelay    : timing de la propulsion a la wind charge (reussi si le bot monte d'au moins 4 blocs)
 *      swapDist / freefallMs : echange d'armure en vol (distance du plastron avant le smash, duree de la chute libre) ; reussi si le smash touche
 *      smash      : taux de touche des smashs (statistique seulement)
 *  - Reglage : pour chaque parametre on choisit, parmi des valeurs candidates, celle au meilleur taux de reussite (lisse).
 *    En combat reel on exploite (5 % d'exploration, seulement une fois chaque valeur essayee 3 fois) ; en entrainement on explore.
 *  - Entrainement actif : !entraine propulsion | smash | elytra | stun <pseudo>  (le bot cherche seul ses cibles, avec garde-fous PV/faim).
 *  Entrainement permanent (trainForever) : quand le bot est libre (aucune mission, personne a proximite, PV/faim corrects, equipement en bon etat)
 *  il choisit lui-meme l'exercice dont il a le plus besoin (peu d'essais ou mauvais taux), sur des mobs hostiles uniquement, sans jamais
 *  descendre sous une reserve de wind charges / feux d'artifice et sans s'eloigner de plus de trainRadius blocs de son point de depart.
 *  Il n'attaque jamais un joueur de sa propre initiative : seuls les entrainements demandes avec un pseudo ciblent un joueur.
 *  Desactivable : reglages autoTune et trainForever.
 */
const path = require('path');
const config = require('../config');
const { writeJsonAtomic } = require('./util');
const { log } = require('./log');
const fs = require('fs');
const { goals } = require('mineflayer-pathfinder');

const TUNABLES = { stunDelay: [60, 100, 150, 220], diveHeight: [25, 35, 50, 65], wcDelay: [60, 100, 140, 200], swapDist: [8, 12, 16, 22], freefallMs: [100, 200, 300, 450] };
const MIN_SAMPLES = 3;
let FILE = path.join(config.dataDir || path.join(__dirname, '..', 'data'), 'coach.json');
let data = { stats: {}, sessions: 0 };
let lastAutoEnd = 0; let lastActivity = 0; let home = null; let lastSummary = Date.now(); let autoTimer = null; let warnedGear = false;
let bot = null; let hooks = null; let timer = null; let session = null; let busy = false; let warned = false; let saveT = null;

function load() { try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (d && d.stats) data = d; } catch { /* premier lancement */ } }
function flush() { clearTimeout(saveT); saveT = null; try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); writeJsonAtomic(FILE, data); } catch (e) { console.error('[COACH] sauvegarde impossible :', e.message); } }
const later = () => { if (!saveT) saveT = setTimeout(flush, 3000); };

const stat = (param, v) => { const p = data.stats[param] || (data.stats[param] = {}); return p[v] || (p[v] = { n: 0, ok: 0 }); };
const score = (s) => (s.ok + 1) / (s.n + 2);                       // taux de reussite lisse (Laplace)

function pick(param, fallback) {
  const cands = TUNABLES[param];
  if (config.autoTune === false || !cands) return fallback;
  const untried = cands.filter((v) => stat(param, v).n < MIN_SAMPLES);
  const tried = cands.filter((v) => stat(param, v).n >= MIN_SAMPLES);
  if (session && untried.length && Math.random() < 0.7) return untried[Math.floor(Math.random() * untried.length)];   // entrainement : on teste d'abord tout
  if (!tried.length) return fallback;
  if (Math.random() < (session ? 0.4 : 0.05)) return cands[Math.floor(Math.random() * cands.length)];
  return tried.reduce((b, v) => (score(stat(param, v)) > score(stat(param, b)) ? v : b));
}
function report(param, value, ok) { const s = stat(param, value); s.n++; if (ok) s.ok++; if (session) session.results++; later(); }

function best(param) {
  const t = data.stats[param] || {}; let b = null;
  for (const [v, s] of Object.entries(t)) if (s.n >= MIN_SAMPLES && (!b || score(s) > b.score)) b = { value: Number(v) || v, score: score(s), n: s.n, rate: Math.round((s.ok / s.n) * 100) };
  return b;
}
function summary() {
  const out = { autoTune: config.autoTune !== false, training: session ? { kind: session.kind, partner: session.partner, secondsLeft: Math.max(0, Math.round((session.until - Date.now()) / 1000)), attempts: session.attempts } : null, params: {} };
  for (const [param, vals] of Object.entries(data.stats)) {
    out.params[param] = { best: best(param), table: Object.entries(vals).map(([v, s]) => ({ value: v, n: s.n, rate: s.n ? Math.round((s.ok / s.n) * 100) : 0 })) };
  }
  return out;
}
function describe() {
  const s = summary(); const lines = [];
  for (const [p, d] of Object.entries(s.params)) lines.push(`${p}: ${d.best ? `${d.best.value} (${d.best.rate} % sur ${d.best.n})` : 'pas assez d\'essais'}`);
  return lines.length ? lines.join(' | ') : 'aucune donnee pour l\'instant';
}
function reset() { data = { stats: {}, sessions: 0 }; flush(); }

const count = (name) => bot.inventory.items().filter((i) => i.name === name).reduce((n, i) => n + i.count, 0);
const hasMace = () => count('mace') > 0 || (bot.heldItem && bot.heldItem.name === 'mace');
// ---------------- prerequis et diagnostic ----------------
function openSky() {
  const p = bot.entity.position.floored();
  for (let y = 2; y <= 12; y++) { const b = bot.blockAt(p.offset(0, y, 0)); if (b && b.boundingBox === 'block') return false; }
  return true;
}
// Ce qui manque pour l'exercice : { blocking: [...], warnings: [...] }
function diagnose(kind, partner) {
  const blocking = []; const warnings = [];
  const mace = hasMace(); const ely = count('elytra') > 0 || !!(bot.inventory.slots[6] && bot.inventory.slots[6].name === 'elytra');
  if (kind === 'propulsion') { if (!mace) blocking.push('une masse'); if (count('wind_charge') < 1) blocking.push('des wind charges'); }
  if (kind === 'elytra') {
    if (!mace) blocking.push('une masse (le piqué sert à smasher)'); if (!ely) blocking.push('des élytres'); if (count('firework_rocket') < 1) blocking.push("des feux d'artifice");
    if (config.elytraMace === false) blocking.push('le réglage « Combo élytres + masse » (désactivé)');
    if (hooks && hooks.elytra && hooks.elytra.isBroken && hooks.elytra.isBroken()) blocking.push("les élytres, désactivées après une expulsion (redémarre le bot)");
    if (!openSky()) warnings.push('le ciel est bouché au-dessus de moi (il faut de la place pour décoller)');
    const plate = bot.inventory.items().some((i) => /_chestplate$/.test(i.name)) || !!(bot.inventory.slots[6] && /_chestplate$/.test(bot.inventory.slots[6].name));
    if (config.elytraSwap !== false && !plate) warnings.push("pas de plastron : l'échange d'armure en vol (plastron / élytres) sera désactivé");
  }
  if (kind === 'smash' && !mace) warnings.push('pas de masse : ce sera du combat normal, rien à apprendre pour le smash');
  if (kind === 'smash' && mace && count('wind_charge') < 1 && !(ely && count('firework_rocket') > 0)) warnings.push('sans wind charge ni élytres + feux, la masse ne frappe pas fort');
  if (kind === 'stun') { if (!partner) blocking.push('un partenaire (!entraine stun <pseudo>)'); if (!mace) blocking.push('une masse'); if (!['netherite', 'diamond', 'iron', 'stone', 'golden', 'wooden'].some((m) => count(`${m}_axe`) > 0)) blocking.push('une hache'); }
  return { blocking, warnings };
}
let lastHint = 0;
const hint = (msg) => { if (Date.now() - lastHint > 20000) { lastHint = Date.now(); log('coach', msg); } };

// ---------------- entrainement actif ----------------
const KINDS = ['propulsion', 'smash', 'elytra', 'stun'];
function startTraining(kind, opts = {}) {
  if (session && session.auto && !opts.auto) stopTraining('entrainement demande');                 // une demande manuelle prend la place de l'automatique
  if (session) return { ok: false, msg: `Un entrainement ${session.kind} est deja en cours (!entraine stop)` };
  if (!KINDS.includes(kind)) return { ok: false, msg: `Types : ${KINDS.join(', ')}` };
  const dg = diagnose(kind, opts.partner);
  if (!opts.auto && dg.blocking.length) return { ok: false, msg: `Entrainement ${kind} impossible : il me manque ${dg.blocking.join(', ')}.` };
  const minutes = Math.min(30, Math.max(0.5, opts.minutes || 5));
  session = { kind, partner: opts.partner || null, until: Date.now() + minutes * 60000, attempts: 0, results: 0, auto: !!opts.auto, max: opts.max || 0 }; data.sessions++; warned = false; busy = false;
  if (hooks && hooks.combat && hooks.combat.setForce) hooks.combat.setForce(kind === 'elytra' ? 'elytra' : null);
  if (!session.auto) log('coach', `Entrainement ${kind}${session.partner ? ` avec ${session.partner}` : ''} pendant ${minutes} min`);
  return { ok: true, msg: `Entrainement ${kind} lance pour ${minutes} min.${dg.warnings.length ? ` Attention : ${dg.warnings.join(' ; ')}.` : ''}` };
}
function stopTraining(why = 'arret demande') {
  if (!session) return false;
  if (!session.auto || session.attempts > 0) log('coach', `Entrainement ${session.auto ? 'automatique ' : ''}${session.kind} termine (${why}) : ${session.attempts} tentatives, ${session.results} mesures.${session.auto ? '' : ` ${describe()}`}`);
  if (session.auto) lastAutoEnd = Date.now();
  if (hooks && hooks.combat && hooks.combat.setForce) hooks.combat.setForce(null);
  session = null; flush(); if (hooks && hooks.combat && hooks.combat.isBusy()) hooks.combat.stop();
  return true;
}
const partnerEntity = (name) => { const p = Object.values(bot.players || {}).find((x) => x.username.toLowerCase() === String(name).toLowerCase()); return p && p.entity ? p.entity : null; };

async function tick() {
  if (!session || !bot || !bot.entity || busy) return;
  const { combat, elytra } = hooks;
  if (Date.now() > session.until) { stopTraining('temps ecoule'); return; }
  if (home && bot.entity.position.distanceTo(home) > (config.trainRadius || 64) * 1.3) { stopTraining('trop loin du point de depart'); return; }
  if (bot.health < 14 || bot.food < 14) { hint(`Entrainement en pause : PV ${Math.round(bot.health)} / faim ${bot.food} (il faut 14 minimum)`); return; }   // on se soigne / mange d'abord
  if (combat.isBusy() || elytra.isActive()) return;
  const reserve = config.trainReserve == null ? 3 : config.trainReserve;
  if (session.max && session.attempts >= session.max) { stopTraining('serie terminee'); return; }
  if ((session.kind === 'propulsion' && count('wind_charge') <= reserve) || (session.kind === 'elytra' && count('firework_rocket') <= reserve)) { stopTraining('reserve atteinte'); return; }
  if (session.kind === 'propulsion') {
    busy = true; session.attempts++;
    try { const ok = await combat.trainLaunch(); if (!ok) stopTraining('il me faut une masse et des wind charges'); } finally { busy = false; }
    return;
  }
  const tgt = session.partner ? partnerEntity(session.partner) : combat.nearestHostile(40);
  if (!tgt && session.auto) { stopTraining('plus de cible'); return; }
  if (!tgt) { if (!warned) { warned = true; log('coach', session.partner ? `${session.partner} n'est pas a portee` : 'Aucun mob hostile a portee : approche-moi un mob ou lance !entraine avec un pseudo partenaire'); } return; }
  warned = false; combat.resetCooldowns(); session.attempts++;
  combat.start(tgt, `entrainement ${session.kind}`);
}

// ---------------- entrainement permanent ----------------
function armorHealthy() {                                  // casque, plastron, jambieres, bottes : on ne s'entraine pas avec un equipement presque casse
  for (let slot = 5; slot <= 8; slot++) {
    const it = bot.inventory.slots[slot]; if (!it) continue;
    const d = bot.registry.items[it.type]; const max = d && d.maxDurability;
    if (max && (max - (it.durabilityUsed || 0)) / max < 0.25) return false;
  }
  return true;
}
function need(param) {                                     // besoin d'entrainement : peu d'essais ou mauvais taux de reussite
  let n = 0; let ok = 0; for (const s of Object.values(data.stats[param] || {})) { n += s.n; ok += s.ok; }
  return 1 / (1 + n) + (n ? (1 - ok / n) * 0.5 : 0.5);
}
function otherPlayerNear(r) {
  return Object.values(bot.players || {}).some((p) => p.entity && p.username !== bot.username && bot.entity.position.distanceTo(p.entity.position) < r);
}
// Exercice a faire maintenant, ou null (le bot n'est pas libre / pas en forme / rien a travailler)
function plan() {
  if (!bot || !bot.entity || !hooks || session || config.trainForever === false) return null;
  const { combat, elytra, mining, patrol, protect, follow } = hooks;
  if (combat.isBusy() || elytra.isActive() || mining.isActive() || patrol.isActive() || protect.isActive() || follow.isActive()) return null;
  if (Date.now() - lastActivity < 30000 || Date.now() - lastAutoEnd < 90000) return null;   // commande recente, ou exercice automatique tout juste fini
  if (bot.health < 16 || bot.food < 16 || otherPlayerNear(16)) return null;
  if (!armorHealthy()) { if (!warnedGear) { warnedGear = true; log('coach', 'Entrainement en pause : armure trop abimee (< 25 %)'); } return null; }
  warnedGear = false;
  const reserve = config.trainReserve == null ? 3 : config.trainReserve;           // jamais sous cette reserve : elle reste pour les vrais combats
  const mace = hasMace(); const mob = combat.nearestHostile(40); const opts = [];
  if (mace && count('wind_charge') > reserve && bot.entity.onGround) opts.push({ kind: 'propulsion', score: need('wcDelay') });
  if (mob && mace && (count('elytra') > 0 || (bot.inventory.slots[6] && bot.inventory.slots[6].name === 'elytra')) && count('firework_rocket') > reserve) opts.push({ kind: 'elytra', score: need('diveHeight') });
  if (mob) opts.push({ kind: 'smash', score: need('smash') * (mace ? 1 : 0.3) });
  opts.sort((x, y) => y.score - x.score);
  return opts[0] || null;
}
function autopilot() {
  if (!bot || !bot.entity || !hooks || session || config.trainForever === false) return;
  if (!home) home = bot.entity.position.clone();
  const radius = config.trainRadius || 64;
  const { combat, elytra, mining, patrol, protect, follow } = hooks;
  const idle = !(combat.isBusy() || elytra.isActive() || mining.isActive() || patrol.isActive() || protect.isActive() || follow.isActive()) && Date.now() - lastActivity > 30000;
  if (idle && bot.entity.position.distanceTo(home) > radius && !bot.pathfinder.goal) { bot.pathfinder.setGoal(new goals.GoalNear(home.x, home.y, home.z, 6)); return; }   // trop loin : retour
  const p = plan(); if (!p) return;
  startTraining(p.kind, { minutes: 1, auto: true, max: p.kind === 'propulsion' ? 3 : (p.kind === 'elytra' ? 2 : 0) });
  if (Date.now() - lastSummary > 600000) { lastSummary = Date.now(); log('coach', `Bilan : ${describe()}`); }
}
// Appele a chaque commande recue : un entrainement automatique cede la place, le pilote attend 30 s
function touch() { lastActivity = Date.now(); if (session && session.auto) stopTraining('commande recue'); }

function init(b, h) {
  bot = b; hooks = h; busy = false; load();
  if (timer) clearInterval(timer);
  timer = setInterval(() => { tick().catch(() => {}); }, 2000);
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = setInterval(() => { try { autopilot(); } catch { /* ignore */ } }, 5000);
  home = null; lastActivity = Date.now();
  b.on('end', () => { clearInterval(timer); clearInterval(autoTimer); flush(); });
}

module.exports = { diagnose, touch, plan, _autopilot: autopilot, _setHome: (p) => { home = p; }, _setIdle: () => { lastActivity = 0; }, init, pick, report, best, summary, describe, reset, startTraining, stopTraining, isTraining: () => !!session, TUNABLES,
  _setFile: (f) => { FILE = f; data = { stats: {}, sessions: 0 }; }, _flush: flush, _tick: tick };
