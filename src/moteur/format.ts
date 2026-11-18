/**
 * Mise en forme et lecture des grandeurs électriques à la française
 * (virgule décimale, préfixes SI : k, M, m, µ…).
 */

const PREFIXES = [
  { p: 'G', f: 1e9 },
  { p: 'M', f: 1e6 },
  { p: 'k', f: 1e3 },
  { p: '', f: 1 },
  { p: 'm', f: 1e-3 },
  { p: 'µ', f: 1e-6 },
  { p: 'n', f: 1e-9 },
];

/**
 * Formate une valeur avec le préfixe SI le plus adapté.
 * @param v valeur dans l'unité de base
 * @param unite symbole de l'unité (V, A, Ω, W)
 * @param chiffres nombre de chiffres significatifs affichés
 * @param compact supprime les zéros inutiles (« 4,7 kΩ » au lieu de « 4,70 kΩ »)
 */
export function formaterValeur(v: number, unite: string, chiffres = 3, compact = false): string {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) < 1e-12) return `0 ${unite}`;
  const a = Math.abs(v);
  let pre = PREFIXES[PREFIXES.length - 1];
  for (const p of PREFIXES) {
    // 0,9995 : évite d'afficher « 1000 mA » au lieu de « 1,00 A »
    if (a >= p.f * 0.9995) {
      pre = p;
      break;
    }
  }
  const x = v / pre.f;
  const entiers = Math.max(1, Math.floor(Math.log10(Math.abs(x))) + 1);
  const decimales = Math.max(0, chiffres - entiers);
  let texte = x.toFixed(decimales);
  if (compact && texte.includes('.')) texte = texte.replace(/0+$/, '').replace(/\.$/, '');
  return `${texte.replace('.', ',')} ${pre.p}${unite}`;
}

const MULTIPLICATEURS: Record<string, number> = {
  G: 1e9,
  M: 1e6,
  k: 1e3,
  K: 1e3,
  m: 1e-3,
  u: 1e-6,
  µ: 1e-6,
  n: 1e-9,
};

/**
 * Lit une valeur saisie par l'élève : « 330 », « 4,7k », « 4k7 », « 2.2 kΩ », « 20m », « 1M ».
 * Retourne NaN si la saisie est invalide.
 */
export function lireValeur(saisie: string): number {
  const s = saisie.trim().replace(/\s+/g, '').replace(',', '.').replace(/(ohms?|Ω|V|A|W)$/i, '');
  const m = /^([+-]?\d*\.?\d+)([GMkKmuµn]?)(\d*)$/.exec(s);
  if (!m) return NaN;
  const [, nombre, prefixe, suite] = m;
  let base = parseFloat(nombre);
  if (suite) {
    // Notation « 4k7 » : le préfixe sert de virgule
    if (nombre.includes('.') || !prefixe) return NaN;
    base = parseFloat(`${nombre}.${suite}`);
  }
  return base * (prefixe ? MULTIPLICATEURS[prefixe] : 1);
}
