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
  attackRange: 3.0,                              // portee de frappe (2-6). Vanilla/Paper acceptent jusqu'a ~6 blocs en survie
  attackCooldown: 640,
  aura: false,                                   // kill aura : frappe en continu les cibles valides a portee, meme hors combat actif
  auraMobs: true,                                // l'aura frappe aussi les mobs hostiles
  crits: true,                                   // coups critiques (saut, frappe en descendant, sans sprint)
  wtap: true,                                    // relache le sprint juste apres un coup (plus de recul)
  kite: true,                                    // si portee > 3.4 : garde ses distances pour frapper sans etre touche
  autoOrganize: true,                            // range l'inventaire hors combat : objets de combat dans la barre d'acces rapide
  invMinFree: 3,                                 // nombre de cases gardees libres (la roche commune est jetee)
  useXp: true,                                   // bouteilles d'XP pour reparer l'equipement Mending hors combat
  kickGuard: true,                               // apres une expulsion anti-cheat en combat : desactive des options agressives, palier par palier
  trainForever: true,                            // entrainement permanent sur des mobs hostiles quand le bot est libre (jamais sur un joueur)
  trainRadius: 64,                               // ne s'eloigne pas de plus de N blocs de son point de depart pour s'entrainer
  trainReserve: 3,                               // wind charges / feux d'artifice gardes en reserve pour les vrais combats
  autoTune: true,                                // le coach regle seul stunDelay / diveHeight / wcDelay selon les resultats mesures
  mineDropJunk: true,                            // minage : jette la roche commune quand l'inventaire est presque plein
  stunSlam: true,                                // cible qui bloque : hache (desactive le bouclier) puis smash a la masse
  stunDelay: 100,                                // ms entre le coup de hache et le smash
  chainSmash: true,                              // enchaine les smashs grace au Wind Burst
  windBurst: 0,                                  // 0 = detecte sur la masse ; 1-3 pour forcer le niveau
  windBurstPref: 2,                              // niveau prefere si le bot a plusieurs masses (2 = meilleur compromis PvP)
  useShield: true,                               // utilise un bouclier (main secondaire) quand c'est possible
  shieldMode: 'totem',                           // 'totem' : le totem garde la main secondaire (bouclier seulement sans totem) | 'shield' : bouclier, totem repris sous 9 PV
  usePearls: true,                               // perles d'ender : engagement a distance, fuite, passage d'obstacle
  strafe: true,
  useBow: true,
  usePotions: true,
  useMace: true,                                 // plongeon a la masse (wind charge) si le bot en a
  useElytra: true,
  elytraMace: true,                              // combo elytres + masse : piques sur la cible (necessite masse, elytres, feux d'artifice)
  elytraSwap: true,                              // echange d'armure en vol : plastron (chute libre) -> elytres (on fonce) -> plastron (avant le smash)
  swapDist: 12,                                  // distance a la cible (blocs) a laquelle on remet le plastron avant le smash
  freefallMs: 200,                               // duree de la chute libre apres le premier echange (ms)
  diveHeight: 35,                                // hauteur (blocs) au-dessus de la cible avant de piquer                               // poursuite / parachute en elytres
  cautious: true,                                // se replie quand il va perdre (PV bas, pas de totem ni de soin)
  fleeBelow: 7,                                  // PV sous lesquels il envisage de se replier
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
