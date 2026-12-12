const { ROOT, makeWorld, makeBot } = require('./mock');
const commands = require(ROOT + 'modules/commands'); const mining = require(ROOT + 'modules/mining'); const lists = require(ROOT + 'modules/lists');
const bot = makeBot(makeWorld((x, y, z) => (y < 64 ? 'stone' : 'air')), { items: ['iron_pickaxe'] });
const handlers = {}; bot.on = (e, f) => { handlers[e] = f; }; commands.init(bot);
const say = (m) => handlers.chat('enoe_one', m);
const orig = mining.mine; let asked = null; mining.mine = (n, q) => { asked = [n, q]; };
say('!mine diamant 3'); const r1 = [...bot._calls.chat]; bot._calls.chat.length = 0;
say('!mine zzz'); const r2 = [...bot._calls.chat];
console.log(JSON.stringify({ demande: asked, reponse_ok: r1, reponse_inconnu: r2 }, null, 1)); process.exit(0);
