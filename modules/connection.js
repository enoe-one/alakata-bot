/**
 * Gestionnaire de connexion : connecter / deconnecter / reconnecter, reconnexion auto,
 * etat observable (offline | connecting | online | waiting | stopped).
 */
const mineflayer = require('mineflayer');
const { pathfinder, Movements } = require('mineflayer-pathfinder');
const config = require('../config');
const lists = require('./lists');
const gear = require('./gear');
const survival = require('./survival');
const combat = require('./combat');
const patrol = require('./patrol');
const protect = require('./protect');
const mining = require('./mining');
const elytra = require('./elytra');
const follow = require('./follow');
const unstick = require('./unstick');
const coach = require('./coach');
const inventory = require('./inventory');
const xp = require('./xp');
const kickguard = require('./kickguard');
const sparring = require('./sparring');
const commands = require('./commands');
const { chatText } = require('./util');
const { log, stats } = require('./log');

let bot = null;
let gen = 0;                 // identifie la tentative courante (ignore les evenements des anciens bots)
let state = 'offline';
let since = Date.now();
let attempts = 0;
let lastError = '';
let nextAt = 0;
let retryTimer = null; let watchdog = null;

const setState = (s) => { state = s; since = Date.now(); };
const getBot = () => bot;

function status() {
  return {
    state, since, attempts, lastError, nextAt,
    autoReconnect: config.autoReconnect !== false,
    host: config.host, port: config.port, version: config.version || 'auto', username: config.username,
    mcVersion: bot && bot.version ? bot.version : null,
  };
}

function buildMovements(b) {
  const m = new Movements(b);
  m.canDig = true; m.allowSprinting = true; m.allowParkour = true; m.allow1by1towers = true;
  m.scafoldingBlocks = ['cobblestone', 'dirt', 'netherrack', 'cobbled_deepslate', 'stone', 'oak_planks']
    .map((n) => b.registry.itemsByName[n]).filter(Boolean).map((i) => i.id); // (sic) nom exact dans mineflayer-pathfinder
  for (const n of ['lava', 'fire', 'soul_fire', 'magma_block', 'cactus', 'sweet_berry_bush', 'cobweb', 'wither_rose']) {
    const bl = b.registry.blocksByName[n]; if (bl) m.blocksToAvoid.add(bl.id);
  }
  return m;
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  if (config.autoReconnect === false) { nextAt = 0; setState('offline'); return; }
  const d = config.reconnectDelay || 8000;
  nextAt = Date.now() + d;
  setState('waiting');
  retryTimer = setTimeout(connect, d);
}

function create(my) {
  log('bot', `Connexion a ${config.host}:${config.port} (version ${config.version || 'auto'}) en tant que ${config.username}...`);
  const b = mineflayer.createBot({
    host: config.host, port: config.port, username: config.username, auth: config.auth,
    version: config.version || undefined, respawn: true, checkTimeoutInterval: 60000,
  });
  b.loadPlugin(pathfinder);
  b.once('inject_allowed', () => kickguard.protect(b));   // pas de rotation invalide, chat espace (look / chat n'existent qu'apres inject_allowed)

  b.once('spawn', () => {
    if (gen !== my) return;
    clearTimeout(watchdog);
    setState('online'); attempts = 0; lastError = ''; nextAt = 0;
    log('bot', `Connecte en tant que ${b.username} (MC ${b.version})`);
    b.pathfinder.setMovements(buildMovements(b));
    survival.init(b); elytra.init(b); combat.init(b); patrol.init(b); protect.init(b); mining.init(b); follow.init(b); unstick.init(b); unstick.setOnGiveUp(follow.onBlocked); sparring.init(b, { combat, coach }); inventory.init(b, { combat, elytra, mining }); xp.init(b, { combat, elytra }); coach.init(b, { combat, elytra }); commands.init(b);
    if (config.authme.enabled) {
      setTimeout(() => b.chat(`/login ${config.authme.password}`), 1500);
      setTimeout(() => b.chat(`/register ${config.authme.password} ${config.authme.password}`), 2500);
    }
    setTimeout(() => gear.equipArmor(b).then(() => gear.ensureTotem(b)), 3000);
  });

  // Autodefense : riposte si on frappe le bot (hors safe/god) ou si un mob hostile l'attaque
  b.on('entityHurt', (e) => {
    if (gen !== my || !b.entity || e.id !== b.entity.id || combat.isBusy()) return;
    const attacker = combat.findAttacker(b.entity);
    if (attacker) { if (!lists.isSafe(attacker.username)) combat.start(attacker, 'autodefense'); return; }
    const mob = combat.nearestHostile(5);
    if (mob) combat.start(mob, 'autodefense');
  });

  b.on('messagestr', (msg) => { if (gen === my && msg && msg.trim()) log('chat', msg.trim()); });
  b.on('death', () => { if (gen !== my) return; stats.deaths++; log('bot', 'Mort. Respawn automatique.'); combat.stop(); });
  b.on('kicked', (r) => { if (gen !== my) return; lastError = `Expulse : ${chatText(r)}`; log('bot', lastError); { const t = combat.getTarget(); const k = kickguard.onKick(chatText(r), { inCombat: combat.isBusy(), target: t ? (t.username || t.name) : null }); if (k.cat !== 'autre') log('bot', `Expulsion de type ${k.cat}${k.actions ? ' : prudence activee' : ''}`); } if (/player_command|entity_action|Failed to decode packet/i.test(lastError) && !elytra.isBroken()) elytra.markBroken('expulsion liee au paquet de vol en elytres'); });
  b.on('error', (e) => { if (gen !== my) return; lastError = e.code ? `${e.code} (${e.message})` : e.message; log('bot', `Erreur : ${lastError}`); });
  b.on('end', (r) => {
    if (gen !== my) return;
    clearTimeout(watchdog);
    log('bot', `Deconnecte (${r || 'inconnu'}).`);
    scheduleRetry();
  });
  return b;
}

function connect() {
  if (state === 'connecting' || state === 'online') return false;
  clearTimeout(retryTimer); nextAt = 0;
  attempts++; setState('connecting');
  const my = ++gen;
  bot = create(my);
  clearTimeout(watchdog);
  watchdog = setTimeout(() => {
    if (gen === my && state === 'connecting') { lastError = 'delai de connexion depasse (30 s)'; log('bot', lastError); try { bot.end('timeout'); } catch { /* ignore */ } }
  }, 30000);
  return true;
}

// Arrete tout : coupe la connexion et annule les tentatives (aucune reconnexion tant qu'on ne relance pas)
function disconnect() {
  clearTimeout(retryTimer); clearTimeout(watchdog); nextAt = 0;
  gen++;
  const b = bot;
  try { combat.stop(); patrol.stop(); protect.stop(); mining.stop(); elytra.stop(); } catch { /* bot deja parti */ }
  try { if (b) b.quit('Deconnexion demandee'); } catch { /* ignore */ }
  try { if (b) b.end(); } catch { /* ignore */ }
  setState('stopped');
  log('bot', 'Connexion arretee manuellement (aucune reconnexion automatique).');
  return true;
}

function reconnect() {
  disconnect();
  setTimeout(connect, 600);
  return true;
}

function setAutoReconnect(v) {
  config.autoReconnect = !!v;
  if (!v) { clearTimeout(retryTimer); nextAt = 0; if (state === 'waiting') setState('offline'); }
  else if (state === 'offline') scheduleRetry();
  log('bot', `Reconnexion automatique : ${v ? 'activee' : 'desactivee'}`);
}

module.exports = { getBot, status, connect, disconnect, reconnect, setAutoReconnect };
