/**
 * Decisions "pures" (sans acces au bot) : faciles a tester et a regler.
 * Conventions Mineflayer : direction de regard = (-sin(yaw)cos(pitch), sin(pitch), -cos(yaw)cos(pitch)),
 * donc pitch > 0 = regarder vers le HAUT.
 */

// ---------- armes ----------
// [degats approx., delai entre deux coups en ms] (vitesse d'attaque : epee 1.6, hache 0.8-1.0, masse 0.6, trident 1.1)
const WEAPON = {
  netherite_sword: [8, 625], diamond_sword: [7, 625], iron_sword: [6, 625], stone_sword: [5, 625], golden_sword: [4, 625], wooden_sword: [4, 625],
  netherite_axe: [10, 1000], diamond_axe: [9, 1000], iron_axe: [9, 1111], stone_axe: [9, 1250], golden_axe: [7, 1000], wooden_axe: [7, 1250],
  mace: [6, 1667], trident: [9, 909],
};
const MELEE = Object.keys(WEAPON).filter((n) => n !== 'mace' && n !== 'trident');
const weaponCooldown = (name) => (WEAPON[name] ? WEAPON[name][1] : 300);
const isAxe = (n) => /_axe$/.test(n || '');

// Meilleure arme de melee (hors masse). Contre un bouclier, la hache est preferee (elle le desactive).
function bestMelee(names, { preferAxe = false } = {}) {
  let best = null; let bestV = -1;
  for (const n of names) {
    if (!MELEE.includes(n)) continue;
    const [dmg, cd] = WEAPON[n];
    let v = (dmg / cd) * 1000;
    if (preferAxe && isAxe(n)) v += 100;
    if (v > bestV) { best = n; bestV = v; }
  }
  return best;
}

// ---------- arc : visee avec anticipation ----------
// shooter/target : positions {x,y,z} (shooter = oeil), vel = vitesse de la cible en blocs/tick, charge 0..1.
// Arc plein : fleche a ~3 blocs/tick, gravite 0.05/tick, frottement 0.99/tick.
function leadAim(shooter, target, vel = { x: 0, y: 0, z: 0 }, charge = 1) {
  const speed = 3.0 * Math.max(0.2, Math.min(1, charge));
  let t = 0; let tx = target.x; let ty = target.y; let tz = target.z;
  for (let i = 0; i < 4; i++) {                       // quelques iterations : temps de vol <-> position future
    const d = Math.hypot(tx - shooter.x, ty - shooter.y, tz - shooter.z);
    t = Math.min(40, d / (speed * 0.96));
    tx = target.x + vel.x * t; tz = target.z + vel.z * t; ty = target.y + Math.max(-1.5, vel.y) * Math.min(t, 6);
  }
  ty += 0.5 * 0.05 * t * t;                           // on vise plus haut pour compenser la chute
  return { x: tx, y: ty, z: tz, ticks: t };
}

// ---------- masse ----------
// Smash : il faut tomber d'au moins 1.5 bloc. Bonus de degats : +4/bloc (3 premiers), +2/bloc (5 suivants), +1/bloc ensuite.
const maceSmashReady = (fall) => fall >= 1.5;
function maceBonus(fall) {
  if (fall < 1.5) return 0;
  return 4 * Math.min(fall, 3) + 2 * Math.min(Math.max(fall - 3, 0), 5) + Math.max(fall - 8, 0);
}

// ---------- equipement / menace ----------
const ARMOR_W = { netherite: 4, diamond: 3.2, iron: 2, chainmail: 1.5, golden: 1.2, leather: 0.8, turtle: 1 };
const PARTS = ['helmet', 'chestplate', 'leggings', 'boots'];
function gearScore(names) {
  let s = 0;
  for (const n of names) {
    if (!n) continue;
    for (const [mat, w] of Object.entries(ARMOR_W)) if (PARTS.some((p) => n === `${mat}_${p}`)) s += w;
    if (WEAPON[n]) s += WEAPON[n][0] / 2;
    if (n === 'totem_of_undying') s += 2;
  }
  return s;
}
const hasShield = (names) => names.some((n) => n === 'shield');

