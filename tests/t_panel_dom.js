const ROOT = require('path').resolve(__dirname, '..') + '/';
const { JSDOM, VirtualConsole } = require(ROOT + 'node_modules/jsdom');
const fs = require('fs');
const html = fs.readFileSync(ROOT + 'web/public/index.html', 'utf8');
const errors = []; const emitted = [];
const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/not implemented/i.test(e.message)) errors.push(e.message); });
const handlers = {};
const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost:3000/', virtualConsole: vc, pretendToBeVisual: true,
  beforeParse(w) {
    w.io = () => ({ on: (ev, fn) => { handlers[ev] = fn; }, emit: (...a) => emitted.push(a) });
    w.fetch = () => Promise.resolve({ json: () => Promise.resolve({ ok: true, sources: ['Pack importe (panel)'] }) });
    w.ResizeObserver = class { observe() {} };
    w.HTMLCanvasElement.prototype.getContext = () => null;
    w.addEventListener('error', (e) => errors.push('window.onerror: ' + e.message));
  } });
const w = dom.window; const $ = (id) => w.document.getElementById(id);
const fire = (ev, ...a) => { try { handlers[ev](...a); } catch (e) { errors.push(`handler ${ev}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); } };

const slots = [{ slot: 5, name: 'iron_helmet', count: 1, dur: 80 }, { slot: 36, name: 'diamond_sword', count: 1, dur: 40 }, { slot: 37, name: 'cooked_beef', count: 12, dur: null }, { slot: 45, name: 'totem_of_undying', count: 1, dur: null }];
const state = (conn, extra) => ({ online: true, conn, lists: { godList: ['enoe_one'], safeList: ['bob'], killList: ['steve'] }, stats: { kills: 2, deaths: 1, uptime: 3700 },
  username: 'alakata', version: '26.1.2', hp: 17.5, food: 18, xp: 7, pos: { x: 10.4, y: 64, z: -20.2 }, yaw: 1, dimension: 'overworld', gamemode: 'survival', time: 6000, raining: false, ping: 42,
  held: 'diamond_sword x1', target: 'Steve', targetReason: 'kill liste', patrol: 'actif', protect: null, mining: false, eating: false,
  effects: [{ name: 'speed', level: 2, seconds: 30 }], nearby: [{ name: 'Steve', kind: 'kill', dist: 8.2, dx: 5, dz: 3, dy: 0 }, { name: 'zombie', kind: 'hostile', dist: 12, dx: -6, dz: 4, dy: 0 }],
  slots, combat: { fleeing: false, mace: 'air', elytra: '' }, elytra: { has: true, fireworks: 4, flying: false, active: false, phase: '' }, miningInfo: { active: true, target: 'diamond_ore, deepslate_diamond_ore', mined: 2, qty: 5, phase: 'exploration' }, gear: { elytra: true, fireworks: 4, mace: true, windCharges: 3, totems: 1, gapples: 0, bow: true, arrows: 32, pickaxe: 'iron_pickaxe', sword: 'diamond_sword', waterBucket: false, shield: false }, players: [{ name: 'alakata', ping: 1 }, { name: 'Steve', ping: 60 }, { name: 'bob', ping: 30 }, { name: 'enoe_one', ping: 20 }], ...extra });
const conn = (st, x) => ({ state: st, since: Date.now(), attempts: 0, lastError: '', nextAt: 0, autoReconnect: true, host: 'srv1.serv-mc.fr', port: 25537, version: '26.1.2', username: 'alakata', mcVersion: '26.1.2', ...x });

fire('settings', { useMace: true, useElytra: false, cautious: true, fleeBelow: 9, host: 'srv1.serv-mc.fr', port: 25537, version: '26.1.2', username: 'alakata', 'authme.enabled': true, authmePasswordSet: true, replyMode: 'whisper', autoReconnect: true, reconnectDelay: 8000, strafe: true, useBow: true, usePotions: false, attackCooldown: 640, attackRange: 3, eatBelowHealth: 12, eatBelowFood: 14, alertRadius: 20, protectFollowDistance: 4, protectMobRadius: 8, protectLeash: 16 });
fire('history', [{ type: 'bot', msg: 'Connexion...', ts: '10:00:00' }]);
fire('state', state(conn('online')));
fire('map', { R: 16, rows: [[null]] });
fire('log', { type: 'combat', msg: 'Combat engage -> Steve (kill liste)', ts: '10:00:01' });
fire('log', { type: 'bot', msg: 'Expulse : test', ts: '10:00:02' });
fire('log', { type: 'chat', msg: '<Steve> salut', ts: '10:00:03' });

const out = {};
out.dashboard = { hp: $('tHp').textContent, cible: $('aTarget').textContent, session: $('aSess').textContent, chipSrv: $('cSrv').textContent, radarEntites: $('near').children.length, recent: $('recent').children.length, toasts: $('toasts').children.length };
for (const p of ['inv', 'players', 'missions', 'console', 'conn', 'logs', 'view', 'dash']) {
  w.document.querySelector(`.nav[data-page="${p}"]`).click(); fire('state', state(conn('online')));
}
w.document.querySelector('.nav[data-page="inv"]').click(); fire('state', state(conn('online')));
out.inventaire = { cases: w.document.querySelectorAll('#p-inv .slot').length, items: w.document.querySelectorAll('#p-inv .slot img').length, icone: (w.document.querySelector('#p-inv .slot img') || {}).src };
w.document.querySelector('#hotbar .slot[data-i="36"]').click();
out.selection = $('selbar').textContent.replace(/\s+/g, ' ').trim();
w.document.querySelector('.nav[data-page="players"]').click(); fire('state', state(conn('online')));
out.joueurs = [...$('ptable').querySelectorAll('tr')].map((r) => r.children[0].textContent + ':' + r.querySelector('.b').textContent);
w.document.querySelector('.nav[data-page="conn"]').click();
out.conn_online = { etat: $('cState').textContent, sous: $('cSub').textContent, bConnect: $('bConnect').disabled, bStop: $('bStop').disabled, host: $('sHost').value, port: $('sPort').value, ver: $('sVer').value, auth: $('aEn').checked, placeholder: $('aPw').placeholder.slice(0, 12), slider: w.document.querySelector('[data-s="attackCooldown"]').value, out: w.document.querySelector('[data-s="reconnectDelay"]').parentElement.querySelector('output').textContent };
for (const st of ['connecting', 'waiting', 'offline', 'stopped']) { fire('state', { online: false, conn: conn(st, { nextAt: Date.now() + 5000, lastError: 'ETIMEDOUT' }), lists: state(conn(st)).lists, stats: state(conn(st)).stats }); out['conn_' + st] = { etat: $('cState').textContent, sous: $('cSub').textContent, bConnect: $('bConnect').disabled, bStop: $('bStop').disabled, pastille: $('sDot').className }; }
// formulaires
$('sHost').value = 'play.autre.fr'; $('sPort').value = '25565'; $('sVer').value = ''; $('sUser').value = 'Bot_2';
emitted.length = 0; w.saveServer(true); out.saveServer = emitted.map((a) => a[0] + ':' + JSON.stringify(a[1]));
emitted.length = 0; w.document.querySelector('#p-conn button.pri').click(); w.eval("conn('disconnect')"); out.conn_emit = emitted.map((a) => a.slice(0, 2).join(':'));
// test serveur : reponse simulee
emitted.length = 0; w.testSrv(); const call = emitted.find((a) => a[0] === 'server:test'); out.testSrv_args = call[1];
call[2]({ ok: true, latency: 12, version: 'Paper 26.2', protocol: 776, players: { online: 3, max: 20 }, ip: '1.2.3.4', motd: 'Hello' });
out.testSrv_result = $('tres').textContent.replace(/\s+/g, ' ').trim();
call[2]({ ok: false, error: 'ETIMEDOUT', ip: '1.2.3.4' }); out.testSrv_ko = $('tres').textContent.slice(0, 40);
// missions
w.document.querySelector('.nav[data-page="missions"]').click();
w.document.querySelector('#pmode button[data-m="agressif"]').click(); $('pwp').value = '100 64 200\n150 64 250\nbad line'; emitted.length = 0; w.startPatrol();
out.patrouille = emitted.map((a) => JSON.stringify(a[1]));
// console + logs
w.document.querySelector('.nav[data-page="console"]').click(); $('cmode').value = 'srv'; $('cin').value = 'gamemode creative'; emitted.length = 0; w.sendConsole(); out.console = JSON.stringify(emitted[0][1]);
w.document.querySelector('.nav[data-page="logs"]').click(); w.document.querySelector('#fchips button[data-f="combat"]').click(); out.logs_filtre_combat = $('logs').children.length;
$('lsearch').value = 'zzz'; $('lsearch').dispatchEvent(new w.Event('input')); out.logs_recherche_vide = $('logs').children.length;
out.nouveautes = { combat: $('aCombat').textContent, elytres: $('aElytra').textContent, equipement: [...$('gearTags').children].map((t) => t.textContent), minage: $('mstat').textContent, interrupteurs: ['useMace','useElytra','cautious'].map((k) => k + '=' + w.document.querySelector('[data-s="'+k+'"]').checked), repli_curseur: w.document.querySelector('[data-s="fleeBelow"]').value };
emitted.length = 0; w.document.querySelector('#p-missions .btn.bad[onclick*=atterris]').click(); w.document.getElementById('fx').value = '100'; w.document.getElementById('fy').value = '90'; w.document.getElementById('fz').value = '-200'; w.document.querySelector('#p-missions .btn.pri[onclick*=vole]').click(); out.vol_cmds = emitted.map((a) => a[1].line);
out.erreurs = errors;
console.log(JSON.stringify(out, null, 1));
process.exit(0);
