// Faux bot + faux monde pour tester les modules sans serveur Minecraft
const ROOT = require('path').resolve(__dirname, '..') + '/';
const { Vec3 } = require(ROOT + 'node_modules/vec3');
const mcData = require(ROOT + 'node_modules/minecraft-data')('26.1.2');
const logMod = require(ROOT + 'modules/log');

const logs = [];
logMod.bus.on('log', (e) => logs.push(`${e.type}:${e.msg}`));

function makeWorld(fn) { // fn(x,y,z) -> nom de bloc ; surcharges possibles via set()
  const over = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  return {
    get: (x, y, z) => (over.has(key(x, y, z)) ? over.get(key(x, y, z)) : fn(x, y, z)),
    set: (x, y, z, n) => over.set(key(x, y, z), n),
    over,
  };
}

function makeBot(world, opts = {}) {
  const calls = { attack: [], look: [], activate: 0, equip: [], controls: {}, goals: [], dig: [], chat: [], elytraFly: 0 };
  const inv = (opts.items || []).map((n) => (typeof n === 'string' ? { name: n, count: 1 } : n)).map((i) => ({ ...i, type: (mcData.itemsByName[i.name] || {}).id }));
  const slots = new Array(46).fill(null);
  (opts.slots || []).forEach(([i, n]) => { slots[i] = { name: n, count: 1, type: (mcData.itemsByName[n] || {}).id }; });
  const bot = {
    username: 'alakata', version: '26.1.2', health: 20, food: 20, registry: mcData, world: {},
    entity: { id: 1, position: new Vec3(0.5, 65, 0.5), velocity: new Vec3(0, 0, 0), yaw: 0, pitch: 0, onGround: true, isInWater: false, effects: {}, elytraFlying: false },
    game: { dimension: opts.dimension || 'overworld' }, fireworkRocketDuration: 0,
    heldItem: null, players: {}, entities: {}, _calls: calls, _inv: inv, _slots: slots,
    inventory: { slots, items: () => inv, emptySlotCount: () => 20 },
    pathfinder: {
      setGoal: (g) => calls.goals.push(g ? `${g.constructor.name}` : null),
      goto: async (g) => { const t = g.pos || g; bot.entity.position = new Vec3((t.x ?? 0) + 0.5, (t.y ?? 0) + (g.constructor.name === 'GoalLookAtBlock' ? 1 : 0), (t.z ?? 0) + 0.5);
        for (const [id, e] of Object.entries(bot.entities)) if (e.name === 'item' && e.position.distanceTo(bot.entity.position) < 2.2) { delete bot.entities[id]; calls.picked = (calls.picked || 0) + 1; } },
      bestHarvestTool: () => inv.find((i) => /pickaxe/.test(i.name)) || null,
    },
    blockAt(v) {
      const x = Math.floor(v.x), y = Math.floor(v.y), z = Math.floor(v.z);
      const name = world.get(x, y, z); const def = mcData.blocksByName[name] || { name, harvestTools: undefined, id: -1 };
      const empty = name === 'air' || name === 'lava' || name === 'water';
      return { name, position: new Vec3(x, y, z), boundingBox: empty ? 'empty' : 'block', harvestTools: def.harvestTools, type: def.id };
    },
    findBlocks({ matching, maxDistance, count }) {
      const out = []; const R = Math.min(maxDistance, opts.vision || 48); const p = bot.entity.position.floored();
      for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) for (let z = -R; z <= R; z++) {
        const n = world.get(p.x + x, p.y + y, p.z + z); const d = mcData.blocksByName[n];
        if (d && matching.includes(d.id) && Math.hypot(x, y, z) <= R) out.push(new Vec3(p.x + x, p.y + y, p.z + z));
      }
      return out.slice(0, count);
    },
    async dig(b) { calls.dig.push(b.name); world.set(b.position.x, b.position.y, b.position.z, 'air'); bot.entities[`d${calls.dig.length}`] = { id: 1000 + calls.dig.length, name: 'item', position: b.position.offset(0.5, 0.2, 0.5) }; },
    async equip(item, dest) { calls.equip.push(`${item.name}>${dest}`); if (dest === 'hand') bot.heldItem = item; else if (dest === 'off-hand') slots[45] = item; else if (dest === 'torso') { const old = slots[6]; const k = inv.indexOf(item); if (k >= 0) inv.splice(k, 1); if (old) inv.push({ ...old, type: (mcData.itemsByName[old.name] || {}).id }); slots[6] = item; } },
    setControlState(c, v) { calls.controls[c] = v; if (c === 'jump' && v && bot.entity.onGround) { bot.entity.velocity.y = 0.42; bot.entity.onGround = false; } },
    getControlState: (c) => !!calls.controls[c],
    attack: (e) => calls.attack.push({ t: Date.now(), name: e.username || e.name, held: bot.heldItem && bot.heldItem.name, vy: bot.entity.velocity.y, y: bot.entity.position.y }),
    async look(yaw, pitch) { bot.entity.yaw = yaw; bot.entity.pitch = pitch; calls.look.push({ yaw, pitch }); },
    async lookAt(p) { const d = p.minus(bot.entity.position); bot.entity.yaw = Math.atan2(-d.x, -d.z); },
    activateItem() { calls.activate++; if (bot.heldItem && bot.heldItem.name === 'wind_charge') { bot.entity.velocity.y = 1.3; bot.entity.onGround = false; } if (bot.heldItem && bot.heldItem.name === 'firework_rocket') bot.fireworkRocketDuration = 30; },
    deactivateItem() {}, async consume() {}, chat: (m) => calls.chat.push(m), on() {}, once() {},
    async elytraFly() { if (bot.entity.onGround) throw new Error('Unable to fly from ground'); calls.elytraFly++; bot.entity.elytraFlying = true; },
  };
  // physique minimale (saut / chute) ; sol = premier bloc solide en dessous
  bot._physics = (dt = 0.05) => {
    const e = bot.entity; if (e.elytraFlying) return;
    const groundY = (() => { for (let y = Math.floor(e.position.y); y > -64; y--) { const n = world.get(Math.floor(e.position.x), y, Math.floor(e.position.z)); if (n !== 'air' && n !== 'lava' && n !== 'water') return y + 1; } return -64; })();
    if (bot._calls.controls.forward) { e.position.x += -Math.sin(e.yaw) * 0.25; e.position.z += -Math.cos(e.yaw) * 0.25; }
    if (!e.onGround) { e.position.y += e.velocity.y; e.velocity.y = (e.velocity.y - 0.08) * 0.98; if (e.position.y <= groundY) { e.position.y = groundY; e.velocity.y = 0; e.onGround = true; } }
    else if (e.position.y > groundY + 0.01) e.onGround = false;
  };
  return bot;
}
module.exports = { ROOT, Vec3, mcData, makeWorld, makeBot, logs };