// Faut-il se replier ? (uniquement en mode prudent)
function shouldFlee({ hp, hasTotem, hasHeal, cautious, fleeBelow, enemyScore = 0, myScore = 0 }) {
  if (!cautious) return false;
  if (hp > fleeBelow) return false;
  if (hasTotem) return false;                     // le totem nous sauvera une fois
  if (!hasHeal) return true;                      // rien pour se soigner : on se replie
  return enemyScore > myScore * 1.3;              // sinon on se replie seulement si l'ennemi est nettement mieux equipe
}

// Faut-il sauter pour franchir un obstacle devant soi ? (fournir 3 blocs : pieds / tete / au-dessus de la tete, devant)
function needsJump({ feetSolid, headSolid, aboveSolid }) { return feetSolid && !headSolid && !aboveSolid; }

// ---------- elytres : pilotage ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/**
 * Entree : pos, vel (blocs/tick), target, agl (hauteur au-dessus du sol), clearance (distance libre devant, blocs),
 *          hasFirework, fireworkActive, durabilityLow, cruiseAgl
 * Sortie : { yaw, pitch, firework, phase }
 */
function elytraSteer(i) {
  const cruiseAgl = i.cruiseAgl || 20;
  const dx = i.target.x - i.pos.x, dz = i.target.z - i.pos.z;
  const hdist = Math.hypot(dx, dz);
  // juste au-dessus de la cible, l'angle n'a plus de sens : on garde le cap actuel (evite de tourner en rond)
  const yaw = hdist < 3 && typeof i.yaw === 'number' ? i.yaw : Math.atan2(-dx, -dz);
  const hs = Math.hypot(i.vel.x, i.vel.z); // vitesse horizontale (blocs/tick)
  const canBoost = i.hasFirework && !i.fireworkActive;
  const out = (phase, pitch, firework = false) => ({ yaw, pitch: clamp(pitch, -1.2, 1.2), firework: !!firework, phase });
  // regulateur de descente : vise une vitesse verticale douce (jamais de remontee en piquet)
  const sink = (want) => clamp((want - i.vel.y) * 1.2, -0.3, 0.45);

  if (i.rescue) {                                                                                // parachute : on garde le cap et on descend en douceur
    const ry = typeof i.yaw === 'number' ? i.yaw : yaw;
    const o = (phase, pitch) => ({ yaw: ry, pitch: clamp(pitch, -1.2, 1.2), firework: false, phase });
    if (i.vel.y < -0.9 && i.agl > 6) return o('recover', 0.55);
    if (i.agl < 14 || i.durabilityLow) return o('flare', sink(-0.25));
    if (i.clearance < 15) return o('avoid', 0.5);
    return o('glide', sink(-0.5));
  }
  if (i.vel.y < -0.9 && i.agl > 6) return out('recover', 0.55);                                   // chute : on redresse
  // pres du sol : descente douce, sauf au decollage (loin de la cible et on ne chute pas) ou il faut monter
  if ((i.agl < 5 && (hdist < 40 || i.vel.y < -0.3)) || (i.durabilityLow && i.agl < 12)) return out('flare', sink(-0.2));
  if (hdist < 25 && i.agl < 14) {                                                                 // zone d'atterrissage
    if (hdist < 8 && i.agl > 8) return out('descend', -0.45);                                     // trop haut au-dessus de la cible : on pique
    return out('flare', sink(-0.25));
  }
  if (i.clearance < 22) return out('avoid', 0.75, canBoost && hs < 1.0);                          // obstacle devant : on monte
  if (hdist < 35) {                                                                               // approche : descente progressive
    const drop = i.pos.y - (i.target.y + 3);
    const slope = Math.atan2(Math.max(drop, 0), Math.max(hdist, 1));
    return out('approach', hs < 0.5 ? -0.4 : -clamp(slope, 0.05, 0.7));
  }
  if (i.agl < cruiseAgl - 5) return out('climb', 0.5, canBoost && (hs < 1.2 || i.agl < 10));    // trop bas : on monte
  if (hs < 0.65) return out('speedup', i.agl < 12 ? -0.1 : -0.35, canBoost && i.agl >= 8);        // trop lent : on pique pour reprendre de la vitesse
  return out('cruise', -0.08, canBoost && hs < 0.9);                                              // croisiere
}

