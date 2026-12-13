/**
 * Commandes (chat, prefixe "!") reservees a la god liste.
 */
const config = require('../config');
const lists = require('./lists');
const combat = require('./combat');
const patrol = require('./patrol');
const protect = require('./protect');
const mining = require('./mining');
const elytra = require('./elytra');
const follow = require('./follow');
const coach = require('./coach');
const inventory = require('./inventory');
const xp = require('./xp');
const kickguard = require('./kickguard');
const sparring = require('./sparring');
const settings = require('./settings');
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
  // Le partenaire de sparring (meme sans etre god) arrete le combat avec !stop / !sotp / !arret
  if (sparring.isActive() && sparring.isPartner(user) && sparring.isStopMessage(msg.slice(config.prefix.length).trim())) { sparring.stop(`${user} a demande l'arret`); return; }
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
  if (!['entraine', 'coach', 'status', 'inventaire', 'listes', 'aide', 'help', 'kicks', 'range', 'organise'].includes(cmd)) coach.touch();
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
      const targets = mining.resolveTargets(bot, a[0]);
      if (!targets.length) return reply(user, `Bloc inconnu : ${a[0]} (essaie diamant, fer, charbon, bois, ou un nom comme diamond_ore)`);
      follow.stop();
      mining.mine(a[0], /^(tout|all|max)$/i.test(a[1] || '') ? 9999 : (parseInt(a[1], 10) || 1));
      reply(user, `Minage de ${a[1] || 1}x ${targets[0]}${targets.length > 1 ? ' (+ variantes)' : ''} lance.`);
      break;
    }

    case 'patrouille': {
      const mode = (a[0] || '').toLowerCase();
      if (!['passif', 'actif', 'agressif'].includes(mode)) return reply(user, 'Usage : !patrouille <passif|actif|agressif> x y z [x y z ...]');
      const n = a.slice(1).map(Number);
      if (n.length < 3 || n.length % 3 !== 0 || n.some(Number.isNaN)) return reply(user, 'Coordonnees invalides (triplets x y z).');
      const wps = [];
      for (let i = 0; i < n.length; i += 3) wps.push({ x: n[i], y: n[i + 1], z: n[i + 2] });
      follow.stop(); patrol.start(mode, wps);
      reply(user, `Patrouille ${mode} lancee (${wps.length} points).`);
      break;
    }
    case 'stoppatrouille': patrol.stop(); reply(user, 'Patrouille arretee.'); break;

    case 'protege': {
      const action = (a[1] || '').toLowerCase();
      if (!a[0] || !['start', 'stop'].includes(action)) return reply(user, 'Usage : !protege <pseudo> <start|stop>');
      if (action === 'start') { follow.stop(); protect.start(a[0]); reply(user, `Protection de ${a[0]} activee.`); }
      else { protect.stop(); reply(user, 'Protection desactivee.'); }
      break;
    }

    case 'stop':
      sparring.stop('stop general'); combat.stop(); patrol.stop(); protect.stop(); mining.stop(); follow.stop(); coach.stopTraining('stop general'); elytra.stop();
      reply(user, 'Tout est arrete.');
      break;

    case 'vole': {
      const n = a.map(Number);
      if (n.length !== 3 || n.some(Number.isNaN)) return reply(user, 'Usage : !vole x y z');
      if (!elytra.hasElytra()) return reply(user, "Je n'ai pas d'elytres.");
      patrol.stop(); combat.stop();
      reply(user, `Decollage vers ${n.join(' ')} (${elytra.fireworks()} feux d'artifice).`);
      elytra.flyTo({ x: n[0], y: n[1], z: n[2] }, { stopDist: 3, reason: 'Vol demande' }).then((r) => reply(user, r.ok ? 'Pose.' : `Vol annule : ${r.reason}`));
      break;
    }
    case 'atterris': elytra.stop(); reply(user, 'Atterrissage.'); break;
    case 'goto': {
      const n = a.map(Number);
      if (n.length !== 3 || n.some(Number.isNaN)) return reply(user, 'Usage : !goto x y z');
      patrol.stop(); follow.stop();
      bot.pathfinder.setGoal(new goals.GoalNear(n[0], n[1], n[2], 1));
      reply(user, `En route vers ${n.join(' ')}.`);
      break;
    }
    case 'entraine': {
      const k = (a[0] || '').toLowerCase();
      if (!k) return reply(user, 'Usage : !entraine <propulsion|smash|elytra|stun> [pseudo] [minutes] | !entraine auto on|off | !entraine stop');
      if (k === 'auto') { const on = !/^(off|non|0|stop)$/i.test(a[1] || 'on'); settings.update({ trainForever: on }); if (!on) coach.stopTraining('auto desactive'); return reply(user, `Entrainement permanent ${on ? 'active' : 'desactive'}.`); }
      if (k === 'stop') return reply(user, coach.stopTraining() ? 'Entrainement arrete.' : 'Aucun entrainement en cours.');
      const minutes = a.map(Number).find((n) => Number.isFinite(n) && n > 0); const partner = a.slice(1).find((x) => Number.isNaN(Number(x)));
      follow.stop();
      reply(user, coach.startTraining(k, { partner, minutes }).msg);
      break;
    }
    case 'coach':
      if ((a[0] || '').toLowerCase() === 'reset') { coach.reset(); return reply(user, 'Apprentissage remis a zero.'); }
      reply(user, `Coach : ${coach.describe()}`);
      break;
    case 'range': case 'organise': {
      inventory.organize(9).then((n) => inventory.freeSlots().then((t) => reply(user, `Inventaire range : ${n} objet(s) deplace(s), ${t} pile(s) jetee(s).`)));
      break;
    }
    case 'xp':
      if ((a[0] || '').toLowerCase() === 'stop') { xp.stop(); return reply(user, 'Reparation XP arretee.'); }
      if (!xp.bottles()) return reply(user, "Je n'ai pas de bouteille d'XP.");
      if (!xp.damaged().length) return reply(user, 'Rien a reparer : aucun equipement Mending abime (< 75 %).');
      xp.repair(16).then((n) => reply(user, `${n} bouteille(s) lancee(s).`));
      break;
    case 'kicks':
      reply(user, kickguard.describe());
      break;
    case 'training': case 'sparring': {
      const k = (a[0] || '').toLowerCase();
      if (!k) return reply(user, 'Usage : !training <pseudo> [minutes] | !training stop  (arret : totem du joueur, !stop dans le chat)');
      if (k === 'stop') return reply(user, sparring.stop('arret demande') ? 'Sparring arrete.' : 'Aucun sparring en cours.');
      const minutes = a.slice(1).map(Number).find((n) => Number.isFinite(n) && n > 0);
      follow.stop(); patrol.stop(); protect.stop(); mining.stop();
      reply(user, sparring.start(a[0], minutes).msg);
      break;
    }
    case 'stopsuivi':
      follow.stop(); reply(user, 'Suivi arrete.');
      break;
    case 'suis': {
      if (!a[0]) return reply(user, follow.isActive() ? `Je suis ${follow.getWho()}. (!stop pour arreter)` : 'Usage : !suis <pseudo>');
      const pl = Object.values(bot.players).find((x) => x.username.toLowerCase() === a[0].toLowerCase());
      if (!pl) return reply(user, `${a[0]} n'est pas connecte.`);
      patrol.stop(); protect.stop(); mining.stop();
      follow.start(pl.username);
      reply(user, `Je suis ${pl.username} (a pied, ou en elytres s'il vole ou s'il est loin).`);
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
      reply(user, `Cmds (prefixe ${config.prefix}) : tuer pardon safe unsafe mine patrouille stoppatrouille protege goto suis stopsuivi entraine training coach range xp kicks vole atterris stop viens status inventaire listes msg`);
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
