const ROOT = require('path').resolve(__dirname, '..') + '/';
process.env.DATA_DIR = '/tmp/t2/data'; process.chdir(ROOT.slice(0, -1));
const R = (m) => require(ROOT + '' + m);
const { Vec3 } = R('node_modules/vec3'); const config = R('config'); const web = R('web/server'); const { io } = R('node_modules/socket.io-client');
config.webPort = 3301; config.webHost = '127.0.0.1';
const controls = {};
const bot = { username: 'alakata', version: '26.1.2', health: 18, food: 20, experience: { level: 2 }, entity: { id: 1, position: new Vec3(0, 65, 0), yaw: 0.3, pitch: 0, effects: {}, velocity: new Vec3(0, 0, 0) },
  game: { dimension: 'overworld', gameMode: 'survival' }, time: { timeOfDay: 1000 }, isRaining: false, player: { ping: 12 }, heldItem: null,
  players: { alakata: { username: 'alakata', ping: 1 }, Steve: { username: 'Steve', ping: 50 } }, registry: { effects: {} },
  inventory: { slots: [], items: () => [{ name: 'elytra', count: 1 }, { name: 'firework_rocket', count: 3 }] }, entities: {}, pathfinder: { setGoal() {} },
  on() {}, setControlState(d, v) { controls[d] = v; }, look: async () => {}, blockAt: () => null };
const elytraM = R('modules/elytra'); { const si = setInterval; global.setInterval = () => 0; elytraM.init(bot); global.setInterval = si; }
const conn = { status: () => ({ state: 'online', since: Date.now(), attempts: 0, lastError: '', nextAt: 0, autoReconnect: true, host: 'h', port: 1, version: '26.1.2', username: 'alakata', mcVersion: '26.1.2' }), connect() {}, disconnect() {}, reconnect() {}, setAutoReconnect() {} };
web.start(() => bot, conn);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await sleep(500);
  const s = io('http://127.0.0.1:3301'); const got = {};
  s.on('state', (st) => { if (!got.state) got.state = Object.keys(st).filter((k) => ['online', 'conn', 'players', 'gear', 'elytra', 'combat', 'miningInfo'].includes(k)); got.gear = st.gear; got.elytra = st.elytra; });
  s.on('settings', (x) => { got.settings = Object.keys(x).length; got.pwLeak = 'authme.password' in x; });
  s.on('history', (h) => { got.history = Array.isArray(h); });
  await sleep(600);
  s.emit('action', { type: 'ctl', dir: 'forward', on: true }); s.emit('action', { type: 'ctl', dir: 'hack', on: true }); s.emit('action', { type: 'ctl', dir: 'jump', on: true });
  await sleep(300); got.controls_apres_ctl = { ...controls };
  s.close(); await sleep(400);
  got.controls_apres_deconnexion = { ...controls };
  console.log(JSON.stringify(got)); process.exit(0);
})();
