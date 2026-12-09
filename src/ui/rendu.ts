/**
 * Dessin des composants, des fils et de la plaque sur un Canvas 2D.
 * Toutes les illustrations sont dessinées par programme (aucune image externe).
 */
import {
  CALIBRES_TEMPS,
  CALIBRES_VOLTS,
  Composant,
  GenerateurAlternatif,
  Interrupteur,
  Led,
  MODES_MULTIMETRE,
  Multimetre,
  Oscilloscope,
  Pile,
  Poussoir,
  Resistance,
  Wattmetre,
  onde,
} from '../moteur/composants';
import type { Point } from '../moteur/circuit';
import { formaterValeur as f } from '../moteur/format';
import { BOUTONS_MULTIMETRE, BOUTONS_OSCILLO, ECRAN_OSCILLO, PAS_GRILLE, boiteMonde, versMonde } from './geometrie';

type Ctx = CanvasRenderingContext2D;

export interface OptionsDessin {
  temps: number;
  selectionne?: boolean;
  fantome?: boolean;
  /** Affiche le repère et la valeur au-dessus du composant. */
  etiquettes?: boolean;
}

/* ------------------------------------------------------------------ */
/* Plaque perforée                                                     */
/* ------------------------------------------------------------------ */

/** Assombrit (k < 0) ou éclaircit (k > 0) une couleur #rrggbb. */
export function nuancer(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k),
  );
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function dessinerPlaque(ctx: Ctx, couleur: string, x0: number, y0: number, x1: number, y1: number, zoom: number): void {
  ctx.fillStyle = couleur;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  if (zoom < 0.3) return;
  const r = 2.4;
  // Trous plus sombres sur une plaque claire, plus clairs sur une plaque sombre (thème sombre)
  const [R, V, B] = [1, 3, 5].map((i) => parseInt(couleur.slice(i, i + 2), 16) || 0);
  const claire = 0.299 * R + 0.587 * V + 0.114 * B > 110;
  ctx.fillStyle = nuancer(couleur, claire ? -0.32 : 0.3);
  ctx.beginPath();
  for (let gx = Math.floor(x0 / PAS_GRILLE) * PAS_GRILLE; gx <= x1; gx += PAS_GRILLE) {
    for (let gy = Math.floor(y0 / PAS_GRILLE) * PAS_GRILLE; gy <= y1; gy += PAS_GRILLE) {
      ctx.moveTo(gx + r, gy);
      ctx.arc(gx, gy, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();
}

/* ------------------------------------------------------------------ */
/* Outils                                                              */
/* ------------------------------------------------------------------ */

function rectArrondi(ctx: Ctx, x: number, y: number, l: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, l, h, r);
}

function patte(ctx: Ctx, pts: [number, number][], couleur = '#9aa0a6', largeur = 3): void {
  ctx.strokeStyle = couleur;
  ctx.lineWidth = largeur;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
  ctx.stroke();
}

function douille(ctx: Ctx, x: number, y: number, couleur: string): void {
  ctx.fillStyle = couleur;
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.arc(x, y, 4.5, 0, Math.PI * 2);
  ctx.fill();
}

/** Fumée qui s'élève d'un composant détruit (dessinée dans le repère de la plaque). */
function fumee(ctx: Ctx, p: Point, t: number): void {
  for (let k = 0; k < 4; k++) {
    const phase = (t * 0.5 + k / 4) % 1;
    ctx.fillStyle = `rgba(90,90,90,${0.45 * (1 - phase)})`;
    ctx.beginPath();
    ctx.arc(p.x + Math.sin((phase + k) * 5) * 6, p.y - 10 - phase * 40, 4 + phase * 9, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ------------------------------------------------------------------ */
/* Composants                                                          */
/* ------------------------------------------------------------------ */

/**
 * Dessine un composant. Le contexte doit être dans le repère de la plaque.
 * Les textes sont tracés droits (non tournés) grâce à `ecrire`.
 */
export function dessinerComposant(ctx: Ctx, c: Composant, o: OptionsDessin): void {
  const base = ctx.getTransform();
  const ecrire = (texte: string, lx: number, ly: number, police: string, couleur: string, align: CanvasTextAlign = 'center') => {
    const p = versMonde(c, lx, ly);
    ctx.save();
    ctx.setTransform(base);
    ctx.font = police;
    ctx.fillStyle = couleur;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(texte, p.x, p.y);
    ctx.restore();
  };

  ctx.save();
  if (o.fantome) ctx.globalAlpha = 0.6;
  ctx.translate(c.x, c.y);
  ctx.rotate((c.rotation & 3) * (Math.PI / 2));
  if (c.miroir) ctx.scale(-1, 1);

  if (c instanceof GenerateurAlternatif) dessinerGenerateur(ctx, c, o, ecrire);
  else if (c instanceof Pile) dessinerPile(ctx, c, o, ecrire);
  else if (c instanceof Resistance) dessinerResistance(ctx, c);
  else if (c instanceof Led) dessinerLed(ctx, c, o, ecrire);
  else if (c instanceof Poussoir) dessinerPoussoir(ctx, c);
  else if (c instanceof Interrupteur) dessinerInterrupteur(ctx, c);
  else if (c instanceof Multimetre) dessinerMultimetre(ctx, c, ecrire);
  else if (c instanceof Wattmetre) dessinerWattmetre(ctx, c, ecrire);
  else if (c instanceof Oscilloscope) dessinerOscilloscope(ctx, c, ecrire);
  ctx.restore();

  // Effets dans le repère de la plaque
  const b = boiteMonde(c);
  const centre = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  if (!o.fantome) {
    const pulsation = 0.5 + 0.5 * Math.sin(o.temps * 8);
    if ((c instanceof Pile && c.courtCircuit) || c.surcharge) {
      ctx.save();
      ctx.strokeStyle = `rgba(230,20,20,${0.4 + 0.6 * pulsation})`;
      ctx.lineWidth = 4;
      ctx.setLineDash([]);
      rectArrondi(ctx, b.x0 - 6, b.y0 - 6, b.x1 - b.x0 + 12, b.y1 - b.y0 + 12, 8);
      ctx.stroke();
      ctx.restore();
    }
    if (c.detruit && !(c instanceof Multimetre)) fumee(ctx, { x: centre.x, y: b.y0 }, o.temps);
  }
  if (o.selectionne) {
    ctx.save();
    ctx.strokeStyle = '#1a73e8';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(b.x0 - 4, b.y0 - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8);
    ctx.restore();
  }
  if (o.etiquettes && !(c instanceof Multimetre) && !(c instanceof Wattmetre) && !(c instanceof Oscilloscope)) {
    ctx.save();
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const texte = c.etiquette();
    const l = ctx.measureText(texte).width + 8;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(centre.x - l / 2, b.y0 - 18, l, 15);
    ctx.fillStyle = '#222';
    ctx.fillText(texte, centre.x, b.y0 - 4);
    ctx.restore();
  }
}

type Ecrire = (texte: string, lx: number, ly: number, police: string, couleur: string, align?: CanvasTextAlign) => void;

function dessinerPile(ctx: Ctx, c: Pile, o: OptionsDessin, ecrire: Ecrire): void {
  const e = c.num('tension');
  const [corps, bande] =
    e <= 2 ? ['#262626', '#c8792a'] : e <= 5 ? ['#1f4fa8', '#e8e8e8'] : e <= 9.5 ? ['#30343a', '#e2b400'] : ['#1d6b3a', '#d8d8d8'];
  patte(ctx, [[-60, 0], [-52, 0]]);
  patte(ctx, [[48, 0], [60, 0]]);
  // Téton positif
  ctx.fillStyle = '#b9bec4';
  rectArrondi(ctx, -55, -7, 8, 14, 2);
  ctx.fill();
  // Cylindre
  const g = ctx.createLinearGradient(0, -18, 0, 18);
  g.addColorStop(0, nuancer(corps, 0.25));
  g.addColorStop(0.45, corps);
  g.addColorStop(1, nuancer(corps, -0.4));
  ctx.fillStyle = g;
  rectArrondi(ctx, -48, -18, 96, 36, 6);
  ctx.fill();
  ctx.fillStyle = bande;
  ctx.globalAlpha *= 0.9;
  ctx.beginPath();
  ctx.roundRect(-48, -18, 28, 36, [6, 0, 0, 6]);
  ctx.fill();
  ctx.globalAlpha = o.fantome ? 0.6 : 1;
  if (c.courtCircuit) {
    ctx.fillStyle = `rgba(255,40,0,${0.25 + 0.25 * Math.sin(o.temps * 10)})`;
    rectArrondi(ctx, -48, -18, 96, 36, 6);
    ctx.fill();
  }
  ecrire('+', -34, 0, 'bold 16px system-ui, sans-serif', '#111');
  ecrire('−', 36, 0, 'bold 16px system-ui, sans-serif', '#fff');
  ecrire(f(e, 'V', 3, true), 6, 0, 'bold 12px system-ui, sans-serif', '#fff');
}

/**
 * Générateur alternatif : symbole normalisé (cercle et sinusoïde) sur deux
 * pattes blanches. Un point rouge parcourt la sinusoïde pour montrer l'instant.
 */
function dessinerGenerateur(ctx: Ctx, c: GenerateurAlternatif, o: OptionsDessin, ecrire: Ecrire): void {
  // Pattes : barres blanches arrondies
  for (const [x0, x1] of [
    [-60, -22],
    [22, 60],
  ]) {
    ctx.fillStyle = '#f4f4f4';
    ctx.strokeStyle = '#777';
    ctx.lineWidth = 1;
    rectArrondi(ctx, x0 - 3, -3.5, x1 - x0 + 6, 7, 3.5);
    ctx.fill();
    ctx.stroke();
  }
  // Disque
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 23, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (c.courtCircuit) {
    ctx.fillStyle = `rgba(255,40,0,${0.25 + 0.25 * Math.sin(o.temps * 10)})`;
    ctx.fill();
  }
  // Une période de la forme choisie, alternance positive vers le haut
  const forme = c.forme;
  const courbe = (x: number) => -6 - 7 * onde(forme, ((x + 13) / 13) * Math.PI);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  if (forme === 'carre') {
    ctx.moveTo(-13, -6);
    ctx.lineTo(-13, -13);
    ctx.lineTo(0, -13);
    ctx.lineTo(0, 1);
    ctx.lineTo(13, 1);
    ctx.lineTo(13, -6);
  } else {
    for (let x = -13; x <= 13; x += 0.5) {
      if (x === -13) ctx.moveTo(x, courbe(x));
      else ctx.lineTo(x, courbe(x));
    }
  }
  ctx.stroke();
  // Point rouge : instant actuel dans la période
  if (!o.fantome && c.crete() > 0) {
    ctx.fillStyle = '#e02020';
    ctx.beginPath();
    ctx.arc((c.phase / Math.PI) * 13 - 13, -6 - 7 * onde(forme, c.phase), 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ecrire(`${f(c.num('tension'), 'V', 3, true).replace(' ', '')}`, 0, 11, 'bold 10px system-ui, sans-serif', '#111');
}

const COULEURS_CODE = ['#000000', '#7b3f00', '#e01010', '#ff8c00', '#ffd700', '#11a011', '#1040e0', '#8a2be2', '#888888', '#ffffff'];

/** Bagues du code des couleurs (4 anneaux) pour une valeur de résistance. */
export function codeCouleurs(valeur: number): string[] {
  if (!(valeur > 0)) return ['#000', '#000', '#000', '#d4af37'];
  let exp = Math.floor(Math.log10(valeur)) - 1;
  let m = Math.round(valeur / 10 ** exp);
  if (m >= 100) {
    m = Math.round(m / 10);
    exp++;
  }
  const mult = exp === -1 ? '#d4af37' : exp === -2 ? '#c0c0c0' : COULEURS_CODE[Math.max(0, Math.min(9, exp))];
  return [COULEURS_CODE[Math.floor(m / 10) % 10], COULEURS_CODE[m % 10], mult, '#d4af37'];
}

function dessinerResistance(ctx: Ctx, c: Resistance): void {
  patte(ctx, [[-40, 0], [40, 0]]);
  const brulee = c.detruit;
  const chaleur = Math.min(1, c.echauffement);
  const fond = brulee ? '#3b2a1f' : `rgb(${232},${Math.round(211 - 120 * chaleur)},${Math.round(168 - 120 * chaleur)})`;
  const g = ctx.createLinearGradient(0, -9, 0, 9);
  g.addColorStop(0, brulee ? '#5a4535' : '#f6e7c8');
  g.addColorStop(0.5, fond);
  g.addColorStop(1, brulee ? '#20160f' : '#b89d6c');
  ctx.fillStyle = g;
  rectArrondi(ctx, -24, -9, 48, 18, 7);
  ctx.fill();
  if (brulee) {
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1.5;
    patte(ctx, [[-8, -9], [-3, -1], [-9, 4], [-4, 9]], '#0d0d0d', 1.5);
    return;
  }
  const bagues = codeCouleurs(c.num('valeur'));
  const xs = [-15, -8, -1, 13];
  bagues.forEach((coul, i) => {
    ctx.fillStyle = coul;
    ctx.fillRect(xs[i], -8.5, 4, 17);
  });
}

function dessinerLed(ctx: Ctx, c: Led, o: OptionsDessin, ecrire: Ecrire): void {
  // Pattes : l'anode (+) est la plus longue
  patte(ctx, [[-6, 6], [-6, 12], [-20, 20]], '#a7adb3', 2.5);
  patte(ctx, [[6, 6], [6, 14], [20, 20]], '#a7adb3', 2.5);
  const coul = c.couleurCss();
  const lum = Math.min(1, c.luminosite);
  // Halo lumineux
  if (lum > 0.02 && !o.fantome) {
    const r = 16 + 34 * lum;
    const g = ctx.createRadialGradient(0, -8, 4, 0, -8, r);
    g.addColorStop(0, coul);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.55 * lum;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -8, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // Collerette
  ctx.fillStyle = c.detruit ? '#2b2b2b' : nuancer(coul.length === 7 ? coul : '#ff2a2a', -0.25);
  rectArrondi(ctx, -15, 2, 30, 6, 2);
  ctx.fill();
  // Dôme
  ctx.beginPath();
  ctx.arc(0, -8, 13, Math.PI, 0);
  ctx.lineTo(13, 4);
  ctx.lineTo(-13, 4);
  ctx.closePath();
  if (c.detruit) {
    ctx.fillStyle = '#2a2a2a';
    ctx.fill();
    patte(ctx, [[-6, -16], [-1, -9], [-7, -3], [-2, 3]], '#0b0b0b', 1.5);
    patte(ctx, [[5, -15], [2, -8], [7, -2]], '#0b0b0b', 1.2);
  } else {
    const g = ctx.createRadialGradient(-4, -12, 1, 0, -8, 16);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, lum > 0.05 ? coul : nuancer(coul, -0.15));
    g.addColorStop(1, nuancer(coul, lum > 0.05 ? -0.1 : -0.45));
    ctx.fillStyle = g;
    ctx.globalAlpha *= lum > 0.05 ? 1 : 0.8;
    ctx.fill();
    ctx.globalAlpha = o.fantome ? 0.6 : 1;
  }
  ecrire('+', -20, 8, 'bold 11px system-ui, sans-serif', '#b00000');
}

function dessinerInterrupteur(ctx: Ctx, c: Interrupteur): void {
  patte(ctx, [[-40, 0], [-26, 0]]);
  patte(ctx, [[26, 0], [40, 0]]);
  ctx.fillStyle = '#2d3238';
  rectArrondi(ctx, -28, -8, 56, 20, 4);
  ctx.fill();
  ctx.fillStyle = '#c9a227';
  for (const x of [-20, 20]) {
    ctx.beginPath();
    ctx.arc(x, 0, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  const ferme = c.estFerme();
  patte(ctx, ferme ? [[-20, 0], [22, -1]] : [[-20, 0], [14, -18]], '#e8e8e8', 4);
  ctx.fillStyle = ferme ? '#26a641' : '#c0392b';
  ctx.beginPath();
  ctx.arc(0, 8, 2.5, 0, Math.PI * 2);
  ctx.fill();
}

function dessinerPoussoir(ctx: Ctx, c: Poussoir): void {
  patte(ctx, [[-40, 0], [-18, 0]]);
  patte(ctx, [[18, 0], [40, 0]]);
  ctx.fillStyle = '#2d3238';
  rectArrondi(ctx, -18, -16, 36, 30, 4);
  ctx.fill();
  ctx.fillStyle = c.appuye ? '#8f1414' : '#e02424';
  ctx.beginPath();
  ctx.arc(0, -1, c.appuye ? 9 : 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(-3, -4, 4, 0, Math.PI * 2);
  ctx.fill();
}

function boutonsFonction(ctx: Ctx, c: Multimetre, ecrire: Ecrire, sombre: boolean): void {
  const b = BOUTONS_MULTIMETRE;
  MODES_MULTIMETRE.forEach((m, i) => {
    const x = b.x0 + i * b.ecart;
    const actif = c.mode === m.mode;
    ctx.fillStyle = actif ? '#1a73e8' : sombre ? '#3a3f45' : '#d9d4c7';
    rectArrondi(ctx, x, b.y0, b.largeur, b.y1 - b.y0, 4);
    ctx.fill();
    ecrire(m.libelle, x + b.largeur / 2, (b.y0 + b.y1) / 2, `bold ${m.libelle.length > 2 ? 8 : 10}px system-ui, sans-serif`, actif || sombre ? '#fff' : '#222');
  });
}

function dessinerMultimetre(ctx: Ctx, c: Multimetre, ecrire: Ecrire): void {
  const analogique = c.analogique;
  // Boîtier
  ctx.fillStyle = analogique ? '#2b2f33' : '#f2b705';
  rectArrondi(ctx, -70, -110, 140, 220, 14);
  ctx.fill();
  ctx.fillStyle = analogique ? '#e9e4d8' : '#2a2d31';
  rectArrondi(ctx, -62, -102, 124, 204, 9);
  ctx.fill();

  if (analogique) {
    // Cadran à aiguille
    ctx.fillStyle = '#fffdf6';
    rectArrondi(ctx, -56, -96, 112, 50, 6);
    ctx.fill();
    const cx = 0;
    const cy = -40;
    const R = 46;
    const a0 = -Math.PI * 0.82;
    const a1 = -Math.PI * 0.18;
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, R, a0, a1);
    ctx.stroke();
    for (let k = 0; k <= 10; k++) {
      const a = a0 + ((a1 - a0) * k) / 10;
      const r2 = k % 5 === 0 ? R - 8 : R - 5;
      patte(ctx, [[cx + Math.cos(a) * R, cy + Math.sin(a) * R], [cx + Math.cos(a) * r2, cy + Math.sin(a) * r2]], '#222', 1);
    }
    const { fraction, calibre } = aiguille(c);
    const a = a0 + (a1 - a0) * Math.max(-0.03, Math.min(1.03, fraction));
    patte(ctx, [[cx, cy], [cx + Math.cos(a) * (R + 2), cy + Math.sin(a) * (R + 2)]], '#c0141c', 1.6);
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();
    ecrire(calibre, 0, -52, '10px system-ui, sans-serif', '#333');
  } else {
    // Afficheur à cristaux liquides
    ctx.fillStyle = c.mode === 'off' ? '#7d8a6c' : '#b9cba0';
    rectArrondi(ctx, -54, -94, 108, 44, 5);
    ctx.fill();
    ecrire(c.affichage(), 46, -72, 'bold 21px "Consolas", "Courier New", monospace', '#1d2617', 'right');
  }
  boutonsFonction(ctx, c, ecrire, !analogique);

  // Commutateur rotatif (décoratif, indique la fonction)
  ctx.fillStyle = analogique ? '#1d1f22' : '#15171a';
  ctx.beginPath();
  ctx.arc(0, 30, 26, 0, Math.PI * 2);
  ctx.fill();
  const idx = MODES_MULTIMETRE.findIndex((m) => m.mode === c.mode);
  const ang = -Math.PI * 0.75 + idx * (Math.PI / 4);
  patte(ctx, [[0, 30], [Math.cos(ang) * 22, 30 + Math.sin(ang) * 22]], '#f2f2f2', 5);

  // Douilles
  // Douilles : VΩA (rouge) à gauche, COM (noire) à droite
  ecrire('VΩA', -40, 80, 'bold 10px system-ui, sans-serif', analogique ? '#b00' : '#ff6b6b');
  ecrire('COM', 40, 80, 'bold 10px system-ui, sans-serif', analogique ? '#222' : '#ddd');
  douille(ctx, -40, 100, '#d11');
  douille(ctx, 40, 100, '#222');
  if (c.detruit) ecrire('Fusible fondu', 0, 64, 'bold 10px system-ui, sans-serif', '#ff4040');
}

/** Position de l'aiguille d'un multimètre analogique (calibre automatique). */
export function aiguille(c: Multimetre): { fraction: number; calibre: string } {
  const v = c.lecture;
  const ac = c.modeAlternatif ? '∿' : '⎓';
  switch (c.mode) {
    case 'V':
    case 'Vac': {
      const cal = [0.5, 2.5, 10, 50, 250, 1000].find((k) => Math.abs(v) <= k) ?? 1000;
      return { fraction: v / cal, calibre: `Calibre ${f(cal, 'V', 3, true)}${ac}` };
    }
    case 'A':
    case 'Aac': {
      const cal = [0.005, 0.05, 0.5, 5, 10].find((k) => Math.abs(v) <= k) ?? 10;
      return { fraction: v / cal, calibre: c.detruit ? 'Fusible fondu' : `Calibre ${f(cal, 'A', 3, true)}${ac}` };
    }
    case 'ohm': {
      // Échelle inversée : déviation totale à 0 Ω
      if (Number.isNaN(v)) return { fraction: 0, calibre: '∞' };
      const mil = [10, 100, 1e3, 1e4, 1e5, 1e6].reduce((a, b) => (Math.abs(Math.log10(b / Math.max(v, 1))) < Math.abs(Math.log10(a / Math.max(v, 1))) ? b : a));
      return { fraction: mil / (v + mil), calibre: `Milieu ${f(mil, 'Ω', 3, true)}` };
    }
    default:
      return { fraction: 0, calibre: 'Arrêt' };
  }
}

function dessinerWattmetre(ctx: Ctx, c: Wattmetre, ecrire: Ecrire): void {
  ctx.fillStyle = '#2f4858';
  rectArrondi(ctx, -80, -70, 160, 144, 12);
  ctx.fill();
  ctx.fillStyle = '#0f1c14';
  rectArrondi(ctx, -66, -58, 132, 62, 6);
  ctx.fill();
  const police = 'bold 14px "Consolas", "Courier New", monospace';
  const [p, u, i] = c.alternatif ? ['P moy', 'U eff', 'I eff'] : ['P', 'U', 'I'];
  ecrire(`${p} = ${f(c.pAffichee, 'W', 4)}`, -58, -42, police, '#7dff9a', 'left');
  ecrire(`${u} = ${f(c.uAffichee, 'V', 4)}`, -58, -22, '12px "Consolas", monospace', '#b8f5c6', 'left');
  ecrire(`${i} = ${f(c.iAffichee, 'A', 4)}`, -58, -6, '12px "Consolas", monospace', '#b8f5c6', 'left');
  ecrire('WATTMÈTRE', 0, 18, 'bold 10px system-ui, sans-serif', '#cfe3ee');
  ctx.strokeStyle = '#8fb3c6';
  ctx.lineWidth = 1;
  ctx.strokeRect(-72, 32, 64, 42);
  ctx.strokeRect(8, 32, 64, 42);
  ecrire('Courant', -40, 38, '9px system-ui, sans-serif', '#cfe3ee');
  ecrire('Tension', 40, 38, '9px system-ui, sans-serif', '#cfe3ee');
  ecrire('I →', -60, 46, 'bold 9px system-ui, sans-serif', '#ffb3b3');
  ecrire('→ I', -20, 46, 'bold 9px system-ui, sans-serif', '#ddd');
  ecrire('U+', 20, 46, 'bold 9px system-ui, sans-serif', '#ffb3b3');
  ecrire('U−', 60, 46, 'bold 9px system-ui, sans-serif', '#ddd');
  douille(ctx, -60, 60, '#d11');
  douille(ctx, -20, 60, '#222');
  douille(ctx, 20, 60, '#d11');
  douille(ctx, 60, 60, '#222');
}


/* ------------------------------------------------------------------ */
/* Oscilloscope                                                        */
/* ------------------------------------------------------------------ */

/** Bouton rotatif : la position de l'index suit le calibre dans la liste. */
function bouton(ctx: Ctx, x: number, y: number, r: number, fraction: number, couleurRepere: string): void {
  // Graduations
  ctx.strokeStyle = '#555';
  ctx.lineWidth = 1;
  for (let k = 0; k <= 10; k++) {
    const a = (-225 + 270 * (k / 10)) * (Math.PI / 180);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r + 3), y + Math.sin(a) * (r + 3));
    ctx.lineTo(x + Math.cos(a) * (r + 6), y + Math.sin(a) * (r + 6));
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
  g.addColorStop(0, '#6a6f75');
  g.addColorStop(1, '#1d2024');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0d0f11';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const a = (-225 + 270 * Math.max(0, Math.min(1, fraction))) * (Math.PI / 180);
  patte(ctx, [[x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25], [x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9]], couleurRepere, 3);
}

function dessinerOscilloscope(ctx: Ctx, c: Oscilloscope, ecrire: Ecrire): void {
  const E = ECRAN_OSCILLO;
  const B = BOUTONS_OSCILLO;
  const L = E.nx * E.div;
  const H = E.ny * E.div;
  const vDiv = c.num('voltsDiv');
  const tDiv = c.num('tempsDiv');
  const yPos = c.num('positionY');

  // Fiches des sondes (au-dessus du boîtier)
  for (const [x, coul] of [
    [160, '#d11'],
    [220, '#222'],
  ] as const) {
    ctx.fillStyle = coul;
    rectArrondi(ctx, x - 7, -160, 14, 16, 3);
    ctx.fill();
  }

  // Boîtier
  const g = ctx.createLinearGradient(0, -150, 0, 150);
  g.addColorStop(0, '#d9dcdf');
  g.addColorStop(1, '#a9aeb3');
  ctx.fillStyle = g;
  rectArrondi(ctx, -260, -150, 520, 300, 12);
  ctx.fill();
  ctx.strokeStyle = '#6d7277';
  ctx.lineWidth = 2;
  ctx.stroke();
  ecrire('Oscilloscope', -245, -139, '600 12px system-ui, sans-serif', '#33393f', 'left');

  // Écran
  ctx.fillStyle = '#2b2e31';
  rectArrondi(ctx, E.x0 - 7, E.y0 - 7, L + 14, H + 14, 6);
  ctx.fill();
  const fond = ctx.createRadialGradient(E.x0 + L / 2, 0, 20, E.x0 + L / 2, 0, L * 0.7);
  fond.addColorStop(0, '#13706a');
  fond.addColorStop(1, '#0a3f3b');
  ctx.fillStyle = fond;
  ctx.fillRect(E.x0, E.y0, L, H);

  // Quadrillage : divisions, axes centraux et sous-graduations
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < E.nx; i++) {
    ctx.moveTo(E.x0 + i * E.div, E.y0);
    ctx.lineTo(E.x0 + i * E.div, E.y0 + H);
  }
  for (let j = 1; j < E.ny; j++) {
    ctx.moveTo(E.x0, E.y0 + j * E.div);
    ctx.lineTo(E.x0 + L, E.y0 + j * E.div);
  }
  ctx.stroke();
  const xc = E.x0 + L / 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath();
  for (let k = 0; k <= E.nx * 5; k++) {
    ctx.moveTo(E.x0 + (k * E.div) / 5, -3);
    ctx.lineTo(E.x0 + (k * E.div) / 5, 3);
  }
  for (let k = 0; k <= E.ny * 5; k++) {
    ctx.moveTo(xc - 3, E.y0 + (k * E.div) / 5);
    ctx.lineTo(xc + 3, E.y0 + (k * E.div) / 5);
  }
  ctx.stroke();

  // Graduations en volts (tiennent compte de Y-POS)
  for (let j = -4; j <= 4; j++) {
    const v = (j - yPos) * vDiv;
    ecrire(f(v, 'V', 2, true).replace(' ', '').replace(/^0V$/, '0'), E.x0 + 3, -j * E.div + (j === 4 ? 7 : j === -4 ? -7 : 0), '9px system-ui, sans-serif', '#ffe24a', 'left');
  }

  // Repère de masse (niveau 0 V de CH1)
  const y0 = -yPos * E.div;
  if (y0 >= E.y0 && y0 <= E.y0 + H) {
    ctx.fillStyle = '#ffd400';
    ctx.beginPath();
    ctx.moveTo(E.x0 - 7, y0 - 5);
    ctx.lineTo(E.x0 - 1, y0);
    ctx.lineTo(E.x0 - 7, y0 + 5);
    ctx.fill();
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(E.x0, E.y0, L, H);
  ctx.clip();
  // Trace CH1
  const t = c.trace;
  const tracer = () => {
    ctx.beginPath();
    let debut = true;
    for (let i = 0; i < t.length; i++) {
      if (Number.isNaN(t[i])) {
        debut = true;
        continue;
      }
      const x = E.x0 + (L * i) / (t.length - 1);
      const y = Math.max(-1000, Math.min(1000, -(t[i] / vDiv + yPos) * E.div));
      if (debut) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      debut = false;
    }
  };
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,230,60,0.25)';
  ctx.lineWidth = 6;
  tracer();
  ctx.stroke();
  ctx.strokeStyle = '#ffe63c';
  ctx.lineWidth = 2;
  tracer();
  ctx.stroke();
  // Curseurs temporels T1 et T2
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#8fe9ff';
  ctx.lineWidth = 1.5;
  for (const cle of ['t1', 't2']) {
    const x = E.x0 + c.num(cle) * E.div;
    ctx.beginPath();
    ctx.moveTo(x, E.y0);
    ctx.lineTo(x, E.y0 + H);
    ctx.stroke();
  }
  ctx.restore();
  for (const cle of ['t1', 't2']) {
    const x = E.x0 + c.num(cle) * E.div;
    ctx.fillStyle = '#8fe9ff';
    rectArrondi(ctx, x - 9, E.y0 - 7, 18, 11, 3);
    ctx.fill();
    ecrire(cle.toUpperCase(), x, E.y0 - 1.5, 'bold 8px system-ui, sans-serif', '#063b45');
  }

  // Panneau de commandes
  ctx.fillStyle = '#e4e6e9';
  rectArrondi(ctx, 88, -146, 164, 292, 8);
  ctx.fill();
  ctx.fillStyle = '#f2df5c';
  rectArrondi(ctx, 92, -142, 156, 26, 6);
  ctx.fill();
  ecrire('CH1', 160, -129, 'bold 11px system-ui, sans-serif', '#3a3200');
  ecrire('masse', 220, -129, '10px system-ui, sans-serif', '#3a3200');

  const iv = CALIBRES_VOLTS.findIndex((v) => Math.abs(v - vDiv) < v * 1e-6);
  const it = CALIBRES_TEMPS.findIndex((v) => Math.abs(v - tDiv) < v * 1e-6);
  ecrire('VOLTS/DIV', B.volts.x, -106, 'bold 9px system-ui, sans-serif', '#222');
  bouton(ctx, B.volts.x, B.volts.y, B.volts.r, iv / (CALIBRES_VOLTS.length - 1), '#ffd400');
  ecrire(`${f(vDiv, 'V', 3, true)}/div`, B.volts.x, -48, 'bold 10px system-ui, sans-serif', '#7a5a00');
  ecrire('−', B.volts.x - 31, B.volts.y, 'bold 12px system-ui, sans-serif', '#555');
  ecrire('+', B.volts.x + 31, B.volts.y, 'bold 12px system-ui, sans-serif', '#555');

  ecrire('Y-POS', B.ypos.x, -106, 'bold 9px system-ui, sans-serif', '#222');
  bouton(ctx, B.ypos.x, B.ypos.y, B.ypos.r, (yPos + 4) / 8, '#ffffff');
  ecrire(`${yPos > 0 ? '+' : ''}${String(Math.round(yPos * 10) / 10).replace('.', ',')} div`, B.ypos.x, -54, '9px system-ui, sans-serif', '#333');

  ecrire('TIME/DIV', B.temps.x, -26, 'bold 9px system-ui, sans-serif', '#222');
  bouton(ctx, B.temps.x, B.temps.y, B.temps.r, it / (CALIBRES_TEMPS.length - 1), '#ffffff');
  ecrire(`${f(tDiv, 's', 3, true)}/div`, B.temps.x, 32, 'bold 10px system-ui, sans-serif', '#1d4f8a');
  ecrire('−', B.temps.x - 31, B.temps.y, 'bold 12px system-ui, sans-serif', '#555');
  ecrire('+', B.temps.x + 31, B.temps.y, 'bold 12px system-ui, sans-serif', '#555');

  // Bouton des mesures automatiques
  const auto = c.params.auto === true;
  ctx.fillStyle = auto ? '#2e6b5e' : '#53585e';
  rectArrondi(ctx, B.auto.x0, B.auto.y0, B.auto.x1 - B.auto.x0, B.auto.y1 - B.auto.y0, 4);
  ctx.fill();
  ecrire(auto ? 'Auto ✓' : 'Auto', (B.auto.x0 + B.auto.x1) / 2, (B.auto.y0 + B.auto.y1) / 2, 'bold 10px system-ui, sans-serif', '#fff');

  // Afficheur des mesures
  ctx.fillStyle = '#16241f';
  rectArrondi(ctx, 94, 42, 152, 100, 5);
  ctx.fill();
  const police = '9.5px "Consolas", "Courier New", monospace';
  const dT = c.ecartCurseurs();
  const ms = (v: number) => f(v, 's', 3, true);
  const lignes: [string, string][] = [
    [`T1 ${ms(c.num('t1') * tDiv)}  T2 ${ms(c.num('t2') * tDiv)}`, '#8fe9ff'],
    [`ΔT = ${ms(dT)}`, '#8fe9ff'],
    [`1/ΔT = ${dT > 0 ? f(1 / dT, 'Hz', 3, true) : '—'}`, '#8fe9ff'],
  ];
  const m = c.mesures;
  if (!auto) lignes.push(['Mesures auto : arrêt', '#9aa']);
  else if (!m) lignes.push(['Pas de signal', '#9aa']);
  else {
    lignes.push(
      Number.isNaN(m.periode) ? ['T : élargir TIME/DIV', '#ffb86b'] : [`T = ${ms(m.periode)}`, '#9dff9d'],
      [Number.isNaN(m.periode) ? `Umoy = ${f(m.moyenne, 'V', 3, true)}` : `f = ${f(m.frequence, 'Hz', 3, true)}`, '#9dff9d'],
      [`Umax ${f(m.max, 'V', 3, true)} Ucc ${f(m.crete, 'V', 3, true)}`, '#9dff9d'],
    );
  }
  lignes.forEach(([texte, coul], i) => ecrire(texte, 100, 54 + i * 15.5, police, coul, 'left'));
}

/* ------------------------------------------------------------------ */
/* Fils                                                                */
/* ------------------------------------------------------------------ */

export function dessinerFil(ctx: Ctx, trace: Point[], couleur: string, selectionne: boolean, alerte: boolean, temps: number): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const chemin = () => {
    ctx.beginPath();
    ctx.moveTo(trace[0].x, trace[0].y);
    for (const p of trace.slice(1)) ctx.lineTo(p.x, p.y);
  };
  if (selectionne) {
    ctx.strokeStyle = 'rgba(26,115,232,0.45)';
    ctx.lineWidth = 11;
    chemin();
    ctx.stroke();
  }
  if (alerte) {
    ctx.strokeStyle = `rgba(255,30,30,${0.45 + 0.4 * Math.sin(temps * 10)})`;
    ctx.lineWidth = 12;
    chemin();
    ctx.stroke();
  }
  // Thème sombre : liseré clair pour que les fils noirs restent visibles sur la plaque foncée
  const sombre = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'sombre';
  ctx.strokeStyle = sombre ? 'rgba(226, 232, 240, 0.55)' : nuancer(couleur, -0.45);
  ctx.lineWidth = 5.5;
  chemin();
  ctx.stroke();
  ctx.strokeStyle = couleur;
  ctx.lineWidth = 3.5;
  chemin();
  ctx.stroke();
  // Extrémités
  ctx.fillStyle = '#c9ced3';
  for (const p of [trace[0], trace[trace.length - 1]]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (selectionne) {
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#1a73e8';
    ctx.lineWidth = 1.5;
    for (const p of trace.slice(1, -1)) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Points lumineux qui avancent dans le sens conventionnel du courant. */
export function dessinerCourant(ctx: Ctx, trace: Point[], phase: number): void {
  const longueurs: number[] = [];
  let total = 0;
  for (let i = 1; i < trace.length; i++) {
    const l = Math.hypot(trace[i].x - trace[i - 1].x, trace[i].y - trace[i - 1].y);
    longueurs.push(l);
    total += l;
  }
  if (total < 1) return;
  const ecart = 18;
  ctx.fillStyle = '#ffe14d';
  ctx.strokeStyle = 'rgba(80,60,0,0.6)';
  ctx.lineWidth = 0.8;
  for (let s = ((phase % ecart) + ecart) % ecart; s < total; s += ecart) {
    let reste = s;
    let i = 0;
    while (i < longueurs.length - 1 && reste > longueurs[i]) reste -= longueurs[i++];
    const t = longueurs[i] ? reste / longueurs[i] : 0;
    const x = trace[i].x + (trace[i + 1].x - trace[i].x) * t;
    const y = trace[i].y + (trace[i + 1].y - trace[i].y) * t;
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
