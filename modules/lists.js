/**
 * Trois listes : god (createurs, fixes dans config), safe (allies), kill (cibles).
 * Comparaison insensible a la casse, safe/kill sauvegardees dans data/lists.json
 */
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { writeJsonAtomic } = require('./util');

const FILE = path.join(config.dataDir || path.join(__dirname, '..', 'data'), 'lists.json');
const norm = (n) => String(n || '').toLowerCase();

const god = new Set(config.godList.map(norm));
const safe = new Set();
const kill = new Set();

try {
  const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  (j.safe || []).forEach((n) => safe.add(norm(n)));
  (j.kill || []).forEach((n) => kill.add(norm(n)));
} catch { /* premier lancement */ }

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    writeJsonAtomic(FILE, { safe: [...safe], kill: [...kill] });
  } catch (e) { console.error('[LISTS] sauvegarde impossible:', e.message); }
}

const isGod = (n) => god.has(norm(n));
const isSafe = (n) => safe.has(norm(n)) || god.has(norm(n));
const isKill = (n) => kill.has(norm(n));

function addSafe(n) { const r = !safe.has(norm(n)); safe.add(norm(n)); save(); return r; }
function removeSafe(n) { const r = safe.delete(norm(n)); save(); return r; }
function addKill(n) { const r = !kill.has(norm(n)); kill.add(norm(n)); save(); return r; }
function removeKill(n) { const r = kill.delete(norm(n)); save(); return r; }
function killNames() { return [...kill]; }
function snapshot() { return { godList: [...god], safeList: [...safe], killList: [...kill] }; }

module.exports = { isGod, isSafe, isKill, addSafe, removeSafe, addKill, removeKill, killNames, snapshot };
