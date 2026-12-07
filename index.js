/**
 * ALAKATA (asta-bot) - point d'entree
 */
require('./modules/settings'); // applique les reglages sauvegardes avant le reste
const connection = require('./modules/connection');
const web = require('./web/server');
const { log } = require('./modules/log');

process.on('uncaughtException', (e) => log('bot', `Exception non geree : ${e.message}`));
process.on('unhandledRejection', (e) => log('bot', `Promesse rejetee : ${e && e.message ? e.message : e}`));

web.start(connection.getBot, connection);
connection.connect();
