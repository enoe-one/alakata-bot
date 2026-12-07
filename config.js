/**
 * ALAKATA (asta-bot) - configuration
 * Chaque valeur peut etre surchargee par une variable d'environnement (utile sur Railway).
 */
const env = process.env;
const list = (s, d) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : d);
const onRailway = !!env.PORT; // Railway (et la plupart des hebergeurs) fournit PORT

module.exports = {
  // ─── CONNEXION ────────────────────────────────────────────
  host: env.MC_HOST || 'srv1.serv-mc.fr',        // domaine SANS le port
  port: Number(env.MC_PORT) || 25537,            // port SEPARE
  username: env.MC_USERNAME || 'Alakata',
  auth: env.MC_AUTH || 'offline',                // 'offline' = serveur crack
  // Mineflayer supporte officiellement 26.1.x (pas encore 26.2) : voir README.
  version: env.MC_VERSION === 'auto' ? false : (env.MC_VERSION || '26.1.2'),

  // Si le serveur utilise AuthMe / un plugin de login
  authme: { enabled: env.AUTHME === 'true', password: env.AUTHME_PASSWORD || 'ChangeMoiVite123' },

  // ─── COMMANDES ────────────────────────────────────────────
  prefix: '!',                                   // pas "/" : le serveur l'intercepte
  replyMode: env.REPLY_MODE || 'whisper',        // 'whisper' ou 'chat'

  // Reconnexion automatique (modifiable depuis le panel)
  autoReconnect: env.AUTO_RECONNECT !== 'false',
  reconnectDelay: Number(env.RECONNECT_DELAY) || 8000,

  // ─── LISTES ───────────────────────────────────────────────
  godList: list(env.GOD_LIST, ['enoe_one', 'g0dguy', 'Tyty49', 'Smilgent']),

  // ─── COMBAT ───────────────────────────────────────────────
  attackRange: 3.0,
  attackCooldown: 640,
  strafe: true,
  useBow: true,
  usePotions: true,
  eatBelowHealth: 12,

  // ─── SURVIE ───────────────────────────────────────────────
  eatBelowFood: 14,

  // ─── PATROUILLE / PROTECTION ──────────────────────────────
  alertRadius: 20,
  protectFollowDistance: 4,
  protectMobRadius: 8,
  protectLeash: 16,

  // ─── PANEL WEB ────────────────────────────────────────────
  webPort: Number(env.PORT) || 3000,
  // En local : 127.0.0.1 (invisible depuis l'exterieur). Sur Railway : 0.0.0.0 + mot de passe OBLIGATOIRE.
  webHost: env.WEB_HOST || (onRailway ? '0.0.0.0' : '127.0.0.1'),
  panelPassword: env.PANEL_PASSWORD || '',

  // Textures de la vue 3D : lues dans ton Minecraft installe (detection auto en local).
  // Sur Railway il n'y a pas de Minecraft : textures procedurales.
  mcJar: env.MC_JAR || '',
  // Dossier de textures a importer (voir textures/LISEZMOI.txt). Defaut : ./textures
  texturesDir: env.TEXTURES_DIR || '',

  // Dossier de sauvegarde des listes safe/kill (sur Railway : un Volume, ex. /data)
  dataDir: env.DATA_DIR || '',
};
