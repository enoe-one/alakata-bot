/**
 * Commandes (chat, prefixe "!") reservees a la god liste.
 */
const config = require('../config');
const lists = require('./lists');
const combat = require('./combat');
const patrol = require('./patrol');
const protect = require('./protect');
const mining = require('./mining');
const { goals } = require('mineflayer-pathfinder');
const { log } = require('./log');

let bot;
const seen = new Map();

function init(b) {
  bot = b;
  bot.on('chat', (user, msg) => handle(user, msg));

  // Secours si un plugin de chat change le format des messages
  bot.on('messagestr', (str) => {
    const m = str.match(/([A-Za-z0-9_]{3,16})\s*[»:>›]\s*(\S.*)$/);
    if (m) handle(m[1], m[2]);
  });
}

function handle(user, msg) {
  if (!user || user === bot.username || !msg.startsWith(config.prefix)) return;
  const key = `${user}|${msg}`;
  const now = Date.now();
  if (now - (seen.get(key) || 0) < 500) return; // dedoublonnage chat / messagestr
  seen.set(key, now);
  if (!lists.isGod(user)) return;
  run(user, msg.slice(config.prefix.length).trim().split(/\s+/));
}

const PANEL = '__panel__';

function reply(user, text) {
  log('cmd', `[${user === PANEL ? 'panel' : user}] ${text}`);
  if (user === PANEL) return;
  const t = text.slice(0, 240);
  bot.chat(config.replyMode === 'whisper' ? `/msg ${user} ${t}` : t);
}

function run(user, args) {
  const cmd = (args[0] || '').toLowerCase();
  const a = args.slice(1);

  switch (cmd) {
    case 'tuer': {
      if (!a[0]) return reply(user, 'Usage : !tuer <pseudo>');
      if (lists.isGod(a[0])) return reply(user, `${a[0]} est dans la god liste.`);
      lists.addKill(a[0]);
      reply(user, `${a[0]} ajoute a la kill liste, traque en cours.`);
      break;
    }
    case 'pardon': {
      if (!a[0]) return reply(user, 'Usage : !pardon <pseudo>');
      lists.removeKill(a[0]);
      const t = combat.getTarget();
      if (t && t.username && t.username.toLowerCase() === a[0].toLowerCase()) combat.stop();
      reply(user, `${a[0]} retire de la kill liste.`);
      break;
    }
    case 'safe':
      if (!a[0]) return reply(user, 'Usage : !safe <pseudo>');
      lists.addSafe(a[0]); reply(user, `${a[0]} ajoute aux allies.`); break;
    case 'unsafe':
      if (!a[0]) return reply(user, 'Usage : !unsafe <pseudo>');
      lists.removeSafe(a[0]); reply(user, `${a[0]} retire des allies.`); break;

    case 'mine': {
      if (!a[0]) return reply(user, 'Usage : !mine <bloc> [quantite]');
      if (!bot.registry.blocksByName[a[0]]) return reply(user, `Bloc inconnu : ${a[0]}`);
      mining.mine(a[0], parseInt(a[1], 10) || 1);
      reply(user, `Minage de ${a[1] || 1}x ${a[0]} lance.`);
      break;
    }

    case 'patrouille': {
      const mode = (a[0] || '').toLowerCase();
      if (!['passif', 'actif', 'agressif'].includes(mode)) return reply(user, 'Usage : !patrouille <passif|actif|agressif> x y z [x y z ...]');
      const n = a.slice(1).map(Number);
      if (n.length < 3 || n.length % 3 !== 0 || n.some(Number.isNaN)) return reply(user, 'Coordonnees invalides (triplets x y z).');
      const wps = [];
      for (let i = 0; i < n.length; i += 3) wps.push({ x: n[i], y: n[i + 1], z: n[i + 2] });
      patrol.start(mode, wps);
      reply(user, `Patrouille ${mode} lancee (${wps.length} points).`);
      break;
    }
    case 'stoppatrouille': patrol.stop(); reply(user, 'Patrouille arretee.'); break;

    case 'protege': {
      const action = (a[1] || '').toLowerCase();
      if (!a[0] || !['start', 'stop'].includes(action)) return reply(user, 'Usage : !protege <pseudo> <start|stop>');
      if (action === 'start') { protect.start(a[0]); reply(user, `Protection de ${a[0]} activee.`); }
      else { protect.stop(); reply(user, 'Protection desactivee.'); }
      break;
    }

    case 'stop':
      combat.stop(); patrol.stop(); protect.stop(); mining.stop();
      reply(user, 'Tout est arrete.');
      break;

    case 'goto': {
      const n = a.map(Number);
      if (n.length !== 3 || n.some(Number.isNaN)) return reply(user, 'Usage : !goto x y z');
      patrol.stop();
      bot.pathfinder.setGoal(new goals.GoalNear(n[0], n[1], n[2], 1));
      reply(user, `En route vers ${n.join(' ')}.`);
      break;
    }
    case 'suis': {
      if (!a[0]) return reply(user, 'Usage : !suis <pseudo>');
      const e = Object.values(bot.entities).find((x) => x.type === 'player' && x.username.toLowerCase() === a[0].toLowerCase());
      if (!e) return reply(user, `Je ne vois pas ${a[0]}.`);
      patrol.stop();
      bot.pathfinder.setGoal(new goals.GoalFollow(e, 2), true);
      reply(user, `Je suis ${e.username}.`);
      break;
    }
    case 'viens': {
      const who = user === PANEL ? config.godList[0] : user;
      const e = Object.values(bot.entities).find((x) => x.type === 'player' && x.username === who);
      if (!e) return reply(user, 'Je ne te vois pas.');
      bot.pathfinder.setGoal(new goals.GoalNear(e.position.x, e.position.y, e.position.z, 2));
      reply(user, 'J\'arrive.');
      break;
    }

    case 'status': {
      const p = bot.entity.position; const t = combat.getTarget();
      reply(user, `PV ${bot.health.toFixed(0)}/20 | Faim ${bot.food}/20 | ${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)} | Cible: ${t ? (t.username || t.name) : 'aucune'} | Patrouille: ${patrol.isActive() ? patrol.getMode() : 'off'} | Protege: ${protect.getProtected() || 'off'}`);
      break;
    }
    case 'inventaire': {
      const items = bot.inventory.items().map((i) => `${i.name}x${i.count}`).join(', ');
      reply(user, items || 'Inventaire vide.');
      break;
    }
    case 'listes': {
      const l = lists.snapshot();
      reply(user, `God: ${l.godList.join(',') || '-'} | Safe: ${l.safeList.join(',') || '-'} | Kill: ${l.killList.join(',') || '-'}`);
      break;
    }
    case 'msg':
      if (a.length) bot.chat(a.join(' ')); break;
    case 'aide':
      reply(user, `Cmds (prefixe ${config.prefix}) : tuer pardon safe unsafe mine patrouille stoppatrouille protege goto suis stop viens status inventaire listes msg`);
      break;
    default: break;
  }
}

// Execute une commande depuis le panel web (ligne sans prefixe ou avec)
function exec(line) {
  const l = String(line || '').trim().replace(new RegExp('^' + config.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '');
  if (l) run(PANEL, l.split(/\s+/));
}

module.exports = { init, exec };
