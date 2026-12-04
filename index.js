/**
 * ASTA-BOT - point d'entree
 */
const mineflayer = require('mineflayer');
const { pathfinder, Movements } = require('mineflayer-pathfinder');
const config = require('./config');
const lists = require('./modules/lists');
const gear = require('./modules/gear');
const survival = require('./modules/survival');
const combat = require('./modules/combat');
const patrol = require('./modules/patrol');
const protect = require('./modules/protect');
const mining = require('./modules/mining');
const commands = require('./modules/commands');
const web = require('./web/server');
const { log, stats } = require('./modules/log');

let bot = null;
let reconnectTimer = null;

function buildMovements(b) {
  const m = new Movements(b);
  m.canDig = true;                 // peut creer un passage (pioche auto)
  m.allowSprinting = true;
  m.allowParkour = true;
  m.allow1by1towers = true;        // peut monter en posant des blocs
  const scaffold = ['cobblestone', 'dirt', 'netherrack', 'cobbled_deepslate', 'stone', 'oak_planks']
    .map((n) => b.registry.itemsByName[n]).filter(Boolean).map((i) => i.id);
  m.scafoldingBlocks = scaffold;   // (sic) nom exact dans mineflayer-pathfinder
  for (const n of ['lava', 'fire', 'soul_fire', 'magma_block', 'cactus', 'sweet_berry_bush', 'cobweb', 'wither_rose']) {
    const bl = b.registry.blocksByName[n];
    if (bl) m.blocksToAvoid.add(bl.id);
  }
  return m;
}

function createBot() {
  log('bot', `Connexion a ${config.host}:${config.port} (version ${config.version || 'auto'})...`);
  bot = mineflayer.createBot({
    host: config.host,
    port: config.port,
    username: config.username,
    auth: config.auth,
    version: config.version || undefined,
    respawn: true,
    checkTimeoutInterval: 60000,
  });
  bot.loadPlugin(pathfinder);

  bot.once('spawn', () => {
    log('bot', `Connecte en tant que ${bot.username} (MC ${bot.version})`);
    bot.pathfinder.setMovements(buildMovements(bot));

    survival.init(bot);
    combat.init(bot);
    patrol.init(bot);
    protect.init(bot);
    mining.init(bot);
    commands.init(bot);

    if (config.authme.enabled) {
      setTimeout(() => bot.chat(`/login ${config.authme.password}`), 1500);
      setTimeout(() => bot.chat(`/register ${config.authme.password} ${config.authme.password}`), 2500);
    }
    setTimeout(() => gear.equipArmor(bot).then(() => gear.ensureTotem(bot)), 3000);
  });

  // Autodefense : si on frappe le bot (joueur hors safe/god, ou mob hostile), il riposte
  bot.on('entityHurt', (e) => {
    if (!bot.entity || e.id !== bot.entity.id || combat.isBusy()) return;
    const attacker = combat.findAttacker(bot.entity);
    if (attacker) {
      if (!lists.isSafe(attacker.username)) combat.start(attacker, 'autodefense');
      return;
    }
    const mob = combat.nearestHostile(5);
    if (mob) combat.start(mob, 'autodefense');
  });

  bot.on('messagestr', (msg) => { if (msg && msg.trim()) log('chat', msg.trim()); });
  bot.on('death', () => { stats.deaths++; log('bot', 'Mort. Respawn automatique.'); combat.stop(); });
  bot.on('kicked', (r) => log('bot', `Expulse : ${typeof r === 'string' ? r : JSON.stringify(r)}`));
  bot.on('error', (e) => log('bot', `Erreur : ${e.message}`));
  bot.on('end', (r) => {
    log('bot', `Deconnecte (${r || 'inconnu'}). Reconnexion dans 8s...`);
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => { reconnectTimer = null; createBot(); }, 8000);
  });
}

process.on('uncaughtException', (e) => log('bot', `Exception non geree : ${e.message}`));
process.on('unhandledRejection', (e) => log('bot', `Promesse rejetee : ${e && e.message ? e.message : e}`));

web.start(() => bot);
createBot();
