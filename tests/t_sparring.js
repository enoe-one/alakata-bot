// !training : sparring contre un joueur (meme god), arret sur totem / !stop / securites
const EventEmitter = require('events');
const { ROOT, Vec3, makeWorld, makeBot } = require('./mock');
const config = require(ROOT + 'config'); const combat = require(ROOT + 'modules/combat'); const coach = require(ROOT + 'modules/coach'); const sparring = require(ROOT + 'modules/sparring');
const survival = require(ROOT + 'modules/survival'); const elytra = require(ROOT + 'modules/elytra'); const commands = require(ROOT + 'modules/commands');
const res = {}; const realNow = Date.now.bind(Date); const real = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('WATCHDOG', JSON.stringify(res)); process.exit(2); }, 60000);
(async () => {
  const bot = makeBot(makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')), { items: [{ name: 'diamond_sword', count: 1 }] });
  const em = new EventEmitter(); bot.on = (e, f) => em.on(e, f); bot.once = (e, f) => em.once(e, f); bot.removeListener = (e, f) => em.removeListener(e, f); bot.emit = (e, ...a) => em.emit(e, ...a); bot._client = new EventEmitter();
  const mk = (id, name, z) => ({ id, type: 'player', username: name, name: 'player', position: new Vec3(0.5, 65, z), height: 1.8, equipment: [] });
  const god = mk(5, 'enoe_one', -3); const steve = mk(6, 'Steve', -4); const bob = mk(7, 'Bob', -5);
  bot.entities[5] = god; bot.entities[6] = steve; bot.entities[7] = bob;
  bot.players = { enoe_one: { username: 'enoe_one', entity: god }, Steve: { username: 'Steve', entity: steve }, Bob: { username: 'Bob', entity: bob } };
  const si = global.setInterval; global.setInterval = () => 0; survival.init(bot); elytra.init(bot); combat.init(bot); sparring.init(bot, { combat, coach }); commands.init(bot); global.setInterval = si;
  bot.heldItem = bot._inv[0]; const chat = (u, m) => { bot.emit('chat', u, m); };
  const nom = () => { const t = combat.getTarget(); return t && t.username; };

  // 1) un god reste protege hors sparring ; le sparring peut le cibler
  const refuse = combat.start(god, 'test') === false && !combat.isBusy();
  const r = sparring.start('enoe_one', 5);
  res['1_god'] = { refuse_hors_sparring: refuse, sparring_demarre: r.ok === true, cible_le_god: combat.isBusy() && nom() === 'enoe_one', actif: sparring.isActive() };

  // 2) arret : totem du joueur (statut 35), pas sur un autre statut ni un autre joueur
  bot._client.emit('entity_status', { entityId: 5, entityStatus: 2 }); const encore = sparring.isActive();
  bot._client.emit('entity_status', { entityId: 6, entityStatus: 35 }); const autreJoueur = sparring.isActive();
  bot._client.emit('entity_status', { entityId: 5, entityStatus: 35 });
  res['2_totem_du_joueur'] = { autre_statut_ignore: encore, totem_d_un_autre_ignore: autreJoueur, arret_au_totem: sparring.isActive() === false, combat_stoppe: combat.isBusy() === false };

  // 3) arret : mon propre totem
  sparring.start('Steve', 5); bot._client.emit('entity_status', { entityId: 1, entityStatus: 35 });
  res['3_mon_totem'] = { arret: sparring.isActive() === false && combat.isBusy() === false };

  // 4) !stop / !sotp dans le chat : le partenaire (meme non-god) arrete, un tiers non
  sparring.start('Steve', 5); chat('Bob', '!stop'); const tiers = sparring.isActive(); await real(600); chat('Steve', '!sotp'); const partenaire = sparring.isActive();
  sparring.start('Steve', 5); chat('enoe_one', '!stop'); const godStop = sparring.isActive();
  sparring.start('Steve', 5); await real(600); chat('Steve', '!arret'); const arret = sparring.isActive();
  res['4_chat'] = { tiers_ignore: tiers === true, partenaire_sotp: partenaire === false, god_stop: godStop === false, arret_aussi: arret === false, combat_stoppe: combat.isBusy() === false,
    detecte: sparring.isStopMessage('stop') && sparring.isStopMessage('sotp') && sparring.isStopMessage('arrête') && !sparring.isStopMessage('stoppe pas moi') };

  // 5) securites : PV bas, temps ecoule, joueur mort, refus (PV < 14, joueur absent)
  sparring.start('Steve', 5); bot.health = 5; sparring._tick(); const pv = sparring.isActive(); bot.health = 20;
  sparring.start('Steve', 1); Date.now = () => realNow() + 61000; sparring._tick(); const temps = sparring.isActive(); Date.now = realNow;
  sparring.start('Steve', 5); bot.emit('entityDead', steve); const mort = sparring.isActive();
  bot.health = 10; const faible = sparring.start('Steve', 5).ok; bot.health = 20; const absent = sparring.start('Nobody', 5).ok;
  res['5_securites'] = { pv_bas: pv === false, temps_ecoule: temps === false, joueur_mort: mort === false, refus_si_peu_de_pv: faible === false, refus_joueur_absent: absent === false };

  // 6) statistiques : coups donnes / recus
  sparring.start('Steve', 5); bot.emit('entityHurt', steve); bot.emit('entityHurt', steve); bot.emit('entityHurt', bot.entity); const st = sparring.status(); sparring.stop('test');
  res['6_stats'] = { coups_donnes: st.hitsOn === 2, coups_recus: st.hitsTaken === 1 };

  console.log(JSON.stringify(res, null, 1));
  const ok = Object.values(res).every((g) => Object.values(g).every(Boolean));
  console.log(ok ? 'TOUS LES TESTS SPARRING OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
})();
