/**
 * Panel de controle temps reel.
 * Local : 127.0.0.1 sans mot de passe. Heberge (PORT defini) : 0.0.0.0 + PANEL_PASSWORD obligatoire.
 */
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const config = require('../config');
const lists = require('../modules/lists');
const combat = require('../modules/combat');
const patrol = require('../modules/patrol');
const protect = require('../modules/protect');
const mining = require('../modules/mining');
const survival = require('../modules/survival');
const elytra = require('../modules/elytra');
const follow = require('../modules/follow');
const coach = require('../modules/coach');
const kickguard = require('../modules/kickguard');
const sparring = require('../modules/sparring');
const commands = require('../modules/commands');
const settings = require('../modules/settings');
const serverinfo = require('../modules/serverinfo');
const textures = require('./textures');
const { bus, history, stats } = require('../modules/log');

const COLORS = [
  [/water|kelp|seagrass/, '#3a6fd8'], [/lava|magma|fire/, '#ff6a00'],
  [/grass|moss|fern|bush|vine|clover/, '#5da24a'], [/leaves|azalea/, '#2f6b2a'],
  [/sand|sandstone/, '#d9cc8b'], [/snow|powder/, '#f2f6f8'], [/ice/, '#9fd3ff'],
  [/log|wood|plank|stem|hyphae/, '#8a6335'], [/dirt|mud|podzol|farmland|path|clay/, '#7a5a3a'],
  [/deepslate|blackstone|bedrock|obsidian/, '#3a3a40'], [/netherrack|nylium|crimson|warped|soul/, '#7a2a2a'],
  [/stone|cobble|andesite|diorite|granite|tuff|basalt|gravel|ore|brick/, '#8c8c8c'],
];
const blockColor = (n) => { for (const [re, c] of COLORS) if (re.test(n)) return c; return '#6b7280'; };

const DEST = { helmet: 'head', chestplate: 'torso', elytra: 'torso', leggings: 'legs', boots: 'feet' };
const destFor = (name) => { const k = Object.keys(DEST).find((x) => name.endsWith(x)); return k ? DEST[k] : 'hand'; };

// ---- Authentification Basic (API http brute : marche aussi pour socket.io) ----
function authOk(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const given = Buffer.from(Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':'));
  const want = Buffer.from(config.panelPassword);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}
function guard(req, res, next) {
  if (!config.panelPassword || authOk(req)) return next();
  res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Alakata"', 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Authentification requise');
}

