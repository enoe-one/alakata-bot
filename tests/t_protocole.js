// Paquet de demarrage du vol en elytres (bug : 'start_elytra_flying' inconnu en 26.x => action 0 => expulsion) + garde-fou
const mc = require('minecraft-protocol');
const { ROOT, Vec3, makeWorld, makeBot } = require('./mock');
const elytra = require(ROOT + 'modules/elytra');
const res = {};
(async () => {
  const w = makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')); const bot = makeBot(w, { items: [{ name: 'firework_rocket', count: 8 }], slots: [[6, 'elytra']] });
  const written = []; bot._client = { write: (n, p) => written.push([n, p]) }; bot.entity.id = 7; bot.entity.position = new Vec3(0.5, 90, 0.5); bot.entity.onGround = false;
  elytra.init(bot);
  const name = elytra._elytraActionName();
  await elytra._startElytra();
  const ser = mc.createSerializer({ state: 'play', isServer: false, version: '26.1.2' });
  const bytes = [...ser.createPacketBuffer({ name: 'entity_action', params: written[0][1] })];
  const ancien = [...ser.createPacketBuffer({ name: 'entity_action', params: { entityId: 7, actionId: 'start_elytra_flying', jumpBoost: 0 } })];
  res['1_paquet'] = { nom_lu_dans_le_protocole: name === 'start_fall_flying', paquet_envoye: written.length === 1 && written[0][0] === 'entity_action' && written[0][1].actionId === 'start_fall_flying',
    action_6_sur_le_fil: bytes[2] === 6, ancien_nom_donnait_stop_sleeping: ancien[2] === 0 };
  // garde-fou : apres une expulsion liee a ce paquet, plus aucun envoi
  const avant = written.length; elytra.markBroken('test'); let refuse = false; try { await elytra._startElytra(); } catch { refuse = true; }
  res['2_garde_fou'] = { desactive: elytra.isBroken() === 'test', canFly_faux: elytra.canFly() === false, aucun_paquet_envoye: written.length === avant && refuse };
  // mauvaises conditions : au sol, pas d'elytres
  console.log(JSON.stringify(res, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS PROTOCOLE OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