// ---------- elytres + masse : monter au-dessus de la cible, piquer, frapper, remonter ----------
/**
 * Entree : mode ('climb'|'dive'|'recover'), pos, vel (blocs/tick), target (point vise), yaw, agl, clearance,
 *          hasFirework, fireworkActive, diveHeight (hauteur voulue au-dessus de la cible)
 * Sortie : { mode (suivant), phase, yaw, pitch, firework }   (pitch > 0 = vers le haut)
 */
function maceDiveSteer(i) {
  const diveH = i.diveHeight || 35;
  const dx = i.target.x - i.pos.x, dz = i.target.z - i.pos.z;
  const hdist = Math.hypot(dx, dz);
  const yawT = hdist < 1.5 && typeof i.yaw === 'number' ? i.yaw : Math.atan2(-dx, -dz);
  const yawKeep = typeof i.yaw === 'number' ? i.yaw : yawT;
  const hs = Math.hypot(i.vel.x, i.vel.z);
  const above = i.pos.y - i.target.y;
  const canBoost = i.hasFirework && !i.fireworkActive;
  const res = (mode, phase, pitch, yaw, firework = false) => ({ mode, phase, yaw, pitch: clamp(pitch, -1.5, 1.3), firework: !!firework });
  const aimPitch = () => Math.atan2(i.target.y + 0.9 - i.pos.y, Math.max(hdist, 0.4));

  if (i.mode === 'recover') {                                                    // apres un coup (ou un rate) : on remonte
    if (i.vel.y > 0.15 || above > 12) return res('climb', 'climb', 0.6, yawKeep, canBoost && i.vel.y < 0.3);
    return res('recover', 'pull', 0.9, yawKeep, canBoost && i.vel.y < 0.15);
  }
  if (i.mode === 'dive') {
    // rate (on est descendu au niveau de la cible sans la toucher) ou sol proche alors qu'on est encore loin d'elle : on remonte
    if (above < 1.5 || (i.agl < 6 + Math.max(0, -i.vel.y) * 2 && hdist > 8)) return res('recover', 'pull', 0.85, yawKeep);
    return res('dive', 'dive', aimPitch(), yawT);
  }
  // climb : on gagne de la hauteur au-dessus de la cible, puis on plonge
  if (i.clearance < 22 && hdist > 10) return res('climb', 'avoid', 0.8, yawT, canBoost && hs < 1.0);
  if (above >= diveH && hdist <= Math.max(14, above * 1.15)) return res('dive', 'dive', aimPitch(), yawT);
  if (above < diveH + 4) return res('climb', 'climb', 0.65, hdist < 12 ? yawKeep : yawT, canBoost && (hs < 1.4 || i.vel.y < 0.25));
  if (hs < 0.65) return res('climb', 'speedup', -0.3, yawT, canBoost && above > 15);
  return res('climb', 'approach', -0.06, yawT, canBoost && hs < 0.9);
}

// ---------- bouclier adverse ----------
// names : equipement de la cible ; metadata : metadonnees de l'entite (index 8 = drapeaux d'un LivingEntity, bits 0-1 = main/seconde main utilisee)
function isBlocking(names, metadata) {
  if (!hasShield(names || [])) return false;
  const f = metadata && typeof metadata[8] === 'number' ? metadata[8] : null;
  return f === null ? true : (f & 3) !== 0;                    // inconnu : on suppose qu'il bloque
}