function start(getBot, connection) {
  const exposed = !['127.0.0.1', 'localhost', '::1'].includes(config.webHost);
  if (exposed && !config.panelPassword) {
    console.log('[WEB] Panel DESACTIVE : il serait public sans mot de passe. Definis PANEL_PASSWORD (variable d\'environnement).');
    return;
  }
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 1e6 });
  app.use(guard);
  io.engine.use(guard);

  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/vendor/three', express.static(path.join(__dirname, '..', 'node_modules', 'three', 'build')));

  // ---- Textures ----
  app.get('/tex/:name.png', (req, res) => {
    const b = textures.get('block', req.params.name);
    if (!b) return res.sendStatus(404);
    res.type('png').set('Cache-Control', 'max-age=300').send(b);
  });
  app.get('/itex/:name.png', (req, res) => { // icone d'objet : item/, sinon texture du bloc
    const n = req.params.name;
    const b = textures.get('item', n) || textures.get('block', n) || textures.get('block', `${n}_top`) || textures.get('block', `${n}_front`);
    if (!b) return res.sendStatus(404);
    res.type('png').set('Cache-Control', 'max-age=300').send(b);
  });
  app.get('/tex-status', (req, res) => res.json(textures.status()));
  app.post('/upload-textures', express.raw({ type: () => true, limit: '400mb' }), (req, res) => {
    const ok = Buffer.isBuffer(req.body) && req.body.length > 0 && textures.saveUpload(req.body);
    res.status(ok ? 200 : 400).json({ ok, ...textures.status() });
  });
  app.post('/textures/reload', (req, res) => { textures.reload(); res.json(textures.status()); });
  app.post('/textures/remove', (req, res) => { textures.removeUpload(); res.json(textures.status()); });

  const ready = () => { const b = getBot(); return b && b.entity ? b : null; };

  function kindOf(e) {
    if (e.type === 'player') {
      if (lists.isGod(e.username)) return 'god';
      if (lists.isKill(e.username)) return 'kill';
      if (lists.isSafe(e.username)) return 'safe';
      return 'player';
    }
    if (e.type === 'hostile') return 'hostile';
    if (e.type === 'animal' || e.type === 'passive' || e.type === 'mob') return 'passive';
    return null;
  }

  function gearSummary(bot) {
    const items = bot.inventory.items();
    const cnt = (n) => items.filter((i) => i.name === n).reduce((a, i) => a + i.count, 0);
    const has = (n) => cnt(n) > 0;
    const off = bot.inventory.slots[45];
    const tiers = ['netherite', 'diamond', 'iron', 'stone', 'golden', 'wooden'];
    const pick = tiers.map((t) => `${t}_pickaxe`).find(has) || null;
    const sword = ['netherite_sword', 'diamond_sword', 'iron_sword', 'stone_sword', 'golden_sword', 'wooden_sword', 'netherite_axe', 'diamond_axe', 'iron_axe'].find(has) || null;
    return {
      elytra: elytra.hasElytra(), fireworks: elytra.fireworks(), mace: has('mace') || (bot.heldItem && bot.heldItem.name === 'mace'), windCharges: cnt('wind_charge'),
      totems: cnt('totem_of_undying') + (off && off.name === 'totem_of_undying' ? 1 : 0), gapples: cnt('golden_apple') + cnt('enchanted_golden_apple'),
      bow: has('bow'), arrows: cnt('arrow') + cnt('spectral_arrow') + cnt('tipped_arrow'), pickaxe: pick, sword, waterBucket: has('water_bucket'), shield: has('shield') || (off && off.name === 'shield'),
    };
  }

  function safeGear(bot) { try { return gearSummary(bot); } catch { return {}; } }

  function state() {
    const bot = ready();
    const base = { conn: connection.status(), lists: lists.snapshot(), stats: { kills: stats.kills, deaths: stats.deaths, uptime: Math.round((Date.now() - stats.since) / 1000) } };
    if (!bot) return { online: false, ...base };
    const me = bot.entity.position;
    const t = combat.getTarget();

    const nearby = [];
    for (const e of Object.values(bot.entities)) {
      if (e.id === bot.entity.id) continue;
      const kind = kindOf(e); if (!kind) continue;
      const d = me.distanceTo(e.position); if (d > 48) continue;
      nearby.push({ name: e.username || e.displayName || e.name || '?', kind, dist: +d.toFixed(1), dx: e.position.x - me.x, dz: e.position.z - me.z, dy: e.position.y - me.y });
    }
    nearby.sort((a, b) => a.dist - b.dist);

    const effects = Object.values(bot.entity.effects || {}).map((f) => ({
      name: (bot.registry.effects[f.id] || {}).name || `effet ${f.id}`, level: f.amplifier + 1, seconds: Math.round(f.duration / 20),
    }));
    const slots = bot.inventory.slots.map((it, i) => {
      if (!it) return null;
      const max = it.maxDurability; const used = it.durabilityUsed;
      return { slot: i, name: it.name, count: it.count, dur: max && used !== undefined ? Math.max(0, Math.round(((max - used) / max) * 100)) : null };
    }).filter(Boolean);

    return {
      online: true, ...base,
      username: bot.username, version: bot.version,
      hp: bot.health || 0, food: bot.food || 0, xp: bot.experience ? bot.experience.level : 0,
      pos: { x: me.x, y: me.y, z: me.z }, yaw: bot.entity.yaw,
      dimension: bot.game ? bot.game.dimension : '?', gamemode: bot.game ? bot.game.gameMode : '?',
      time: bot.time ? bot.time.timeOfDay : null, raining: !!bot.isRaining,
      ping: bot.player ? bot.player.ping : null,
      held: bot.heldItem ? `${bot.heldItem.name} x${bot.heldItem.count}` : 'rien',
      target: t ? (t.username || t.name) : null, targetReason: combat.getReason(),
      patrol: patrol.isActive() ? patrol.getMode() : null,
      protect: protect.getProtected(), follow: follow.getWho(), coach: coach.summary(), kicks: kickguard.summary(), sparring: sparring.status(),
      mining: mining.isActive(), eating: survival.isEating(),
      miningInfo: mining.getInfo(), combat: combat.status(), elytra: elytra.status(), gear: safeGear(bot),
      effects, nearby, slots,
      players: Object.values(bot.players).map((p) => ({ name: p.username, ping: p.ping })),
    };
  }

  function minimap() {
    const bot = ready(); if (!bot) return null;
    const R = 16; const c = bot.entity.position.floored(); const rows = [];
    for (let dz = -R; dz <= R; dz++) {
      const row = [];
      for (let dx = -R; dx <= R; dx++) {
        let col = null;
        for (let y = c.y + 8; y >= c.y - 24; y--) {
          const b = bot.blockAt(c.offset(dx, y - c.y, dz));
          if (!b) break;
          if (b.name === 'air' || b.name === 'cave_air' || b.name === 'void_air') continue;
          col = blockColor(b.name); break;
        }
        row.push(col);
      }
      rows.push(row);
    }
    return { R, rows };
  }

  // ---------- Vue 3D : voxels (par type de bloc) + pose a 5 Hz ----------
  const viewers = new Set();
  const VR = 16, VUP = 12, VDOWN = 10;
  const VW = VR * 2 + 1, VH = VUP + VDOWN + 1;
  const HIDDEN = /^(barrier|light|structure_void|structure_block|jigsaw|command_block|moving_piston)$/;
  const SEE = /(leaves|glass|^water$|^ice$|^frosted_ice$|^slime_block$|^honey_block$)/;

  function voxels() {
    const bot = ready(); if (!bot) return null;
    const c = bot.entity.position.floored();
    const types = []; const typeOf = new Map();
    const grid = new Uint8Array(VW * VW * VH);
    const at = (x, y, z) => (x * VH + y) * VW + z;
    for (let x = 0; x < VW; x++) for (let z = 0; z < VW; z++) for (let y = 0; y < VH; y++) {
      const b = bot.blockAt(c.offset(x - VR, y - VDOWN, z - VR));
      if (!b || b.name === 'air' || b.name === 'cave_air' || b.name === 'void_air' || HIDDEN.test(b.name)) continue;
      const liquid = b.name === 'water' || b.name === 'lava';
      if (b.boundingBox !== 'block' && !liquid) continue;
      let t = typeOf.get(b.name);
      if (t === undefined) {
        if (types.length >= 126) t = 0; else { t = types.length; types.push({ name: b.name, color: blockColor(b.name), t: SEE.test(b.name) }); typeOf.set(b.name, t); }
      }
      grid[at(x, y, z)] = t + 1;
    }
    const out = [];
    const faceVisible = (own, x, y, z) => {
      if (x < 0 || y < 0 || z < 0 || x >= VW || y >= VH || z >= VW) return false;
      const n = grid[at(x, y, z)];
      return n === 0 || (n !== own && types[n - 1].t);
    };
    for (let x = 0; x < VW; x++) for (let y = 0; y < VH; y++) for (let z = 0; z < VW; z++) {
      const v = grid[at(x, y, z)]; if (!v) continue;
      if (faceVisible(v, x + 1, y, z) || faceVisible(v, x - 1, y, z) || faceVisible(v, x, y + 1, z) || faceVisible(v, x, y - 1, z) || faceVisible(v, x, y, z + 1) || faceVisible(v, x, y, z - 1)) out.push(x - VR, y - VDOWN, z - VR, v - 1);
    }
    return { origin: { x: c.x, y: c.y, z: c.z }, types, buf: Buffer.from(Int8Array.from(out).buffer) };
  }

  function pose() {
    const bot = ready(); if (!bot) return null;
    const ents = [];
    for (const e of Object.values(bot.entities)) {
      if (e.id === bot.entity.id) continue;
      const kind = kindOf(e); if (!kind) continue;
      if (bot.entity.position.distanceTo(e.position) > 40) continue;
      ents.push({ id: e.id, kind, name: e.username || e.displayName || e.name || '?', x: e.position.x, y: e.position.y, z: e.position.z, h: e.height || 1.8 });
    }
    const p = bot.entity.position;
    return { x: p.x, y: p.y, z: p.z, yaw: bot.entity.yaw, pitch: bot.entity.pitch, ents };
  }

  setInterval(() => { if (viewers.size) { const p = pose(); if (p) io.emit('pose', p); } }, 200);
  setInterval(() => { if (viewers.size) { const v = voxels(); if (v) io.emit('voxels', v); } }, 1500);

  // ---------- Evenements du panel ----------
  const CTL = new Set(['forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint']);
  const heldBy = new Map(); // socket.id -> Set(directions) : relache si le navigateur se deconnecte

  io.on('connection', (s) => {
    s.emit('history', history);
    s.emit('state', state());
    s.emit('settings', settings.snapshot());
    s.on('view', (on) => { if (on) { viewers.add(s.id); const v = voxels(); if (v) s.emit('voxels', v); } else viewers.delete(s.id); });
    s.on('disconnect', () => {
      viewers.delete(s.id);
      const held = heldBy.get(s.id); heldBy.delete(s.id);
      const bot = ready();
      if (bot && held) held.forEach((d) => bot.setControlState(d, false));
    });

    // Connexion
    s.on('conn', (op, ack) => {
      switch (op) {
        case 'connect': connection.connect(); break;
        case 'disconnect': connection.disconnect(); break;
        case 'reconnect': connection.reconnect(); break;
        case 'auto-on': connection.setAutoReconnect(true); break;
        case 'auto-off': connection.setAutoReconnect(false); break;
        default: break;
      }
      io.emit('state', state());
      if (typeof ack === 'function') ack(connection.status());
    });

    // Reglages
    s.on('settings:set', (patch, ack) => {
      const r = settings.update(patch);
      io.emit('settings', settings.snapshot());
      io.emit('state', state());
      if (typeof ack === 'function') ack(r);
    });

    // Test d'un serveur (sans se connecter)
    s.on('server:test', async (p, ack) => {
      const host = String((p && p.host) || '').trim(); const port = Number(p && p.port);
      if (!/^[A-Za-z0-9.\-]{1,253}$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) {
        return typeof ack === 'function' && ack({ ok: false, host, port, error: 'adresse ou port invalide' });
      }
      const r = await serverinfo.test(host, port);
      if (typeof ack === 'function') ack(r);
    });

    // Actions sur le bot
    s.on('action', async (a) => {
      const bot = ready();
      if (!bot || !a || typeof a !== 'object') return;
      try {
        switch (a.type) {
          case 'equip': { const it = bot.inventory.slots[a.slot | 0]; if (!it) return; await bot.equip(it, a.dest === 'auto' ? destFor(it.name) : a.dest); break; }
          case 'drop': { const it = bot.inventory.slots[a.slot | 0]; if (!it) return; if (a.all) await bot.tossStack(it); else await bot.toss(it.type, it.metadata, 1); break; }
          case 'eat': await survival.eat(true); break;
          case 'chat': if (typeof a.text === 'string' && a.text.trim()) bot.chat(a.text.slice(0, 250)); break;
          case 'cmd': commands.exec(a.line); break;
          case 'list': {
            const n = String(a.name || '').trim();
            if (!/^[A-Za-z0-9_]{1,16}$/.test(n)) return;
            ({ addSafe: lists.addSafe, removeSafe: lists.removeSafe, addKill: lists.addKill, removeKill: lists.removeKill })[a.op]?.(n);
            break;
          }
          case 'stopall': combat.stop(); patrol.stop(); protect.stop(); mining.stop(); follow.stop(); coach.stopTraining('stop general'); sparring.stop('stop general'); bot.pathfinder.setGoal(null); break;
          case 'ctl': { // commande manuelle (clavier / croix directionnelle)
            if (!CTL.has(a.dir)) return;
            if (a.on) { bot.pathfinder.setGoal(null); }
            bot.setControlState(a.dir, !!a.on);
            const set = heldBy.get(s.id) || new Set(); a.on ? set.add(a.dir) : set.delete(a.dir); heldBy.set(s.id, set);
            break;
          }
          case 'look': {
            const dy = Number(a.dyaw) || 0; const dp = Number(a.dpitch) || 0;
            await bot.look(bot.entity.yaw + dy, Math.max(-1.5, Math.min(1.5, bot.entity.pitch + dp)), true);
            break;
          }
          default: break;
        }
      } catch { /* action impossible */ }
      io.emit('state', state());
    });
  });

  bus.on('log', (e) => io.emit('log', e));
  setInterval(() => io.emit('state', state()), 1000);
  setInterval(() => { const m = minimap(); if (m) io.emit('map', m); }, 2000);

  server.listen(config.webPort, config.webHost, () =>
    console.log(`[WEB] Panel : ${exposed ? `port ${config.webPort} (protege par mot de passe)` : `http://localhost:${config.webPort}`}`));
}

module.exports = { start };
