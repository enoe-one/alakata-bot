const ROOT = require('path').resolve(__dirname, '..') + '/';
const { JSDOM, VirtualConsole } = require(ROOT + 'node_modules/jsdom');
const fs = require('fs');
const html = fs.readFileSync(ROOT + 'web/public/index.html', 'utf8');
const three = fs.readFileSync(ROOT + 'node_modules/three/build/three.min.js', 'utf8');
const errors = []; const emitted = []; const handlers = {};
const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/not implemented/i.test(e.message)) errors.push(e.message); });
const ctx2d = new Proxy({}, { get: (t, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
const renders = { n: 0 };
const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost:3000/', virtualConsole: vc, pretendToBeVisual: true,
  beforeParse(w) {
    w.io = () => ({ on: (ev, fn) => { handlers[ev] = fn; }, emit: (...a) => emitted.push(a) });
    w.fetch = () => Promise.resolve({ json: () => Promise.resolve({ ok: false, sources: [] }) });
    w.ResizeObserver = class { observe() {} };
    w.HTMLCanvasElement.prototype.getContext = () => ctx2d;
    Object.defineProperty(w.HTMLCanvasElement.prototype, 'clientWidth', { get: () => 800 }); Object.defineProperty(w.HTMLCanvasElement.prototype, 'clientHeight', { get: () => 500 });
    w.addEventListener('error', (e) => errors.push('window.onerror: ' + e.message));
    w.eval(three);
    w.THREE.WebGLRenderer = class { setPixelRatio() {} setSize() {} render() { renders.n++; } };
  } });
const w = dom.window;
const fire = (ev, ...a) => { try { handlers[ev](...a); } catch (e) { errors.push(`handler ${ev}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); } };
const $ = (id) => w.document.getElementById(id);
const out = {};

const baseState = (time) => ({ online: true, conn: { state: 'online', since: Date.now(), attempts: 0, lastError: '', nextAt: 0, autoReconnect: true, host: 'h', port: 1, version: '26.1.2', username: 'alakata', mcVersion: '26.1.2' },
  lists: { godList: [], safeList: [], killList: [] }, stats: { kills: 0, deaths: 0, uptime: 5 }, username: 'alakata', version: '26.1.2', hp: 20, food: 20, xp: 0, pos: { x: 0, y: 65, z: 0 }, yaw: 0, dimension: 'overworld', gamemode: 'survival', time, raining: false, ping: 1, held: 'rien', target: null, patrol: null, protect: null, effects: [], nearby: [], slots: [], players: [] });

w.document.querySelector('.nav[data-page="view"]').click();
out.vinfo_apres_ouverture = $('vinfo').textContent;
out.emit_view = emitted.filter((a) => a[0] === 'view').map((a) => a[1]);

const cells = []; const put = (x, y, z, t) => cells.push(x, y, z, t);
for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) { put(x, -1, z, 1); }   // sol herbe
put(0, 0, 3, 0); put(1, 0, 3, 0); put(2, 0, 3, 2);                                   // pierre + eau
const buf = Int8Array.from(cells).buffer;
fire('voxels', { origin: { x: 0, y: 65, z: 0 }, types: [{ name: 'stone', color: '#8c8c8c', t: false }, { name: 'grass_block', color: '#5da24a', t: false }, { name: 'water', color: '#3a6fd8', t: true }], buf });
out.voxels = $('vinfo').textContent;
fire('pose', { x: 0.5, y: 65, z: 0.5, yaw: 0.5, pitch: 0.1, ents: [{ id: 5, kind: 'player', name: 'Steve', x: 3, y: 65, z: 2, h: 1.8 }, { id: 6, kind: 'hostile', name: 'zombie', x: -4, y: 65, z: 2, h: 1.95 }, { id: 7, kind: 'passive', name: 'cow', x: 2, y: 65, z: -4, h: 1.4 }] });
fire('state', baseState(6000));
const mats = () => [...(w.eval('V').mats.values())].map((arr) => arr[2].color.r.toFixed(2));
out.couleur_jour = mats();
out.ciel_jour = w.eval('V.sky');
fire('state', baseState(16000));
out.ciel_nuit = w.eval('V.sky'); out.couleur_nuit = mats();
fire('state', baseState(23000)); out.ciel_aube = w.eval('V.sky');
out.scene = { meshes: w.eval('V.meshes.length'), instances: w.eval('V.meshes.map((m) => m.count)'), entites: w.eval('V.ents.size') };

setTimeout(() => {
  out.rendus_avant = renders.n;
  w.eval("V.mode = 'tp'"); fire('pose', { x: 1, y: 65, z: 1, yaw: 1, pitch: 0, ents: [] });
  out.entites_apres_retrait = w.eval('V.ents.size');
  setTimeout(() => {
    out.rendus_apres = renders.n;
    // controles manuels
    emitted.length = 0; w.eval("ctl('forward', true); ctl('forward', true); ctl('jump', true); ctl('forward', false)");
    out.ctl = emitted.filter((a) => a[0] === 'action').map((a) => `${a[1].dir}:${a[1].on}`);
    w.document.querySelector('.nav[data-page="dash"]').click();
    out.emit_view_off = emitted.filter((a) => a[0] === 'view').map((a) => a[1]);
    out.release_on_leave = emitted.filter((a) => a[0] === 'action').map((a) => `${a[1].dir}:${a[1].on}`);
    out.erreurs = errors;
    console.log(JSON.stringify(out, null, 1)); process.exit(0);
  }, 400);
}, 400);
