const { ROOT, Vec3, makeWorld, makeBot, logs } = require('./mock');
const mining = require(ROOT + 'modules/mining');
const combat = require(ROOT + 'modules/combat'); void combat;
const res = {};
setTimeout(() => { console.log('WATCHDOG partiel:', JSON.stringify(res)); process.exit(2); }, 80000);
const ground = (x, y, z) => (y < 64 ? 'stone' : 'air');
const run = async (name, world, bot, input, qty, opts) => { logs.length = 0; mining.init(bot); const t0 = Date.now(); await mining.mine(input, qty, opts); res[name] = { mined: mining.getInfo().mined, digs: bot._calls.dig.length, ramasses: bot._calls.picked || 0, ms: Date.now() - t0, log: logs.filter((l) => l.startsWith('mine:')).slice(-3) }; };

(async () => {
  console.log('resolveTargets:', JSON.stringify({ diamant: mining.resolveTargets(require('./mock').makeBot(makeWorld(ground)), 'diamant'), fer: mining.resolveTargets(makeBot(makeWorld(ground)), 'fer'), bois: mining.resolveTargets(makeBot(makeWorld(ground)), 'bois').length, lapis: mining.resolveTargets(makeBot(makeWorld(ground)), 'lapis'), nope: mining.resolveTargets(makeBot(makeWorld(ground)), 'zzz'), debris: mining.resolveTargets(makeBot(makeWorld(ground)), 'debris') }));

  // A) 3 diamants (dont un deepslate) a proximite, pioche en fer
  let w = makeWorld(ground); w.set(3, 63, 0, 'diamond_ore'); w.set(3, 62, 1, 'deepslate_diamond_ore'); w.set(-2, 63, 2, 'diamond_ore');
  let b = makeBot(w, { items: ['iron_pickaxe'], vision: 12 }); await run('A_3_diamants', w, b, 'diamant', 3);

  // B) minerai colle a de la lave : ignore, les autres sont mines
  w = makeWorld(ground); w.set(2, 63, 0, 'diamond_ore'); w.set(3, 63, 0, 'lava'); w.set(-5, 63, 0, 'diamond_ore');
  b = makeBot(w, { items: ['iron_pickaxe'], vision: 12 }); await run('B_lave_a_cote', w, b, 'diamond_ore', 1); res.B_lave_a_cote.proche_de_la_lave_intact = w.get(2, 63, 0) === 'diamond_ore'; res.B_lave_a_cote.autre_mine = w.get(-5, 63, 0) === 'air';

  // C) pioche en bois : diamant impossible
  w = makeWorld(ground); w.set(3, 63, 0, 'diamond_ore');
  b = makeBot(w, { items: ['wooden_pickaxe'], vision: 12 }); await run('C_pioche_trop_faible', w, b, 'diamond_ore', 1); res.C_pioche_trop_faible.diamant_intact = w.get(3, 63, 0) === 'diamond_ore';

  // D) rien en vue : galerie vers le nord, minerai visible a 6 blocs seulement
  w = makeWorld((x, y, z) => (y < 41 ? 'stone' : y >= 41 && y <= 42 && x === 0 && z >= 1 ? 'air' : y <= 42 ? 'stone' : 'air'));
  w.set(0, 41, 0, 'air'); w.set(0, 42, 0, 'air'); w.set(0, 41, -9, 'coal_ore');
  b = makeBot(w, { items: ['stone_pickaxe'], vision: 6 }); b.entity.position = new Vec3(0.5, 41, 0.5);
  await run('D_exploration', w, b, 'charbon', 1, { maxMinutes: 1 }); res.D_exploration.cases_creusees = b._calls.dig.length;

  // E) galerie : danger de lave devant -> change de direction
  w = makeWorld((x, y, z) => (y < 41 ? 'stone' : y <= 42 ? 'stone' : 'air')); w.set(0, 41, 0, 'air'); w.set(0, 42, 0, 'air');
  w.set(0, 41, -3, 'lava');
  b = makeBot(w, { items: ['stone_pickaxe'], vision: 6 }); b.entity.position = new Vec3(0.5, 41, 0.5);
  setTimeout(() => mining.stop(), 1500); await run('E_lave_devant', w, b, 'charbon', 1, { maxMinutes: 1 });
  res.E_lave_devant.lave_creusee = w.get(0, 41, -3) !== 'lava';
  res.E_lave_devant.danger_signale = logs.some((l) => /Danger devant/.test(l));

  console.log(JSON.stringify(res, null, 1)); process.exit(0);
})();
