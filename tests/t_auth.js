const ROOT = require('path').resolve(__dirname, '..') + '/';
process.chdir(ROOT.slice(0, -1));
const web = require(ROOT + 'web/server');
const { io } = require(ROOT + 'node_modules/socket.io-client');
web.start(() => null);
const P = process.env.PORT; const base = `http://127.0.0.1:${P}`;
const basic = (pw) => 'Basic ' + Buffer.from('x:' + pw).toString('base64');
setTimeout(async () => {
  const r = async (h) => (await fetch(base + '/', { headers: h })).status;
  const out = { sans_auth: await r({}).catch(() => 'ferme'), mauvais_mdp: await r({ authorization: basic('nope') }).catch(() => 'ferme'), bon_mdp: await r({ authorization: basic('secret123') }).catch(() => 'ferme') };
  const tryio = (headers) => new Promise((res) => {
    const s = io(base, { extraHeaders: headers, transports: ['polling'], reconnection: false, timeout: 1500 });
    s.on('connect', () => { s.close(); res('connecte'); }); s.on('connect_error', () => { s.close(); res('refuse'); });
  });
  out.socket_sans_auth = await tryio({}); out.socket_bon_mdp = await tryio({ authorization: basic('secret123') });
  console.log(JSON.stringify(out)); process.exit(0);
}, 600);
