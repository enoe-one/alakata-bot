/**
 * Reglages modifiables depuis le panel. Ils modifient l'objet `config` en direct
 * et sont sauvegardes dans <dataDir>/settings.json (ils priment sur config.js / les variables).
 */
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { writeJsonAtomic } = require('./util');

const FILE = path.join(config.dataDir || path.join(__dirname, '..', 'data'), 'settings.json');

const bool = (v) => (typeof v === 'boolean' ? [true, v] : [false]);
const int = (min, max) => (v) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? [true, n] : [false]; };
const num = (min, max) => (v) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? [true, n] : [false]; };
const str = (re) => (v) => (typeof v === 'string' && re.test(v) ? [true, v] : [false]);
const oneOf = (list) => (v) => (list.includes(v) ? [true, v] : [false]);

const SCHEMA = {
  host: str(/^[A-Za-z0-9.\-]{1,253}$/),
  port: int(1, 65535),
  version: (v) => (v === 'auto' ? [true, false] : /^\d+(\.\d+){1,2}$/.test(String(v)) ? [true, String(v)] : [false]),
  username: str(/^[A-Za-z0-9_]{3,16}$/),
  'authme.enabled': bool,
  'authme.password': str(/^.{1,64}$/),
  replyMode: oneOf(['whisper', 'chat']),
  autoReconnect: bool,
  reconnectDelay: int(2000, 300000),
  autoOrganize: bool, invMinFree: int(0, 12), useXp: bool, kickGuard: bool, trainForever: bool, trainRadius: int(16, 200), trainReserve: int(0, 16), autoTune: bool, mineDropJunk: bool, stunSlam: bool, stunDelay: int(30, 400), chainSmash: bool, windBurst: int(0, 3), windBurstPref: int(1, 3), useShield: bool, shieldMode: oneOf(['totem', 'shield']), usePearls: bool, strafe: bool, aura: bool, auraMobs: bool, crits: bool, wtap: bool, kite: bool, useBow: bool, usePotions: bool, useMace: bool, useElytra: bool, elytraMace: bool, diveHeight: int(15, 80), elytraSwap: bool, swapDist: int(4, 40), freefallMs: int(0, 800), cautious: bool, fleeBelow: int(2, 15),
  attackRange: num(2, 6), attackCooldown: int(200, 2000),
  eatBelowHealth: int(1, 20), eatBelowFood: int(1, 20),
  alertRadius: int(4, 64), protectFollowDistance: int(2, 16), protectMobRadius: int(2, 32), protectLeash: int(4, 64),
};

const get = (k) => k.split('.').reduce((o, p) => (o ? o[p] : undefined), config);
function set(k, v) {
  const parts = k.split('.'); const last = parts.pop();
  const o = parts.reduce((x, p) => x[p], config);
  o[last] = v;
}

let overrides = {};
function save() {
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); writeJsonAtomic(FILE, overrides, 0o600); }   // 0600 : le fichier contient le mot de passe AuthMe
  catch (e) { console.error('[SETTINGS] sauvegarde impossible :', e.message); }
}

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const [k, v] of Object.entries(j)) {
      const check = SCHEMA[k]; if (!check) continue;
      const r = k === 'version' ? check(v === false ? 'auto' : v) : check(v);
      if (r[0]) { set(k, r[1]); overrides[k] = v; }
    }
  } catch { /* pas encore de fichier */ }
}

function snapshot() {
  const out = {};
  for (const k of Object.keys(SCHEMA)) { if (k !== 'authme.password') out[k] = get(k); }
  out.version = config.version || 'auto';
  out.authmePasswordSet = !!(config.authme && config.authme.password);
  return out;
}

function update(patch) {
  const applied = []; const errors = {};
  for (const [k, raw] of Object.entries(patch || {})) {
    const check = SCHEMA[k];
    if (!check) { errors[k] = 'reglage inconnu'; continue; }
    if (k === 'authme.password' && (raw === '' || raw == null)) continue; // vide = ne pas changer
    const r = check(raw);
    if (!r[0]) { errors[k] = 'valeur invalide'; continue; }
    set(k, r[1]); overrides[k] = k === 'version' ? (r[1] === false ? 'auto' : r[1]) : r[1]; applied.push(k);
  }
  if (applied.length) save();
  return { applied, errors };
}

load();
module.exports = { snapshot, update };
