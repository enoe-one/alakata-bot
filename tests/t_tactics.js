const ROOT = require('path').resolve(__dirname, '..') + '/';
const t = require(ROOT + 'modules/tactics');
const ok = []; const ko = [];
const check = (name, cond, extra) => (cond ? ok : ko).push(extra ? `${name} -> ${JSON.stringify(extra)}` : name);

// armes
check('cooldown epee 625', t.weaponCooldown('diamond_sword') === 625);
check('cooldown masse 1667', t.weaponCooldown('mace') === 1667);
check('cooldown poing 300', t.weaponCooldown(undefined) === 300);
check('meilleure arme: epee > hache', t.bestMelee(['iron_axe', 'diamond_sword', 'mace']) === 'diamond_sword', t.bestMelee(['iron_axe', 'diamond_sword', 'mace']));
check('masse jamais choisie en melee normale', t.bestMelee(['mace']) === null);
check('bouclier adverse -> hache', t.bestMelee(['netherite_sword', 'diamond_axe'], { preferAxe: true }) === 'diamond_axe');
check('netherite > diamant', t.bestMelee(['diamond_sword', 'netherite_sword']) === 'netherite_sword');
// masse
check('smash < 1.5 bloc = non', t.maceSmashReady(1.4) === false);
check('smash >= 1.5 = oui', t.maceSmashReady(1.5) === true);
check('bonus 0 sans chute', t.maceBonus(1) === 0);
check('bonus 3 blocs = 12', t.maceBonus(3) === 12, t.maceBonus(3));
check('bonus 8 blocs = 22', t.maceBonus(8) === 22, t.maceBonus(8));
check('bonus 12 blocs = 26', t.maceBonus(12) === 26, t.maceBonus(12));
// menace
const full = ['netherite_helmet', 'netherite_chestplate', 'netherite_leggings', 'netherite_boots', 'netherite_sword'];
check('score equipement complet', t.gearScore(full) === 20, t.gearScore(full));
check('score ignore null', t.gearScore([null, undefined, 'dirt']) === 0);
check('bouclier detecte', t.hasShield(['iron_sword', 'shield']) && !t.hasShield(['iron_sword']));
// fuite
const base = { hp: 5, hasTotem: false, hasHeal: false, cautious: true, fleeBelow: 7, enemyScore: 5, myScore: 5 };
check('fuite: PV bas sans totem ni soin', t.shouldFlee(base) === true);
check('pas de fuite si totem', t.shouldFlee({ ...base, hasTotem: true }) === false);
check('pas de fuite si PV ok', t.shouldFlee({ ...base, hp: 15 }) === false);
check('pas de fuite si mode non prudent', t.shouldFlee({ ...base, cautious: false }) === false);
check('soin dispo + ennemi equivalent = on se bat', t.shouldFlee({ ...base, hasHeal: true }) === false);
check('soin dispo + ennemi bien meilleur = fuite', t.shouldFlee({ ...base, hasHeal: true, enemyScore: 20, myScore: 8 }) === true);
// saut
check('saut: marche d un bloc', t.needsJump({ feetSolid: true, headSolid: false, aboveSolid: false }) === true);
check('pas de saut: mur de 2', t.needsJump({ feetSolid: true, headSolid: true, aboveSolid: false }) === false);
check('pas de saut: plafond bas', t.needsJump({ feetSolid: true, headSolid: false, aboveSolid: true }) === false);
check('pas de saut: rien devant', t.needsJump({ feetSolid: false, headSolid: false, aboveSolid: false }) === false);

