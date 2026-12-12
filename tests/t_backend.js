const ROOT = require('path').resolve(__dirname, '..') + '/';
process.env.DATA_DIR = '/tmp/t1/data'; process.env.MC_HOST = '127.0.0.1'; process.env.MC_PORT = '1'; process.env.RECONNECT_DELAY = '2500';
process.chdir(ROOT.slice(0, -1));
const R = (m) => require(ROOT + '' + m);
const settings = R('modules/settings'); const connection = R('modules/connection'); const serverinfo = R('modules/serverinfo');
const web = R('web/server'); const config = R('config');
const mc = R('node_modules/minecraft-protocol');
const AdmZip = R('node_modules/adm-zip');
const { io } = R('node_modules/socket.io-client');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = {};

(async () => {
  // 1) reglages
  out.settings_ok = settings.update({ host: 'play.exemple.fr', port: 25570, version: '26.1.2', strafe: false });
  out.settings_refus = settings.update({ port: 99999, username: 'a', foo: 1, 'authme.password': '' });
  out.settings_persist = JSON.parse(require('fs').readFileSync('/tmp/t1/data/settings.json', 'utf8'));
  out.config_live = { host: config.host, port: config.port, strafe: config.strafe };
  settings.update({ host: '127.0.0.1', port: 1 }); // on revient sur un port ferme

  // 2) machine d'etat de connexion
  const st = [];
  const snap = (l) => st.push(`${l}:${connection.status().state}`);
  connection.connect(); snap('connect');
  await sleep(700); snap('apres 0.7s (refus attendu)');
  out.derniere_erreur = connection.status().lastError;
  await sleep(2600); snap('apres reco auto');
  connection.disconnect(); snap('disconnect');
  const a1 = connection.status().attempts;
  await sleep(3500); snap('3.5s apres stop (doit rester stopped)');
  out.tentatives_pendant_stop = connection.status().attempts - a1;
  connection.connect(); await sleep(500); connection.setAutoReconnect(false); await sleep(800); snap('auto off apres echec');
  connection.setAutoReconnect(true); snap('auto on');
  connection.disconnect();
  out.etats = st;

  // 3) test de serveur avec un faux serveur Minecraft (statut)
  const srv = mc.createServer({ 'online-mode': false, port: 25999, host: '127.0.0.1', version: '1.21.1', motd: 'Serveur de test Alakata', maxPlayers: 42 });
  await sleep(300);
  out.test_serveur_ok = await serverinfo.test('127.0.0.1', 25999);
  out.test_serveur_ko = await serverinfo.test('127.0.0.1', 2);
  out.test_dns_ko = await serverinfo.test('introuvable.invalid', 25565);
  srv.close();

  // 4) textures : import via HTTP + icones
  config.webPort = 3201; config.webHost = '127.0.0.1';
  web.start(connection.getBot, connection);
  await sleep(500);
  const base = 'http://127.0.0.1:3201';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const z = new AdmZip(); z.addFile('assets/minecraft/textures/block/stone.png', png); z.addFile('assets/minecraft/textures/item/diamond_sword.png', png);
  const bad = await fetch(base + '/upload-textures', { method: 'POST', body: Buffer.from('pas un zip') });
  const good = await fetch(base + '/upload-textures', { method: 'POST', body: z.toBuffer() });
  const r = async (u) => (await fetch(base + u)).status;
  out.upload = { invalide: bad.status, valide: good.status, status: await (await fetch(base + '/tex-status')).json() };
  out.textures = { bloc: await r('/tex/stone.png'), objet: await r('/itex/diamond_sword.png'), bloc_en_icone: await r('/itex/stone.png'), absent: await r('/itex/zzz.png') };
  await fetch(base + '/textures/remove', { method: 'POST' });
  out.apres_retrait = await r('/tex/stone.png');

  // 5) evenements socket : conn / settings / test serveur
  const s = io(base, { reconnection: false });
  await new Promise((res) => s.on('connect', res));
  const ack = (ev, ...args) => new Promise((res) => s.emit(ev, ...args, res));
  out.sock_conn = (await ack('conn', 'connect')).state;
  await sleep(200);
  out.sock_stop = (await ack('conn', 'disconnect')).state;
  out.sock_settings = await ack('settings:set', { replyMode: 'chat', alertRadius: 30 });
  out.sock_test_invalide = await ack('server:test', { host: 'a b;rm', port: 1 });
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
})();
