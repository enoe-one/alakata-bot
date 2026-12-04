/**
 * Minage d'un type de bloc (outil optimal, pathfinder pour s'approcher).
 */
const { goals } = require('mineflayer-pathfinder');
const combat = require('./combat');
const { log } = require('./log');

let bot; let running = false; let abort = false;

function init(b) { bot = b; running = false; abort = false; }

const isActive = () => running;
function stop() { if (running) { abort = true; log('mine', 'Arret du minage demande'); } }

async function mine(blockName, qty = 1) {
  const def = bot.registry.blocksByName[blockName];
  if (!def) return log('mine', `Bloc inconnu : ${blockName}`);
  if (running) return log('mine', 'Un minage est deja en cours');
  running = true; abort = false;
  let done = 0;
  log('mine', `Minage : ${blockName} x${qty}`);

  try {
    while (done < qty && !abort) {
      if (combat.isBusy()) { await new Promise((r) => setTimeout(r, 1000)); continue; }
      const pos = bot.findBlocks({ matching: def.id, maxDistance: 64, count: 1 })[0];
      if (!pos) { log('mine', `Aucun ${blockName} trouve dans un rayon de 64 blocs`); break; }
      const block = bot.blockAt(pos);
      try {
        await bot.pathfinder.goto(new goals.GoalLookAtBlock(pos, bot.world));
        if (bot.pathfinder.bestHarvestTool) {
          const tool = bot.pathfinder.bestHarvestTool(block);
          if (tool) await bot.equip(tool, 'hand');
        }
        await bot.dig(block);
        done++;
        log('mine', `Mine ${done}/${qty} : ${blockName}`);
      } catch (e) {
        log('mine', `Echec minage : ${e.message}`);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  } finally {
    running = false;
    log('mine', `Minage termine (${done}/${qty})`);
  }
}

module.exports = { init, mine, stop, isActive };
