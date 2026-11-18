/**
 * Résolution d'un système linéaire dense A·x = b par élimination de Gauss
 * avec pivot partiel. Les circuits pédagogiques comptent rarement plus de
 * quelques dizaines d'inconnues : une matrice dense suffit largement pour
 * tenir 60 images par seconde.
 *
 * @param A matrice n×n stockée ligne par ligne (modifiée sur place)
 * @param b second membre (modifié sur place)
 * @returns la solution, ou null si la matrice est singulière
 */
export function resoudreLineaire(A: Float64Array, b: Float64Array, n: number): Float64Array | null {
  for (let k = 0; k < n; k++) {
    // Recherche du pivot le plus grand en valeur absolue dans la colonne k
    let p = k;
    let max = Math.abs(A[k * n + k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(A[i * n + k]);
      if (v > max) {
        max = v;
        p = i;
      }
    }
    if (max < 1e-30) return null;
    if (p !== k) {
      for (let j = k; j < n; j++) {
        const t = A[k * n + j];
        A[k * n + j] = A[p * n + j];
        A[p * n + j] = t;
      }
      const t = b[k];
      b[k] = b[p];
      b[p] = t;
    }
    const pivot = A[k * n + k];
    for (let i = k + 1; i < n; i++) {
      const f = A[i * n + k] / pivot;
      if (f === 0) continue;
      A[i * n + k] = 0;
      for (let j = k + 1; j < n; j++) A[i * n + j] -= f * A[k * n + j];
      b[i] -= f * b[k];
    }
  }
  // Remontée
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i * n + j] * x[j];
    x[i] = s / A[i * n + i];
    if (!Number.isFinite(x[i])) return null;
  }
  return x;
}
