// Aplatit un message "chat" Minecraft (string, objet JSON ou texte JSON) en texte brut
function chatText(x) {
  if (x == null) return '';
  if (typeof x === 'string') {
    const t = x.trim();
    if (t.startsWith('{') || t.startsWith('[')) { try { return chatText(JSON.parse(t)); } catch { /* texte brut */ } }
    return x.replace(/§./g, '');
  }
  if (Array.isArray(x)) return x.map(chatText).join('');
  let out = '';
  if (typeof x.text === 'string') out += x.text;
  if (typeof x.translate === 'string' && !out) out += x.translate;
  if (x.value !== undefined) out += chatText(x.value);
  if (x.extra) out += chatText(x.extra);
  if (x.with) out += ' ' + chatText(x.with);
  return out.replace(/§./g, '');
}

// minecraft-data classe phantom, slime, ghast, hoglin, shulker... en 'mob' ou 'animal' et pas 'hostile' : on s'appuie aussi sur la categorie
// ('Hostile mobs') et sur une liste explicite. Les neutres (enderman, piglins) ne sont jamais pris pour cibles automatiques.
const NEUTRAL = new Set(['enderman', 'zombified_piglin', 'piglin']);
const HOSTILE_NAMES = new Set(['phantom', 'slime', 'magma_cube', 'ghast', 'shulker', 'ender_dragon', 'hoglin', 'zoglin', 'blaze', 'vex', 'piglin_brute',
  'breeze', 'bogged', 'creaking', 'warden', 'guardian', 'elder_guardian', 'silverfish', 'endermite', 'witch', 'pillager', 'vindicator', 'evoker', 'ravager',
  'wither', 'wither_skeleton', 'skeleton', 'stray', 'zombie', 'husk', 'drowned', 'creeper', 'spider', 'cave_spider', 'zombie_villager']);
const FLYING_MOBS = new Set(['phantom', 'ghast', 'vex', 'blaze']);
function isHostileMob(e) {
  if (!e || e.type === 'player' || e.type === 'orb' || e.type === 'object' || e.name === 'item') return false;
  if (NEUTRAL.has(e.name)) return false;
  return e.type === 'hostile' || e.kind === 'Hostile mobs' || HOSTILE_NAMES.has(e.name);
}
const isFlyingMob = (e) => !!e && FLYING_MOBS.has(e.name);
// Ecriture atomique : fichier temporaire puis renommage (une coupure en pleine ecriture ne laisse jamais un JSON tronque)
const fs = require('fs');
function writeJsonAtomic(file, data, mode) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
module.exports = { chatText, isHostileMob, isFlyingMob, writeJsonAtomic };
