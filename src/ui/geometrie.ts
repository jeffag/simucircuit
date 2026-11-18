/**
 * Géométrie des composants sur la plaque : passage repère local ↔ plaque,
 * boîtes englobantes, zones cliquables des appareils.
 */
import type { Composant } from '../moteur/composants';
import type { Circuit, Fil, Point } from '../moteur/circuit';

/** Pas de la grille de la plaque perforée (px du monde). */
export const PAS_GRILLE = 20;

export interface Boite {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Boîte englobante en coordonnées locales (avant rotation). */
export function boiteLocale(c: Composant): Boite {
  switch (c.type) {
    case 'pile':
      return { x0: -64, y0: -22, x1: 64, y1: 22 };
    case 'generateur':
      return { x0: -64, y0: -26, x1: 64, y1: 26 };
    case 'resistance':
      return { x0: -44, y0: -12, x1: 44, y1: 12 };
    case 'led':
      return { x0: -24, y0: -26, x1: 24, y1: 24 };
    case 'interrupteur':
    case 'poussoir':
      return { x0: -44, y0: -22, x1: 44, y1: 16 };
    case 'multimetre':
      return { x0: -70, y0: -112, x1: 70, y1: 112 };
    case 'wattmetre':
      return { x0: -80, y0: -72, x1: 80, y1: 74 };
    case 'oscilloscope':
      return { x0: -262, y0: -172, x1: 262, y1: 152 };
  }
}

export function versMonde(c: Composant, lx: number, ly: number): Point {
  let x = c.miroir ? -lx : lx;
  let y = ly;
  switch (c.rotation & 3) {
    case 1:
      [x, y] = [-y, x];
      break;
    case 2:
      [x, y] = [-x, -y];
      break;
    case 3:
      [x, y] = [y, -x];
      break;
  }
  return { x: c.x + x, y: c.y + y };
}

export function versLocal(c: Composant, wx: number, wy: number): Point {
  let x = wx - c.x;
  let y = wy - c.y;
  switch (c.rotation & 3) {
    case 1:
      [x, y] = [y, -x];
      break;
    case 2:
      [x, y] = [-x, -y];
      break;
    case 3:
      [x, y] = [-y, x];
      break;
  }
  return { x: c.miroir ? -x : x, y };
}

export function boiteMonde(c: Composant): Boite {
  const b = boiteLocale(c);
  const coins = [versMonde(c, b.x0, b.y0), versMonde(c, b.x1, b.y0), versMonde(c, b.x0, b.y1), versMonde(c, b.x1, b.y1)];
  return {
    x0: Math.min(...coins.map((p) => p.x)),
    y0: Math.min(...coins.map((p) => p.y)),
    x1: Math.max(...coins.map((p) => p.x)),
    y1: Math.max(...coins.map((p) => p.y)),
  };
}

export function contient(c: Composant, p: Point): boolean {
  const l = versLocal(c, p.x, p.y);
  const b = boiteLocale(c);
  return l.x >= b.x0 && l.x <= b.x1 && l.y >= b.y0 && l.y <= b.y1;
}

export function positionBorne(c: Composant, i: number): Point {
  const b = c.bornes()[i];
  return versMonde(c, b.x, b.y);
}

/** Tracé d'un fil : borne de départ, coudes, borne d'arrivée. */
export function traceFil(circuit: Circuit, fil: Fil): Point[] | null {
  const ca = circuit.trouver(fil.a.composant);
  const cb = circuit.trouver(fil.b.composant);
  if (!ca || !cb) return null;
  return [positionBorne(ca, fil.a.borne), ...fil.points, positionBorne(cb, fil.b.borne)];
}

export function distanceSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function aimanter(v: number): number {
  return Math.round(v / PAS_GRILLE) * PAS_GRILLE;
}

/* Boutons de fonction des multimètres (coordonnées locales) */
export const BOUTONS_MULTIMETRE = { y0: -40, y1: -18, x0: -62, largeur: 19, ecart: 20.8, nombre: 6 };

/** Indice du bouton de fonction sous le point local, ou -1. */
export function boutonMultimetre(l: Point): number {
  const b = BOUTONS_MULTIMETRE;
  if (l.y < b.y0 || l.y > b.y1) return -1;
  for (let i = 0; i < b.nombre; i++) {
    const x = b.x0 + i * b.ecart;
    if (l.x >= x && l.x <= x + b.largeur) return i;
  }
  return -1;
}

/* Oscilloscope (coordonnées locales) */
/** Écran : 10 × 8 divisions de 32 px. */
export const ECRAN_OSCILLO = { x0: -245, y0: -128, div: 32, nx: 10, ny: 8 };
export const BOUTONS_OSCILLO = {
  volts: { x: 130, y: -78, r: 20 },
  ypos: { x: 215, y: -78, r: 14 },
  temps: { x: 130, y: 2, r: 20 },
  auto: { x0: 180, y0: -12, x1: 246, y1: 12 },
};

export type ZoneOscillo =
  | { type: 'volts' | 'temps' | 'ypos'; sens: number }
  | { type: 'auto' }
  | { type: 'ecran'; div: number }
  | null;

/** Élément de l'oscilloscope sous le point local : moitié gauche d'un bouton = −, moitié droite = +. */
export function zoneOscilloscope(l: Point): ZoneOscillo {
  const b = BOUTONS_OSCILLO;
  for (const type of ['volts', 'temps', 'ypos'] as const) {
    const k = b[type];
    if (Math.hypot(l.x - k.x, l.y - k.y) <= k.r + 5) return { type, sens: l.x < k.x ? -1 : 1 };
  }
  if (l.x >= b.auto.x0 && l.x <= b.auto.x1 && l.y >= b.auto.y0 && l.y <= b.auto.y1) return { type: 'auto' };
  const e = ECRAN_OSCILLO;
  if (l.x >= e.x0 && l.x <= e.x0 + e.nx * e.div && l.y >= e.y0 && l.y <= e.y0 + e.ny * e.div) {
    return { type: 'ecran', div: (l.x - e.x0) / e.div };
  }
  return null;
}
