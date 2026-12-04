const { EventEmitter } = require('events');
const bus = new EventEmitter();
const history = [];
const stats = { kills: 0, deaths: 0, since: Date.now() };

function log(type, msg) {
  const ts = new Date().toLocaleTimeString('fr-FR');
  console.log(`[${ts}][${type.toUpperCase()}] ${msg}`);
  const entry = { type, msg, ts };
  history.push(entry);
  if (history.length > 150) history.shift();
  bus.emit('log', entry);
}

module.exports = { log, bus, history, stats };
