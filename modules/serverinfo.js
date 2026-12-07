// Test d'un serveur Minecraft (ping de statut) : version, joueurs, latence, IP resolue
const dns = require('dns').promises;
const mc = require('minecraft-protocol');
const { chatText } = require('./util');

async function test(host, port) {
  const out = { host, port, ok: false };
  const t0 = Date.now();
  try { out.ip = (await dns.lookup(host)).address; } catch (e) { out.error = `DNS : ${e.code || e.message}`; return out; }
  try {
    const res = await Promise.race([
      new Promise((ok, ko) => mc.ping({ host, port }, (e, r) => (e ? ko(e) : ok(r)))),
      new Promise((_, ko) => setTimeout(() => ko(new Error('delai depasse (8 s)')), 8000)),
    ]);
    out.ok = true;
    out.latency = typeof res.latency === 'number' ? res.latency : Date.now() - t0;
    out.version = res.version && res.version.name;
    out.protocol = res.version && res.version.protocol;
    out.players = res.players ? { online: res.players.online, max: res.players.max } : null;
    out.motd = chatText(res.description).trim().slice(0, 200);
  } catch (e) { out.error = e.code || e.message; }
  return out;
}
module.exports = { test };
