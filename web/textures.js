/**
 * Textures de blocs lues dans le .jar Minecraft DE L'UTILISATEUR (aucune texture n'est livree avec le bot).
 * Detection auto : dossier .minecraft/versions (prefere la version du bot, sinon le jar le plus recent).
 * Sinon : config.mcJar = chemin complet vers un .jar Minecraft.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const config = require('../config');

const BASE = 'assets/minecraft/textures/block/';
let zip = null; let jar = null; let tried = false;
const cache = new Map();

function versionsDirs() {
  const h = os.homedir();
  return [
    process.env.APPDATA && path.join(process.env.APPDATA, '.minecraft', 'versions'),
    path.join(h, 'AppData', 'Roaming', '.minecraft', 'versions'),
    path.join(h, '.minecraft', 'versions'),
    path.join(h, 'Library', 'Application Support', 'minecraft', 'versions'),
  ].filter(Boolean);
}

function candidates() {
  const out = [];
  if (config.mcJar) out.push(config.mcJar);
  for (const dir of versionsDirs()) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    const jars = names
      .map((n) => ({ n, f: path.join(dir, n, `${n}.jar`) }))
      .filter((x) => fs.existsSync(x.f))
      .map((x) => ({ ...x, t: fs.statSync(x.f).mtimeMs, pref: x.n === String(config.version) ? 1 : 0 }));
    jars.sort((a, b) => b.pref - a.pref || b.t - a.t);
    jars.forEach((x) => out.push(x.f));
  }
  return out;
}

function open() {
  if (tried) return;
  tried = true;
  for (const c of candidates()) {
    try {
      const z = new AdmZip(c);
      if (z.getEntry(`${BASE}stone.png`)) { zip = z; jar = c; console.log(`[WEB] Textures : ${c}`); return; }
    } catch { /* jar illisible, suivant */ }
  }
  console.log('[WEB] Textures : aucun .jar Minecraft trouve (rendu 3D avec textures procedurales). Mets config.mcJar pour le preciser.');
}

function get(name) {
  if (!/^[a-z0-9_]+$/.test(name)) return null;
  open();
  if (!zip) return null;
  if (cache.has(name)) return cache.get(name);
  const e = zip.getEntry(`${BASE}${name}.png`);
  const buf = e ? e.getData() : null;
  cache.set(name, buf);
  return buf;
}

function status() { open(); return { ok: !!zip, jar }; }

module.exports = { get, status };