// elytres
const S = (o) => t.elytraSteer({ pos: { x: 0, y: 100, z: 0 }, vel: { x: 0, y: 0, z: -1 }, target: { x: 0, y: 70, z: -300 }, agl: 20, clearance: 60, hasFirework: true, fireworkActive: false, ...o });
let r = S({});
check('croisiere: phase', r.phase === 'cruise', r);
check('cible plein nord (-z): yaw 0', Math.abs(r.yaw) < 1e-9, r.yaw);
check('cible a l est (+x): yaw = -90deg', Math.abs(S({ target: { x: 300, y: 70, z: 0 } }).yaw + Math.PI / 2) < 1e-9, S({ target: { x: 300, y: 70, z: 0 } }).yaw);
r = S({ agl: 8 }); check('trop bas: monte (pitch>0) + feu', r.phase === 'climb' && r.pitch > 0 && r.firework === true, r);
r = S({ agl: 8, fireworkActive: true }); check('pas de 2e feu pendant un feu actif', r.firework === false, r);
r = S({ clearance: 10 }); check('obstacle: evite en montant', r.phase === 'avoid' && r.pitch > 0.5, r);
r = S({ target: { x: 0, y: 64, z: -20 } }); check('approche: descend (pitch<0), sans feu', r.phase === 'approach' && r.pitch < 0 && !r.firework, r);
r = S({ target: { x: 0, y: 64, z: -5 }, agl: 7, vel: { x: 0, y: -0.8, z: -1 } }); check('arrondi : si on descend trop vite, on cabre', r.phase === 'flare' && r.pitch > 0.3, r);
r = S({ target: { x: 0, y: 64, z: -5 }, agl: 7, vel: { x: 0, y: 0, z: -1 } }); check('arrondi : jamais de remontee en piquet (pitch <= 0 quand on ne descend pas)', r.phase === 'flare' && r.pitch <= 0, r);
r = S({ target: { x: 0, y: 64, z: -3 }, agl: 12 }); check('trop haut au-dessus de la cible : on pique', r.phase === 'descend' && r.pitch < 0, r);
r = S({ target: { x: 0, y: 64, z: 0 }, yaw: 1.234, agl: 6 }); check('juste au-dessus de la cible : on garde le cap', r.yaw === 1.234, r.yaw);
r = S({ agl: 3, target: { x: 0, y: 70, z: -20 } }); check('descente douce pres du sol (cible proche)', r.phase === 'flare' && r.pitch <= 0.45, r);
r = S({ agl: 3, vel: { x: 0, y: 0.1, z: -0.3 } }); check('decollage : loin de la cible et pas de chute -> on monte', r.phase === 'climb' && r.pitch > 0 && r.firework === true, r);
r = S({ agl: 3, vel: { x: 0, y: -0.6, z: -1 } }); check('loin mais on chute pres du sol -> on freine', r.phase === 'flare' && r.pitch > 0, r);
r = S({ vel: { x: 0, y: -1.3, z: 0 }, agl: 40 }); check('chute rapide: redressement', r.phase === 'recover' && r.pitch > 0, r);
r = S({ vel: { x: 0, y: 0, z: -0.3 }, agl: 22 }); check('trop lent: pique pour reprendre de la vitesse', r.phase === 'speedup' && r.pitch < 0, r);
r = S({ hasFirework: false, agl: 8 }); check('sans feux: monte quand meme mais sans feu', r.firework === false, r);
r = S({ durabilityLow: true, agl: 10 }); check('elytres usees: on se pose', r.phase === 'flare', r);
r = S({ target: { x: 0, y: 64, z: -300 }, agl: 12 }); check('loin de la cible a basse altitude : on monte, on ne se pose pas', r.phase === 'climb', r);
check('pitch borne', Math.abs(S({ clearance: 1 }).pitch) <= 1.2);

const R = (o) => t.elytraSteer({ pos: { x: 0, y: 150, z: 0 }, vel: { x: 0, y: -0.3, z: -0.8 }, target: { x: 0, y: 50, z: 0 }, agl: 100, clearance: 60, hasFirework: false, fireworkActive: false, rescue: true, yaw: 0.7, ...o });
r = R({ vel: { x: 0, y: -1.5, z: 0 } }); check('parachute : chute rapide -> on redresse', r.phase === 'recover' && r.pitch > 0, r);
r = R({}); check('parachute : planer, cap conserve, descente douce', r.phase === 'glide' && r.yaw === 0.7 && r.pitch < 0 && r.firework === false, r);
r = R({ agl: 10, vel: { x: 0, y: -0.7, z: -0.8 } }); check('parachute : pres du sol on freine la descente', r.phase === 'flare' && r.pitch > 0, r);
r = R({ clearance: 8 }); check('parachute : obstacle devant -> on monte', r.phase === 'avoid' && r.pitch > 0, r);
console.log(`OK ${ok.length} | KO ${ko.length}`); if (ko.length) console.log('ECHECS :\n - ' + ko.join('\n - '));