// ---------- perle d'ender : trajectoire ----------
// Vitesse initiale 1,5, frottement 0,99, gravite 0,03 par tick. solidAt(x,y,z) facultatif : la perle s'arrete au premier bloc.
function pearlFlight(from, yaw, pitch, solidAt, stopY) {
  let x = from.x, y = from.y, z = from.z;
  let vx = -Math.sin(yaw) * Math.cos(pitch) * 1.5, vy = Math.sin(pitch) * 1.5, vz = -Math.cos(yaw) * Math.cos(pitch) * 1.5;
  const path = [];
  for (let t = 0; t < 140; t++) {
    x += vx; y += vy; z += vz; vx *= 0.99; vy *= 0.99; vz *= 0.99; vy -= 0.03;
    path.push([x, y, z]);
    if (y < -64 || (solidAt && solidAt(x, y, z)) || (stopY !== undefined && y <= stopY && vy < 0)) break;   // sol, mur ou retombee au niveau de la cible
  }
  return path;
}
// Trouve l'angle pour que la perle retombe pres de `to`. Renvoie { yaw, pitch, miss } ou null si hors de portee (miss > maxMiss).
function pearlAim(from, to, solidAt, maxMiss = 2.5) {
  const yaw = Math.atan2(-(to.x - from.x), -(to.z - from.z));
  let best = null;
  for (let pitch = -0.6; pitch <= 1.25; pitch += 0.01) {
    const path = pearlFlight(from, yaw, pitch, solidAt, to.y);
    const end = path[path.length - 1];
    const miss = Math.hypot(end[0] - to.x, end[1] - to.y, end[2] - to.z);
    if (!best || miss < best.miss) best = { yaw, pitch, miss };
  }
  return best && best.miss <= maxMiss ? best : null;
}

// ---------- Wind Burst : modele de comparaison des niveaux ----------
// Lancer ~ 8 / 16 / 24 blocs (niveaux I/II/III). On simule la montee puis la chute libre (gravite 0,08, frottement 0,98).
// Degats d'un smash = base 6 (reduite par la charge) + bonus de chute (non reduit) ; recharge de la masse = 1,667 s.
function windBurstModel(level, { armor = 20, toughness = 12, density = 0 } = {}) {
  const H = 8 * level;
  let v0 = 0.5; for (; v0 < 6; v0 += 0.005) { let y = 0, v = v0; while (v > 0) { y += v; v = (v - 0.08) * 0.98; } if (y >= H) break; }
  let up = 0; { let v = v0; while (v > 0) { v = (v - 0.08) * 0.98; up++; } }
  let down = 0; { let y = H, v = 0; while (y > 0) { y += v; v = (v - 0.08) * 0.98; down++; } }
  const cycle = up + down;                                                   // ticks entre deux smashs
  const s = Math.min(1, (cycle + 0.5) / 33.3);
  const raw = 6 * (0.2 + 0.8 * s * s) + maceBonus(H) + density * 0.5 * H;
  const red = Math.min(20, Math.max(armor / 5, armor - raw / (2 + toughness / 4))) / 25;   // armure : un gros coup est moins reduit
  const eff = raw * (1 - red);
  return { level, launch: H, cycleSec: +(cycle / 20).toFixed(2), charge: +s.toFixed(2), rawHit: +raw.toFixed(1), effHit: +eff.toFixed(1),
    effDps: +(eff / (cycle / 20)).toFixed(1), missFallDamage: Math.max(0, H - 3) };
}

module.exports = { isBlocking, pearlFlight, pearlAim, windBurstModel, maceDiveSteer, leadAim, WEAPON, MELEE, weaponCooldown, bestMelee, isAxe, maceSmashReady, maceBonus, gearScore, hasShield, shouldFlee, needsJump, elytraSteer };
