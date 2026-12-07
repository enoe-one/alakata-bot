/**
 * Textures (blocs + objets). Sources, par ordre de priorite :
 *  1. pack importe depuis le panel   (<dataDir>/textures/pack.zip)
 *  2. dossier ./textures             (images en vrac, .zip ou .jar deposes dedans)
 *  3. config.mcJar / jar Minecraft installe (.minecraft/versions)
 * Aucune texture n'est livree avec le bot.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const config = require('../config');

const DATA = config.dataDir || path.join(__dirname, '..', 'data');
const UPLOAD = path.join(DATA, 'textures', 'pack.zip');
const FOLDER = config.texturesDir || path.join(__dirname, '..', 'textures');

let providers = null;
const cache = new Map();

function zipProvider(label, source) {
  try {
    const z = new AdmZip(source);
    const has = z.getEntry('assets/minecraft/textures/block/stone.png') || z.getEntries().some((e) => /textures\/block\/[^/]+\.png$/.test(e.entryName));
    if (!has) return null;
    return { label, get: (kind, name) => { const e = z.getEntry(`assets/minecraft/textures/${kind}/${name}.png`); return e ? e.getData() : null; } };
  } catch { return null; }
}

function folderProvider(dir) {
  const roots = [dir, path.join(dir, 'assets', 'minecraft', 'textures'), path.join(dir, 'textures')]
    .filter((r) => fs.existsSync(path.join(r, 'block')) || fs.existsSync(path.join(r, 'item')));
  const flat = fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith('.png'));
  if (!roots.length && !flat) return null;
  const read = (f) => { try { return fs.readFileSync(f); } catch { return null; } };
  return {
    label: `Dossier ${path.basename(dir)}/`,
    get: (kind, name) => {
      for (const r of roots) { const b = read(path.join(r, kind, `${name}.png`)); if (b) return b; }
      return flat && kind === 'block' ? read(path.join(dir, `${name}.png`)) : null;
    },
  };
}

function versionsDirs() {
  const h = os.homedir();
  return [process.env.APPDATA && path.join(process.env.APPDATA, '.minecraft', 'versions'),
    path.join(h, 'AppData', 'Roaming', '.minecraft', 'versions'), path.join(h, '.minecraft', 'versions'),
    path.join(h, 'Library', 'Application Support', 'minecraft', 'versions')].filter(Boolean);
}

function installedJars() {
  const out = [];
  for (const dir of versionsDirs()) {
    let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
    names.map((n) => ({ n, f: path.join(dir, n, `${n}.jar`) })).filter((x) => fs.existsSync(x.f))
      .map((x) => ({ ...x, t: fs.statSync(x.f).mtimeMs, pref: x.n === String(config.version) ? 1 : 0 }))
      .sort((a, b) => b.pref - a.pref || b.t - a.t).forEach((x) => out.push(x));
  }
  return out;
}

function build() {
  providers = [];
  if (fs.existsSync(UPLOAD)) { const p = zipProvider('Pack importe (panel)', UPLOAD); if (p) providers.push(p); }
  try {
    const f = folderProvider(FOLDER); if (f) providers.push(f);
    if (fs.existsSync(FOLDER)) {
      for (const n of fs.readdirSync(FOLDER)) {
        if (/\.(zip|jar)$/i.test(n)) { const p = zipProvider(`Dossier textures/${n}`, path.join(FOLDER, n)); if (p) providers.push(p); }
      }
    }
  } catch { /* dossier absent */ }
  if (config.mcJar) { const p = zipProvider(`Jar ${path.basename(config.mcJar)}`, config.mcJar); if (p) providers.push(p); }
  if (!providers.length) {
    for (const j of installedJars()) { const p = zipProvider(`Minecraft installe (${j.n})`, j.f); if (p) { providers.push(p); break; } }
  }
  console.log(providers.length ? `[WEB] Textures : ${providers.map((p) => p.label).join(' > ')}` : '[WEB] Textures : aucune source (textures procedurales). Voir textures/LISEZMOI.txt');
}

function get(kind, name) {
  if (!/^[a-z0-9_]+$/.test(name) || !['block', 'item'].includes(kind)) return null;
  if (!providers) build();
  const key = `${kind}/${name}`;
  if (cache.has(key)) return cache.get(key);
  let buf = null;
  for (const p of providers) { buf = p.get(kind, name); if (buf) break; }
  cache.set(key, buf);
  return buf;
}

function reload() { providers = null; cache.clear(); build(); }
function status() { if (!providers) build(); return { ok: providers.length > 0, sources: providers.map((p) => p.label), uploadPath: UPLOAD }; }

// Enregistre un pack envoye depuis le panel (.zip / .jar). Renvoie true si valide.
function saveUpload(buf) {
  const z = (() => { try { return new AdmZip(buf); } catch { return null; } })();
  if (!z || !z.getEntries().some((e) => /textures\/block\/[^/]+\.png$/.test(e.entryName))) return false;
  fs.mkdirSync(path.dirname(UPLOAD), { recursive: true });
  fs.writeFileSync(UPLOAD, buf);
  reload();
  return true;
}
function removeUpload() { try { fs.unlinkSync(UPLOAD); } catch { /* absent */ } reload(); }

module.exports = { get, reload, status, saveUpload, removeUpload };
