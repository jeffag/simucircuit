/**
 * Application : éditeur de circuits sur plaque perforée, boucle de simulation
 * temps réel, panneaux (diapositives, propriétés, alertes, tutoriel, exemples).
 */
import { Circuit, DonneesCircuit, ExtremiteFil, Fil, Point } from '../moteur/circuit';
import {
  Composant,
  DonneesComposant,
  GenerateurAlternatif,
  Interrupteur,
  Led,
  MODES_MULTIMETRE,
  Multimetre,
  Pile,
  Poussoir,
  Resistance,
  Oscilloscope,
  Wattmetre,
  chargerComposant,
  nouvelId,
} from '../moteur/composants';
import { formaterValeur as f, lireValeur } from '../moteur/format';
import { COULEURS_FILS, EXEMPLES, BLEU, NOIR, ROUGE, VERT } from './exemples';
import {
  aimanter,
  boiteLocale,
  boiteMonde,
  boutonMultimetre,
  contient,
  distanceSegment,
  positionBorne,
  traceFil,
  versLocal,
  zoneOscilloscope,
  ECRAN_OSCILLO,
} from './geometrie';
import { dessinerComposant, dessinerCourant, dessinerFil, dessinerPlaque } from './rendu';

/** Couleurs de plaque par défaut selon le thème */
const PLAQUE_CLAIRE = '#d4cd6a';
const PLAQUE_SOMBRE = '#27313c';

/* ------------------------------------------------------------------ */
/* Palette                                                             */
/* ------------------------------------------------------------------ */
interface ElementPalette {
  libelle: string;
  creer: () => Composant;
}

const PALETTE: ElementPalette[] = [
  { libelle: 'Pile 1,5 V', creer: () => new Pile(1.5, 0.2) },
  { libelle: 'Pile 4,5 V', creer: () => new Pile(4.5, 0.5) },
  { libelle: 'Pile 9 V', creer: () => new Pile(9, 1.5) },
  { libelle: 'Batterie 12 V', creer: () => new Pile(12, 0.05) },
  { libelle: 'Générateur ~', creer: () => new GenerateurAlternatif(6, 50, 1) },
  { libelle: 'Résistance', creer: () => new Resistance(330) },
  { libelle: 'LED rouge', creer: () => new Led('rouge') },
  { libelle: 'LED verte', creer: () => new Led('verte') },
  { libelle: 'LED bleue', creer: () => new Led('bleue') },
  { libelle: 'LED jaune', creer: () => new Led('jaune') },
  { libelle: 'Interrupteur', creer: () => new Interrupteur(false) },
  { libelle: 'Bouton poussoir', creer: () => new Poussoir() },
  { libelle: 'Multimètre numérique', creer: () => new Multimetre('numerique', 'V') },
  { libelle: 'Multimètre analogique', creer: () => new Multimetre('analogique', 'V') },
  { libelle: 'Wattmètre', creer: () => new Wattmetre() },
  { libelle: 'Oscilloscope', creer: () => new Oscilloscope() },
];

/* ------------------------------------------------------------------ */
/* Types internes                                                      */
/* ------------------------------------------------------------------ */
interface Diapo {
  nom: string;
  circuit: Circuit;
}

interface DonneesDocument {
  format: 'simucircuit';
  version: 1;
  couleurTableau: string;
  courante: number;
  diapos: { nom: string; circuit: DonneesCircuit }[];
}

type Selection = { genre: 'composant' | 'fil'; id: string } | null;

type Interaction =
  | { genre: 'aucune' }
  | { genre: 'deplacer'; id: string; dx: number; dy: number; instantane: string; bouge: boolean; sx: number; sy: number }
  | { genre: 'fil'; depart: ExtremiteFil; x: number; y: number }
  | { genre: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { genre: 'point'; filId: string; index: number; instantane: string; bouge: boolean }
  | { genre: 'pli'; filId: string; segment: number; sx: number; sy: number; instantane: string }
  | { genre: 'placement'; element: ElementPalette; fantome: Composant; sx: number; sy: number; bouge: boolean; surPlaque: boolean; x: number; y: number }
  | { genre: 'poussoir'; id: string }
  | { genre: 'curseurOscillo'; id: string; cle: 't1' | 't2' };

const CLE_STOCKAGE = 'simucircuit.document';
const CLE_TUTO = 'simucircuit.tutoriel';
const ETAPES_TUTO = [
  { cle: 'place', texte: 'Placez un composant' },
  { cle: 'fil', texte: 'Reliez-le avec un fil' },
  { cle: 'simu', texte: 'Faites circuler un courant' },
  { cle: 'mesure', texte: 'Lisez un appareil de mesure' },
] as const;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/* ------------------------------------------------------------------ */
export class Application {
  private canvas = $<HTMLCanvasElement>('plaque');
  private ctx = this.canvas.getContext('2d')!;
  private diapos: Diapo[] = [{ nom: 'Diapositive 1', circuit: new Circuit() }];
  private indice = 0;
  private vue = { x: 60, y: 40, zoom: 1 };
  private selection: Selection = null;
  private interaction: Interaction = { genre: 'aucune' };
  private survol: Point | null = null;
  private pileAnnuler: string[] = [];
  private pileRetablir: string[] = [];
  private simulation = true;
  private sensCourant = true;
  private etiquettes = true;
  private couleurTableau = PLAQUE_CLAIRE;
  private pressePapiers: DonneesComposant | null = null;
  private phases = new Map<string, number>();
  private evenementsVus = new WeakMap<Circuit, number>();
  private tuto: Record<string, boolean> = {};
  private temps = 0;
  private dernierInstant = 0;
  private derniereMajPanneaux = 0;
  private derniereMiniature = 0;
  private sauvegardeDifferee = 0;
  private largeur = 0;
  private hauteur = 0;

  constructor() {
    this.chargerDepuisStockage();
    try {
      this.tuto = JSON.parse(localStorage.getItem(CLE_TUTO) ?? '{}');
    } catch {
      this.tuto = {};
    }
    this.construirePalette();
    this.construireExemples();
    this.brancherOutils();
    this.brancherPlaque();
    this.brancherClavier();
    this.brancherTheme();
    new ResizeObserver(() => this.redimensionner()).observe($('zone-travail'));
    this.redimensionner();
    this.rafraichirDiapos();
    this.rafraichirProprietes();
    this.rafraichirTuto();
    requestAnimationFrame((t) => this.boucle(t));
  }

  private get circuit(): Circuit {
    return this.diapos[this.indice].circuit;
  }

  /* ============================ document ============================ */

  private serialiser(): string {
    const d: DonneesDocument = {
      format: 'simucircuit',
      version: 1,
      couleurTableau: this.couleurTableau,
      courante: this.indice,
      diapos: this.diapos.map((x) => ({ nom: x.nom, circuit: x.circuit.serialiser() })),
    };
    return JSON.stringify(d);
  }

  private restaurer(json: string): void {
    const d = JSON.parse(json) as DonneesDocument;
    if (d.format !== 'simucircuit' || !Array.isArray(d.diapos) || d.diapos.length === 0) {
      throw new Error('Ce fichier n’est pas un projet SimuCircuit.');
    }
    const ancienCircuit = this.diapos[this.indice]?.circuit;
    this.diapos = d.diapos.map((x) => ({ nom: x.nom, circuit: Circuit.charger(x.circuit) }));
    this.indice = Math.min(Math.max(0, d.courante ?? 0), this.diapos.length - 1);
    // Le journal d'alertes n'est pas sauvegardé : on le conserve lors d'un annuler/rétablir
    if (ancienCircuit) {
      this.circuit.journal = ancienCircuit.journal;
      this.circuit.compteurEvenements = ancienCircuit.compteurEvenements;
      this.evenementsVus.set(this.circuit, ancienCircuit.compteurEvenements);
    }
    this.couleurTableau = d.couleurTableau ?? this.couleurTableau;
    $<HTMLInputElement>('couleur-tableau').value = this.couleurTableau;
    this.accorderPlaque();
    if (this.selection && !this.objetSelectionne()) this.selection = null;
  }

  private chargerDepuisStockage(): void {
    try {
      const json = localStorage.getItem(CLE_STOCKAGE);
      if (json) this.restaurer(json);
    } catch {
      /* stockage indisponible ou corrompu : on part d'une plaque vide */
    }
  }

  private planifierSauvegarde(): void {
    clearTimeout(this.sauvegardeDifferee);
    this.sauvegardeDifferee = window.setTimeout(() => {
      try {
        localStorage.setItem(CLE_STOCKAGE, this.serialiser());
        $('etat-sauvegarde').textContent = `Enregistré dans le navigateur à ${new Date().toLocaleTimeString('fr-FR')}`;
      } catch {
        $('etat-sauvegarde').textContent = 'Enregistrement automatique indisponible';
      }
    }, 400);
  }

  /** À appeler AVANT chaque modification, pour pouvoir l'annuler. */
  private memoriser(instantane = this.serialiser()): void {
    this.pileAnnuler.push(instantane);
    if (this.pileAnnuler.length > 100) this.pileAnnuler.shift();
    this.pileRetablir = [];
    this.apresModification();
  }

  private apresModification(): void {
    this.planifierSauvegarde();
    this.majBoutons();
  }

  private annuler(): void {
    const prec = this.pileAnnuler.pop();
    if (!prec) return;
    this.pileRetablir.push(this.serialiser());
    this.restaurer(prec);
    this.toutRafraichir();
  }

  private retablir(): void {
    const suiv = this.pileRetablir.pop();
    if (!suiv) return;
    this.pileAnnuler.push(this.serialiser());
    this.restaurer(suiv);
    this.toutRafraichir();
  }

  private toutRafraichir(): void {
    this.rafraichirDiapos();
    this.rafraichirProprietes();
    this.planifierSauvegarde();
    this.majBoutons();
  }

  private majBoutons(): void {
    $<HTMLButtonElement>('btn-annuler').disabled = this.pileAnnuler.length === 0;
    $<HTMLButtonElement>('btn-retablir').disabled = this.pileRetablir.length === 0;
    const c = this.composantSelectionne();
    $<HTMLButtonElement>('btn-supprimer').disabled = !this.selection;
    $<HTMLButtonElement>('btn-pivoter').disabled = !c || !c.pivotable;
    $<HTMLButtonElement>('btn-retourner').disabled = !c || !c.pivotable;
  }

  /* ============================ sélection ============================ */

  private composantSelectionne(): Composant | undefined {
    return this.selection?.genre === 'composant' ? this.circuit.trouver(this.selection.id) : undefined;
  }
  private filSelectionne(): Fil | undefined {
    return this.selection?.genre === 'fil' ? this.circuit.fils.find((x) => x.id === this.selection!.id) : undefined;
  }
  private objetSelectionne(): Composant | Fil | undefined {
    return this.composantSelectionne() ?? this.filSelectionne();
  }

  private selectionner(s: Selection): void {
    const change = JSON.stringify(s) !== JSON.stringify(this.selection);
    this.selection = s;
    if (change) this.rafraichirProprietes();
    this.majBoutons();
  }

  /* ============================ actions ============================ */

  private supprimerSelection(): void {
    if (!this.selection) return;
    this.memoriser();
    if (this.selection.genre === 'composant') this.circuit.supprimerComposant(this.selection.id);
    else this.circuit.supprimerFil(this.selection.id);
    this.selectionner(null);
  }

  private pivoter(): void {
    const c = this.composantSelectionne();
    if (!c || !c.pivotable) return;
    this.memoriser();
    c.rotation = (c.rotation + 1) & 3;
  }

  private retourner(): void {
    const c = this.composantSelectionne();
    if (!c || !c.pivotable) return;
    this.memoriser();
    c.miroir = !c.miroir;
  }

  private deplacerSelection(dx: number, dy: number): void {
    const c = this.composantSelectionne();
    if (!c) return;
    this.memoriser();
    c.x += dx;
    c.y += dy;
  }

  private reparerTout(): void {
    const abimes = this.circuit.composants.filter((c) => c.detruit);
    if (abimes.length === 0) {
      this.notifier('info', 'Aucun composant à réparer.');
      return;
    }
    this.memoriser();
    abimes.forEach((c) => c.reparer());
    this.notifier('info', `${abimes.length} composant(s) remplacé(s).`);
    this.rafraichirProprietes();
  }

  private copier(): void {
    const c = this.composantSelectionne();
    if (c) this.pressePapiers = c.serialiser();
  }

  private coller(): void {
    if (!this.pressePapiers) return;
    this.memoriser();
    const d = { ...this.pressePapiers, id: nouvelId(), nom: '', detruit: false, x: this.pressePapiers.x + 40, y: this.pressePapiers.y + 40 };
    const c = this.circuit.ajouter(chargerComposant(d));
    this.pressePapiers = c.serialiser();
    this.selectionner({ genre: 'composant', id: c.id });
  }

  private ajouterComposant(element: ElementPalette, x: number, y: number): void {
    this.memoriser();
    const c = element.creer();
    // Évite d'empiler exactement deux composants
    while (this.circuit.composants.some((k) => k.x === x && k.y === y)) {
      x += 40;
      y += 40;
    }
    this.circuit.ajouter(c, x, y);
    this.selectionner({ genre: 'composant', id: c.id });
    this.validerTuto('place');
  }

  private changerSimulation(actif = !this.simulation): void {
    this.simulation = actif;
    $('btn-simulation').classList.toggle('actif', actif);
    $('txt-simulation').textContent = actif ? 'Simulation en cours' : 'Simulation arrêtée';
  }

  /* ============================ palette ============================ */

  private construirePalette(): void {
    const conteneur = $('palette');
    for (const element of PALETTE) {
      const bouton = document.createElement('div');
      bouton.className = 'element-palette';
      bouton.title = `${element.libelle} : glissez-le sur la plaque ou cliquez`;
      const vignette = document.createElement('canvas');
      const span = document.createElement('span');
      span.textContent = element.libelle;
      bouton.append(vignette, span);
      conteneur.append(bouton);
      this.dessinerVignette(vignette, element.creer());
      bouton.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.interaction = {
          genre: 'placement',
          element,
          fantome: element.creer(),
          sx: e.clientX,
          sy: e.clientY,
          bouge: false,
          surPlaque: false,
          x: 0,
          y: 0,
        };
      });
    }
    window.addEventListener('pointermove', (e) => {
      const it = this.interaction;
      if (it.genre !== 'placement') return;
      if (Math.hypot(e.clientX - it.sx, e.clientY - it.sy) > 4) it.bouge = true;
      const r = this.canvas.getBoundingClientRect();
      it.surPlaque = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      const p = this.versMonde(e.clientX - r.left, e.clientY - r.top);
      it.x = aimanter(p.x);
      it.y = aimanter(p.y);
    });
    window.addEventListener('pointerup', () => {
      const it = this.interaction;
      if (it.genre !== 'placement') return;
      this.interaction = { genre: 'aucune' };
      if (it.bouge && it.surPlaque) this.ajouterComposant(it.element, it.x, it.y);
      else if (!it.bouge) {
        const centre = this.versMonde(this.largeur / 2, this.hauteur / 2);
        this.ajouterComposant(it.element, aimanter(centre.x), aimanter(centre.y));
      }
    });
  }

  private dessinerVignette(cv: HTMLCanvasElement, c: Composant): void {
    const dpr = window.devicePixelRatio || 1;
    const L = 76;
    const H = 50;
    cv.width = L * dpr;
    cv.height = H * dpr;
    const ctx = cv.getContext('2d')!;
    const b = boiteLocale(c);
    const k = Math.min((L - 6) / (b.x1 - b.x0), (H - 6) / (b.y1 - b.y0), 1.2);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (L / 2 - ((b.x0 + b.x1) / 2) * k), dpr * (H / 2 - ((b.y0 + b.y1) / 2) * k));
    dessinerComposant(ctx, c, { temps: 0 });
  }

  /* ============================ outils ============================ */

  private brancherOutils(): void {
    $('btn-nouveau').addEventListener('click', async () => {
      const ok = await this.boite('Effacer toutes les diapositives et repartir d’une plaque vide ?', {
        ok: 'Tout effacer',
        danger: true,
      });
      if (ok === null) return;
      this.memoriser();
      this.diapos = [{ nom: 'Diapositive 1', circuit: new Circuit() }];
      this.indice = 0;
      this.selection = null;
      this.toutRafraichir();
    });
    $('btn-enregistrer').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(JSON.parse(this.serialiser()), null, 1)], { type: 'application/json' });
      this.telecharger(blob, `circuit-${new Date().toISOString().slice(0, 10)}.json`);
    });
    $('btn-ouvrir').addEventListener('click', () => $<HTMLInputElement>('fichier').click());
    $<HTMLInputElement>('fichier').addEventListener('change', async (e) => {
      const entree = e.target as HTMLInputElement;
      const fichier = entree.files?.[0];
      entree.value = '';
      if (!fichier) return;
      try {
        const texte = await fichier.text();
        const avant = this.serialiser();
        this.restaurer(texte);
        this.memoriser(avant);
        this.selection = null;
        this.toutRafraichir();
        this.notifier('info', `Projet « ${fichier.name} » ouvert.`);
      } catch (err) {
        this.notifier('danger', `Impossible d’ouvrir ce fichier : ${(err as Error).message}`);
      }
    });
    $('btn-image').addEventListener('click', () => {
      this.canvas.toBlob((b) => b && this.telecharger(b, 'circuit.png'));
    });
    $('btn-aide').addEventListener('click', () => $<HTMLDialogElement>('aide').showModal());
    $('btn-zoom-plus').addEventListener('click', () => this.zoomer(1.2, this.largeur / 2, this.hauteur / 2));
    $('btn-zoom-moins').addEventListener('click', () => this.zoomer(1 / 1.2, this.largeur / 2, this.hauteur / 2));
    $('btn-zoom').addEventListener('click', () => this.zoomer(1 / this.vue.zoom, this.largeur / 2, this.hauteur / 2));

    $('btn-simulation').addEventListener('click', () => this.changerSimulation());
    $('btn-supprimer').addEventListener('click', () => this.supprimerSelection());
    $('btn-annuler').addEventListener('click', () => this.annuler());
    $('btn-retablir').addEventListener('click', () => this.retablir());
    $('btn-pivoter').addEventListener('click', () => this.pivoter());
    $('btn-retourner').addEventListener('click', () => this.retourner());
    $('btn-reparer').addEventListener('click', () => this.reparerTout());
    $<HTMLInputElement>('chk-courant').addEventListener('change', (e) => (this.sensCourant = (e.target as HTMLInputElement).checked));
    $<HTMLInputElement>('chk-etiquettes').addEventListener('change', (e) => (this.etiquettes = (e.target as HTMLInputElement).checked));
    const couleur = $<HTMLInputElement>('couleur-tableau');
    couleur.value = this.couleurTableau;
    couleur.addEventListener('input', () => {
      this.couleurTableau = couleur.value;
      this.planifierSauvegarde();
    });

    $('btn-diapo-ajouter').addEventListener('click', () => {
      this.memoriser();
      this.diapos.push({ nom: `Diapositive ${this.diapos.length + 1}`, circuit: new Circuit() });
      this.allerDiapo(this.diapos.length - 1);
    });
    $('btn-diapo-dupliquer').addEventListener('click', () => {
      this.memoriser();
      const copie = Circuit.charger(JSON.parse(JSON.stringify(this.circuit.serialiser())));
      this.diapos.splice(this.indice + 1, 0, { nom: `${this.diapos[this.indice].nom} (copie)`, circuit: copie });
      this.allerDiapo(this.indice + 1);
    });
    $('btn-diapo-supprimer').addEventListener('click', async () => {
      if (this.diapos.length <= 1) {
        this.notifier('info', 'Il faut garder au moins une diapositive.');
        return;
      }
      const nom = this.diapos[this.indice].nom;
      const ok = await this.boite(`Supprimer la diapositive « ${nom} » ?`, { ok: 'Supprimer', danger: true });
      if (ok === null) return;
      this.memoriser();
      this.diapos.splice(this.indice, 1);
      this.allerDiapo(Math.min(this.indice, this.diapos.length - 1));
      this.notifier('info', `Diapositive « ${nom} » supprimée (Ctrl+Z pour la récupérer).`);
    });

    $('btn-effacer-journal').addEventListener('click', () => {
      this.circuit.journal = [];
      this.majAlertes();
    });

    document.querySelectorAll<HTMLButtonElement>('.replier').forEach((b) =>
      b.addEventListener('click', () => {
        const cible = $(b.dataset.cible!);
        cible.hidden = !cible.hidden;
        b.classList.toggle('ferme', cible.hidden);
      }),
    );
  }

  /**
   * Fenêtre de confirmation ou de saisie intégrée à la page.
   * Remplace confirm() et prompt(), que certains navigateurs bloquent sans rien
   * afficher (case « Empêcher ce site d'ouvrir d'autres boîtes de dialogue »,
   * navigateurs intégrés) : l'action était alors annulée silencieusement.
   * @returns le texte saisi (ou « ok » sans saisie), null si l'on annule
   */
  private boite(message: string, options: { ok?: string; saisie?: string; danger?: boolean } = {}): Promise<string | null> {
    const d = $<HTMLDialogElement>('boite');
    const saisie = $<HTMLInputElement>('boite-saisie');
    const ok = $<HTMLButtonElement>('boite-ok');
    $('boite-message').textContent = message;
    ok.textContent = options.ok ?? 'OK';
    ok.classList.toggle('btn-danger', !!options.danger);
    saisie.hidden = options.saisie === undefined;
    saisie.value = options.saisie ?? '';
    d.returnValue = '';
    return new Promise((resoudre) => {
      const valider = (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          d.close('ok');
        }
      };
      saisie.addEventListener('keydown', valider);
      d.addEventListener(
        'close',
        () => {
          saisie.removeEventListener('keydown', valider);
          resoudre(d.returnValue === 'ok' ? (options.saisie !== undefined ? saisie.value : 'ok') : null);
        },
        { once: true },
      );
      d.showModal();
      if (options.saisie !== undefined) saisie.select();
      else ok.focus();
    });
  }

  private telecharger(blob: Blob, nom: string): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nom;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private allerDiapo(i: number): void {
    this.indice = i;
    this.selection = null;
    this.toutRafraichir();
  }

  /* ============================ plaque ============================ */

  private redimensionner(): void {
    const zone = $('zone-travail');
    const dpr = window.devicePixelRatio || 1;
    this.largeur = zone.clientWidth;
    this.hauteur = zone.clientHeight;
    this.canvas.width = Math.max(1, Math.round(this.largeur * dpr));
    this.canvas.height = Math.max(1, Math.round(this.hauteur * dpr));
  }

  private versMonde(sx: number, sy: number): Point {
    return { x: (sx - this.vue.x) / this.vue.zoom, y: (sy - this.vue.y) / this.vue.zoom };
  }

  private coordonnees(e: MouseEvent): { sx: number; sy: number; p: Point } {
    const r = this.canvas.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    return { sx, sy, p: this.versMonde(sx, sy) };
  }

  private zoomer(facteur: number, sx: number, sy: number): void {
    const z = Math.min(3, Math.max(0.3, this.vue.zoom * facteur));
    const p = this.versMonde(sx, sy);
    this.vue.zoom = z;
    this.vue.x = sx - p.x * z;
    this.vue.y = sy - p.y * z;
    $('btn-zoom').textContent = `${Math.round(z * 100)} %`;
  }

  private trouverBorne(p: Point): ExtremiteFil | null {
    const rayon = Math.max(9, 7 / this.vue.zoom);
    const comps = this.circuit.composants;
    for (let k = comps.length - 1; k >= 0; k--) {
      const c = comps[k];
      for (let i = 0; i < c.bornes().length; i++) {
        const b = positionBorne(c, i);
        if (Math.hypot(b.x - p.x, b.y - p.y) <= rayon) return { composant: c.id, borne: i };
      }
    }
    return null;
  }

  private trouverComposant(p: Point): Composant | null {
    const comps = this.circuit.composants;
    for (let k = comps.length - 1; k >= 0; k--) if (contient(comps[k], p)) return comps[k];
    return null;
  }

  private trouverFil(p: Point): { fil: Fil; segment: number } | null {
    const tol = Math.max(5, 6 / this.vue.zoom);
    for (let k = this.circuit.fils.length - 1; k >= 0; k--) {
      const fil = this.circuit.fils[k];
      const t = traceFil(this.circuit, fil);
      if (!t) continue;
      for (let i = 1; i < t.length; i++) if (distanceSegment(p, t[i - 1], t[i]) <= tol) return { fil, segment: i - 1 };
    }
    return null;
  }

  private trouverPointFil(p: Point): { fil: Fil; index: number } | null {
    const fil = this.filSelectionne();
    if (!fil) return null;
    const i = fil.points.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) <= Math.max(7, 7 / this.vue.zoom));
    return i >= 0 ? { fil, index: i } : null;
  }

  private brancherPlaque(): void {
    const cv = this.canvas;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const { sx, sy } = this.coordonnees(e);
        this.zoomer(Math.pow(1.0015, -e.deltaY), sx, sy);
      },
      { passive: false },
    );

    cv.addEventListener('pointerdown', (e) => {
      const { sx, sy, p } = this.coordonnees(e);
      cv.setPointerCapture(e.pointerId);
      if (e.button === 1 || e.button === 2) {
        this.interaction = { genre: 'pan', sx, sy, vx: this.vue.x, vy: this.vue.y };
        return;
      }
      // 1. Borne : début d'un fil
      const borne = this.trouverBorne(p);
      if (borne) {
        this.interaction = { genre: 'fil', depart: borne, x: p.x, y: p.y };
        return;
      }
      // 2. Coude du fil sélectionné
      const pt = this.trouverPointFil(p);
      if (pt) {
        this.interaction = { genre: 'point', filId: pt.fil.id, index: pt.index, instantane: this.serialiser(), bouge: false };
        return;
      }
      // 3. Composant
      const c = this.trouverComposant(p);
      if (c) {
        this.selectionner({ genre: 'composant', id: c.id });
        const l = versLocal(c, p.x, p.y);
        if (c instanceof Oscilloscope) {
          const z = zoneOscilloscope(l);
          if (z) {
            this.memoriser();
            if (z.type === 'volts') c.cran('voltsDiv', z.sens);
            else if (z.type === 'temps') c.cran('tempsDiv', z.sens);
            else if (z.type === 'ypos') c.ecrire('positionY', Math.max(-4, Math.min(4, c.num('positionY') + 0.5 * z.sens)));
            else if (z.type === 'auto') c.ecrire('auto', c.params.auto !== true);
            else if (z.type === 'ecran') {
              // Clic sur l'écran : le curseur le plus proche vient sous la souris
              const cle = Math.abs(z.div - c.num('t1')) <= Math.abs(z.div - c.num('t2')) ? 't1' : 't2';
              c.ecrire(cle, Math.round(z.div * 20) / 20);
              this.interaction = { genre: 'curseurOscillo', id: c.id, cle };
              return;
            }
            this.rafraichirProprietes();
            return;
          }
        }
        if (c instanceof Multimetre) {
          const i = boutonMultimetre(l);
          if (i >= 0) {
            this.memoriser();
            c.ecrire('mode', MODES_MULTIMETRE[i].mode);
            this.rafraichirProprietes();
            return;
          }
        }
        if (c instanceof Poussoir && Math.hypot(l.x, l.y + 1) <= 13) {
          c.appuye = true;
          this.interaction = { genre: 'poussoir', id: c.id };
          return;
        }
        this.interaction = { genre: 'deplacer', id: c.id, dx: p.x - c.x, dy: p.y - c.y, instantane: this.serialiser(), bouge: false, sx, sy };
        return;
      }
      // 4. Fil
      const tf = this.trouverFil(p);
      if (tf) {
        this.selectionner({ genre: 'fil', id: tf.fil.id });
        this.interaction = { genre: 'pli', filId: tf.fil.id, segment: tf.segment, sx, sy, instantane: this.serialiser() };
        return;
      }
      // 5. Fond : désélection et déplacement de la vue
      this.selectionner(null);
      this.interaction = { genre: 'pan', sx, sy, vx: this.vue.x, vy: this.vue.y };
    });

    cv.addEventListener('pointermove', (e) => {
      const { sx, sy, p } = this.coordonnees(e);
      this.survol = p;
      const it = this.interaction;
      switch (it.genre) {
        case 'pan':
          this.vue.x = it.vx + sx - it.sx;
          this.vue.y = it.vy + sy - it.sy;
          break;
        case 'fil':
          it.x = p.x;
          it.y = p.y;
          break;
        case 'deplacer': {
          const c = this.circuit.trouver(it.id);
          if (!c) break;
          const nx = aimanter(p.x - it.dx);
          const ny = aimanter(p.y - it.dy);
          if ((nx !== c.x || ny !== c.y) && (it.bouge || Math.hypot(sx - it.sx, sy - it.sy) > 3)) {
            if (!it.bouge) this.memoriser(it.instantane);
            it.bouge = true;
            c.x = nx;
            c.y = ny;
          }
          break;
        }
        case 'point': {
          const fil = this.circuit.fils.find((x) => x.id === it.filId);
          if (!fil) break;
          const q = { x: aimanter(p.x), y: aimanter(p.y) };
          if (q.x !== fil.points[it.index].x || q.y !== fil.points[it.index].y) {
            if (!it.bouge) this.memoriser(it.instantane);
            it.bouge = true;
            fil.points[it.index] = q;
          }
          break;
        }
        case 'curseurOscillo': {
          const c = this.circuit.trouver(it.id);
          if (!(c instanceof Oscilloscope)) break;
          const div = (versLocal(c, p.x, p.y).x - ECRAN_OSCILLO.x0) / ECRAN_OSCILLO.div;
          c.ecrire(it.cle, Math.max(0, Math.min(ECRAN_OSCILLO.nx, Math.round(div * 20) / 20)));
          break;
        }
        case 'pli': {
          if (Math.hypot(sx - it.sx, sy - it.sy) < 5) break;
          const fil = this.circuit.fils.find((x) => x.id === it.filId);
          if (!fil) break;
          this.memoriser(it.instantane);
          fil.points.splice(it.segment, 0, { x: aimanter(p.x), y: aimanter(p.y) });
          this.interaction = { genre: 'point', filId: fil.id, index: it.segment, instantane: '', bouge: true };
          break;
        }
      }
      this.majCurseur(p);
    });

    const fin = (e: PointerEvent) => {
      const { p } = this.coordonnees(e);
      const it = this.interaction;
      if (it.genre === 'placement') return; // traité par l'écouteur de la palette (window)
      this.interaction = { genre: 'aucune' };
      switch (it.genre) {
        case 'fil': {
          const arrivee = this.trouverBorne(p);
          if (!arrivee) break;
          if (arrivee.composant === it.depart.composant && arrivee.borne === it.depart.borne) break;
          const deja = this.circuit.fils.some(
            (x) =>
              (x.a.composant === it.depart.composant && x.a.borne === it.depart.borne && x.b.composant === arrivee.composant && x.b.borne === arrivee.borne) ||
              (x.b.composant === it.depart.composant && x.b.borne === it.depart.borne && x.a.composant === arrivee.composant && x.a.borne === arrivee.borne),
          );
          if (deja) break;
          this.memoriser();
          const ca = this.circuit.trouver(it.depart.composant)!;
          const cb = this.circuit.trouver(arrivee.composant)!;
          const fil = this.circuit.relier(ca, it.depart.borne, cb, arrivee.borne, this.couleurParDefaut(it.depart, arrivee));
          this.selectionner({ genre: 'fil', id: fil.id });
          this.validerTuto('fil');
          break;
        }
        case 'deplacer': {
          const c = this.circuit.trouver(it.id);
          if (!it.bouge && c instanceof Interrupteur && !(c instanceof Poussoir)) {
            this.memoriser(it.instantane);
            c.basculer();
            this.rafraichirProprietes();
          }
          break;
        }
        case 'curseurOscillo':
          this.rafraichirProprietes();
          this.planifierSauvegarde();
          break;
        case 'poussoir': {
          const c = this.circuit.trouver(it.id);
          if (c instanceof Poussoir) c.appuye = false;
          break;
        }
      }
    };
    cv.addEventListener('pointerup', fin);
    cv.addEventListener('pointercancel', fin);
    cv.addEventListener('pointerleave', () => (this.survol = null));

    cv.addEventListener('dblclick', (e) => {
      const { p } = this.coordonnees(e);
      const pt = this.trouverPointFil(p);
      if (pt) {
        this.memoriser();
        pt.fil.points.splice(pt.index, 1);
        return;
      }
      const tf = this.trouverFil(p);
      if (tf) {
        this.memoriser();
        tf.fil.points.splice(tf.segment, 0, { x: aimanter(p.x), y: aimanter(p.y) });
        this.selectionner({ genre: 'fil', id: tf.fil.id });
      }
    });
  }

  private couleurParDefaut(a: ExtremiteFil, b: ExtremiteFil): string {
    const polarite = (e: ExtremiteFil) => this.circuit.trouver(e.composant)?.bornes()[e.borne]?.polarite;
    const pa = polarite(a);
    const pb = polarite(b);
    if (pa === 'plus' || pb === 'plus') return ROUGE;
    if (pa === 'moins' || pb === 'moins') return NOIR;
    return this.circuit.fils.length % 2 ? VERT : BLEU;
  }

  private majCurseur(p: Point): void {
    let curseur = 'default';
    if (this.interaction.genre === 'pan') curseur = 'grabbing';
    else if (this.interaction.genre === 'fil' || this.trouverBorne(p)) curseur = 'crosshair';
    else {
      const c = this.trouverComposant(p);
      const zo = c instanceof Oscilloscope ? zoneOscilloscope(versLocal(c, p.x, p.y)) : null;
      if (this.interaction.genre === 'curseurOscillo' || zo?.type === 'ecran') curseur = 'col-resize';
      else if (zo) curseur = 'pointer';
      else if (c instanceof Multimetre && boutonMultimetre(versLocal(c, p.x, p.y)) >= 0) curseur = 'pointer';
      else if (c instanceof Interrupteur) curseur = 'pointer';
      else if (c) curseur = 'move';
      else if (this.trouverFil(p)) curseur = 'pointer';
    }
    this.canvas.style.cursor = curseur;
  }

  /* ============================ clavier ============================ */

  private brancherClavier(): void {
    window.addEventListener('keydown', (e) => {
      const cible = e.target as HTMLElement;
      if (cible.closest('input, select, textarea, dialog')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const touche = e.key.toLowerCase();
      if (ctrl && touche === 'z' && !e.shiftKey) this.annuler();
      else if (ctrl && (touche === 'y' || (touche === 'z' && e.shiftKey))) this.retablir();
      else if (ctrl && touche === 'c') this.copier();
      else if (ctrl && touche === 'v') this.coller();
      else if (ctrl) return;
      else if (touche === 'r') this.pivoter();
      else if (touche === 'f') this.retourner();
      else if (touche === 'd' || e.key === 'Delete' || e.key === 'Backspace') this.supprimerSelection();
      else if (e.key === 'ArrowUp') this.deplacerSelection(0, -20);
      else if (e.key === 'ArrowDown') this.deplacerSelection(0, 20);
      else if (e.key === 'ArrowLeft') this.deplacerSelection(-20, 0);
      else if (e.key === 'ArrowRight') this.deplacerSelection(20, 0);
      else if (e.key === ' ') this.changerSimulation();
      else if (e.key === 'Escape') {
        this.interaction = { genre: 'aucune' };
        this.selectionner(null);
      } else return;
      e.preventDefault();
    });
  }

  /* ============================ boucle ============================ */

  private boucle(t: number): void {
    const dt = this.dernierInstant ? Math.min(0.05, (t - this.dernierInstant) / 1000) : 1 / 60;
    this.dernierInstant = t;
    this.temps += dt;
    if (this.simulation) {
      this.circuit.pas(dt);
      this.signalerEvenements();
      this.controlerTuto();
    }
    this.dessiner(dt);
    if (t - this.derniereMajPanneaux > 150) {
      this.derniereMajPanneaux = t;
      this.majMesures();
      this.majAlertes();
      this.majBandeau();
    }
    if (t - this.derniereMiniature > 1000) {
      this.derniereMiniature = t;
      this.dessinerMiniature(this.indice);
    }
    requestAnimationFrame((t2) => this.boucle(t2));
  }

  private signalerEvenements(): void {
    const c = this.circuit;
    const vus = this.evenementsVus.get(c) ?? 0;
    if (c.compteurEvenements > vus) {
      const nouveaux = c.journal.slice(-(c.compteurEvenements - vus));
      nouveaux.forEach((ev) => this.notifier(ev.niveau, ev.message));
      this.evenementsVus.set(c, c.compteurEvenements);
      this.rafraichirProprietes();
    }
  }

  private notifier(niveau: 'info' | 'avertissement' | 'danger', message: string): void {
    const zone = $('notifications');
    const n = document.createElement('div');
    n.className = `notification ${niveau}`;
    n.textContent = message;
    zone.append(n);
    while (zone.children.length > 4) zone.firstElementChild?.remove();
    setTimeout(() => n.remove(), 7000);
  }

  private majBandeau(): void {
    const b = $('bandeau');
    const courts = this.circuit.composants.filter((c) => c instanceof Pile && c.courtCircuit);
    if (courts.length) {
      b.className = 'bandeau';
      b.textContent = `⚠ COURT-CIRCUIT sur ${courts.map((c) => c.nom).join(', ')} ! Débranchez le fil fautif.`;
      b.hidden = false;
    } else if (this.circuit.erreur && this.circuit.erreur.startsWith('Erreur')) {
      b.className = 'bandeau';
      b.textContent = this.circuit.erreur;
      b.hidden = false;
    } else if (!this.simulation) {
      b.className = 'bandeau pause';
      b.textContent = '⏸ Simulation arrêtée — appuyez sur Espace pour la relancer';
      b.hidden = false;
    } else b.hidden = true;
  }

  /* ============================ dessin ============================ */

  private dessiner(dt: number): void {
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const { x: vx, y: vy, zoom } = this.vue;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.largeur, this.hauteur);
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * vx, dpr * vy);
    const h = this.versMonde(0, 0);
    const b = this.versMonde(this.largeur, this.hauteur);
    dessinerPlaque(ctx, this.couleurTableau, h.x - 20, h.y - 20, b.x + 20, b.y + 20, zoom);

    const circuit = this.circuit;
    const sel = this.selection;
    for (const c of circuit.composants) {
      dessinerComposant(ctx, c, {
        temps: this.temps,
        selectionne: sel?.genre === 'composant' && sel.id === c.id,
        etiquettes: this.etiquettes,
      });
    }

    // Fils (au-dessus des composants, comme des cordons)
    const courtCircuit = circuit.composants.some((c) => c instanceof Pile && c.courtCircuit);
    const iMax = Math.max(0, ...circuit.composants.filter((c) => c instanceof Pile && c.courtCircuit).map((c) => Math.abs(c.courant)));
    for (const fil of circuit.fils) {
      const t = traceFil(circuit, fil);
      if (!t) continue;
      const alerte = courtCircuit && Math.abs(fil.courant) > 0.5 * iMax;
      dessinerFil(ctx, t, fil.couleur, sel?.genre === 'fil' && sel.id === fil.id, alerte, this.temps);
      if (this.sensCourant && this.simulation && Math.abs(fil.courant) > 1e-5) {
        // Vitesse logarithmique : visible de 10 µA à plusieurs ampères
        const vitesse = Math.sign(fil.courant) * Math.min(260, 25 * Math.log10(1 + Math.abs(fil.courant) * 1e5));
        const phase = (this.phases.get(fil.id) ?? 0) + vitesse * dt;
        this.phases.set(fil.id, phase);
        dessinerCourant(ctx, t, phase);
      }
    }

    // Fil en cours de tracé
    const it = this.interaction;
    if (it.genre === 'fil') {
      const c = circuit.trouver(it.depart.composant);
      if (c) {
        const a = positionBorne(c, it.depart.borne);
        const cible = this.trouverBorne({ x: it.x, y: it.y });
        const fin = cible ? positionBorne(circuit.trouver(cible.composant)!, cible.borne) : { x: it.x, y: it.y };
        ctx.save();
        ctx.globalAlpha = 0.75;
        dessinerFil(ctx, [a, fin], this.couleurParDefaut(it.depart, cible ?? it.depart), false, false, 0);
        ctx.restore();
      }
    }
    if (it.genre === 'placement' && it.surPlaque && it.bouge) {
      it.fantome.x = it.x;
      it.fantome.y = it.y;
      dessinerComposant(ctx, it.fantome, { temps: this.temps, fantome: true });
    }

    // Bornes : mise en évidence au survol
    if (this.survol && it.genre !== 'pan') {
      const borne = this.trouverBorne(this.survol);
      if (borne) {
        const c = circuit.trouver(borne.composant)!;
        const p = positionBorne(c, borne.borne);
        ctx.save();
        ctx.strokeStyle = '#13a538';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        this.infobulle(`${c.nom} — borne ${c.bornes()[borne.borne].nom}`, this.survol);
      } else if (it.genre === 'aucune') {
        const c = this.trouverComposant(this.survol);
        if (c && !(c instanceof Multimetre) && !(c instanceof Wattmetre) && !(c instanceof Oscilloscope)) this.infobulle(this.resume(c), this.survol);
        else if (!c) {
          const tf = this.trouverFil(this.survol);
          if (tf) this.infobulle(`Fil : I = ${f(Math.abs(tf.fil.courant), 'A')}`, this.survol);
        }
      }
    }
  }

  private resume(c: Composant): string {
    const lignes = this.circuit.regimeVariable
      ? [
          `${c.nom} (${c.libelleType})`,
          `U eff = ${f(c.tensionEff, 'V')}`,
          `I eff = ${f(c.courantEff, 'A')}`,
          `P moy = ${f(Math.abs(c.puissanceMoy), 'W')}`,
        ]
      : [`${c.nom} (${c.libelleType})`, `U = ${f(c.tension, 'V')}`, `I = ${f(c.courant, 'A')}`, `P = ${f(Math.abs(c.puissance), 'W')}`];
    if (c.detruit) lignes.push(c instanceof Led ? '✖ Grillée' : '✖ Hors d’usage');
    return lignes.join('\n');
  }

  private infobulle(texte: string, p: Point): void {
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sx = p.x * this.vue.zoom + this.vue.x + 14;
    const sy = p.y * this.vue.zoom + this.vue.y + 14;
    const lignes = texte.split('\n');
    ctx.font = '12px system-ui, sans-serif';
    const l = Math.max(...lignes.map((x) => ctx.measureText(x).width)) + 14;
    const h = lignes.length * 16 + 8;
    const x = Math.min(sx, this.largeur - l - 4);
    const y = Math.min(sy, this.hauteur - h - 4);
    ctx.fillStyle = 'rgba(30,35,40,0.9)';
    ctx.beginPath();
    ctx.roundRect(x, y, l, h, 5);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'top';
    lignes.forEach((ligne, i) => ctx.fillText(ligne, x + 7, y + 6 + i * 16));
    ctx.restore();
  }

  /* ============================ diapositives ============================ */

  private rafraichirDiapos(): void {
    const liste = $('liste-diapos');
    liste.replaceChildren();
    this.diapos.forEach((d, i) => {
      const b = document.createElement('button');
      b.className = `diapo${i === this.indice ? ' active' : ''}`;
      b.title = `${d.nom} (double-clic pour renommer)`;
      const cv = document.createElement('canvas');
      const span = document.createElement('span');
      span.textContent = `${i + 1}. ${d.nom}`;
      b.append(cv, span);
      b.addEventListener('click', () => i !== this.indice && this.allerDiapo(i));
      b.addEventListener('dblclick', async () => {
        const nom = await this.boite('Nom de la diapositive :', { ok: 'Renommer', saisie: d.nom });
        if (nom && nom.trim()) {
          this.memoriser();
          d.nom = nom.trim();
          this.rafraichirDiapos();
        }
      });
      liste.append(b);
    });
    this.diapos.forEach((_, i) => this.dessinerMiniature(i));
  }

  private dessinerMiniature(i: number): void {
    const cv = $('liste-diapos').children[i]?.querySelector('canvas');
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const L = cv.clientWidth || 140;
    const H = cv.clientHeight || 82;
    cv.width = L * dpr;
    cv.height = H * dpr;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = this.couleurTableau;
    ctx.fillRect(0, 0, cv.width, cv.height);
    const circuit = this.diapos[i].circuit;
    if (circuit.composants.length === 0) return;
    const boites = circuit.composants.map(boiteMonde);
    const x0 = Math.min(...boites.map((b) => b.x0)) - 20;
    const y0 = Math.min(...boites.map((b) => b.y0)) - 20;
    const x1 = Math.max(...boites.map((b) => b.x1)) + 20;
    const y1 = Math.max(...boites.map((b) => b.y1)) + 20;
    const k = Math.min(L / (x1 - x0), H / (y1 - y0), 0.6);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (L / 2 - ((x0 + x1) / 2) * k), dpr * (H / 2 - ((y0 + y1) / 2) * k));
    for (const c of circuit.composants) dessinerComposant(ctx, c, { temps: this.temps });
    for (const fil of circuit.fils) {
      const t = traceFil(circuit, fil);
      if (t) dessinerFil(ctx, t, fil.couleur, false, false, 0);
    }
  }

  /* ============================ propriétés ============================ */

  private rafraichirProprietes(): void {
    const zone = $('proprietes');
    zone.replaceChildren();
    const c = this.composantSelectionne();
    const fil = this.filSelectionne();
    if (!c && !fil) {
      const p = document.createElement('p');
      p.className = 'vide';
      p.textContent = 'Sélectionnez un composant ou un fil pour voir et modifier ses propriétés.';
      zone.append(p);
      return;
    }
    if (fil) {
      this.proprietesFil(zone, fil);
      return;
    }
    const comp = c!;
    const titre = document.createElement('div');
    titre.className = 'titre-selection';
    titre.textContent = comp.libelleType;
    zone.append(titre);

    // Repère
    zone.append(
      this.champTexte('Repère', comp.nom, (v) => {
        if (!v.trim()) return false;
        this.memoriser();
        comp.nom = v.trim();
        return true;
      }),
    );

    // État
    if (comp.detruit) {
      const etat = document.createElement('div');
      etat.className = 'etat danger';
      etat.textContent =
        comp instanceof Led ? '✖ LED grillée' : comp instanceof Multimetre ? '✖ Fusible fondu' : '✖ Composant brûlé';
      zone.append(etat);
    }

    // Mesures en direct
    const dl = document.createElement('dl');
    dl.className = 'mesures';
    dl.id = 'mesures-direct';
    zone.append(dl);

    // Paramètres
    for (const prop of comp.proprietes()) {
      const valeur = comp.params[prop.cle];
      if (prop.type === 'nombre') {
        const champ = zone.appendChild(
          this.champTexte(
            prop.libelle,
            // « 4700 » s'affiche « 4,7k » : même notation que celle acceptée en saisie
            f(Number(valeur), '§', 4, true).replace(' ', '').replace('§', ''),
            (v) => {
              const x = lireValeur(v);
              if (!Number.isFinite(x) || (prop.min !== undefined && x < prop.min) || (prop.max !== undefined && x > prop.max)) return false;
              this.memoriser();
              comp.ecrire(prop.cle, x);
              this.rafraichirProprietes();
              return true;
            },
            prop.unite,
            prop.aide,
          ),
        );
        if (prop.curseur) this.ajouterCurseur(champ, comp, prop.cle, prop.curseur);
      } else if (prop.type === 'choix') {
        zone.append(
          this.champChoix(prop.libelle, String(valeur), prop.choix ?? [], (v) => {
            this.memoriser();
            comp.ecrire(prop.cle, v);
            this.rafraichirProprietes();
          }),
        );
      } else if (prop.type === 'case') {
        const champ = document.createElement('label');
        champ.className = 'champ';
        champ.style.flexDirection = 'row';
        champ.style.gap = '6px';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = valeur === true;
        cb.addEventListener('change', () => {
          this.memoriser();
          comp.ecrire(prop.cle, cb.checked);
        });
        champ.append(cb, document.createTextNode(prop.libelle));
        zone.append(champ);
      }
    }

    // Actions
    const actions = document.createElement('div');
    actions.className = 'actions';
    if (comp.detruit) {
      actions.append(
        this.bouton(comp instanceof Multimetre ? 'Remplacer le fusible' : 'Remplacer le composant', () => {
          this.memoriser();
          comp.reparer();
          this.rafraichirProprietes();
        }, true),
      );
    }
    if (comp instanceof Interrupteur && !(comp instanceof Poussoir)) {
      actions.append(
        this.bouton(comp.estFerme() ? 'Ouvrir' : 'Fermer', () => {
          this.memoriser();
          comp.basculer();
          this.rafraichirProprietes();
        }),
      );
    }
    if (comp.pivotable) actions.append(this.bouton('Pivoter', () => this.pivoter()));
    actions.append(this.bouton('Supprimer', () => this.supprimerSelection()));
    zone.append(actions);
    this.majMesures();
  }

  private proprietesFil(zone: HTMLElement, fil: Fil): void {
    const titre = document.createElement('div');
    titre.className = 'titre-selection';
    const a = this.circuit.trouver(fil.a.composant);
    const b = this.circuit.trouver(fil.b.composant);
    titre.textContent = `Fil ${a?.nom ?? '?'} (${a?.bornes()[fil.a.borne]?.nom}) → ${b?.nom ?? '?'} (${b?.bornes()[fil.b.borne]?.nom})`;
    zone.append(titre);
    const dl = document.createElement('dl');
    dl.className = 'mesures';
    dl.id = 'mesures-direct';
    zone.append(dl);
    zone.append(
      this.champChoix('Couleur', fil.couleur, COULEURS_FILS, (v) => {
        this.memoriser();
        fil.couleur = v;
      }),
    );
    const actions = document.createElement('div');
    actions.className = 'actions';
    if (fil.points.length) {
      actions.append(
        this.bouton('Redresser', () => {
          this.memoriser();
          fil.points = [];
        }),
      );
    }
    actions.append(this.bouton('Supprimer', () => this.supprimerSelection()));
    zone.append(actions);
    this.majMesures();
  }

  /** Curseur de réglage en direct (tension, fréquence) : le circuit réagit pendant le glissement. */
  private ajouterCurseur(
    champ: HTMLElement,
    comp: Composant,
    cle: string,
    c: { min: number; max: number; pas: number; log?: boolean },
  ): void {
    const curseur = document.createElement('input');
    curseur.type = 'range';
    // Échelle logarithmique (fréquence) : autant de course pour 1 → 10 Hz que pour 100 Hz → 1 kHz
    const versCurseur = (v: number) => (c.log ? Math.log10(Math.max(c.min, v)) : v);
    const depuisCurseur = (x: number) => {
      if (!c.log) return x;
      // Les bouts de course donnent exactement le minimum et le maximum
      if (x >= Math.log10(c.max) - 0.004) return c.max;
      if (x <= Math.log10(c.min) + 0.004) return c.min;
      const v = 10 ** x;
      return Number(v.toPrecision(v < 10 ? 2 : 3));
    };
    curseur.min = String(versCurseur(c.min));
    curseur.max = String(versCurseur(c.max));
    curseur.step = c.log ? '0.005' : String(c.pas);
    curseur.value = String(versCurseur(comp.num(cle)));
    curseur.className = 'curseur';
    curseur.setAttribute('aria-label', cle);
    const texte = champ.querySelector<HTMLInputElement>('input[type=text]')!;
    let memorise = false;
    const debut = () => {
      if (!memorise) this.memoriser();
      memorise = true;
    };
    curseur.addEventListener('pointerdown', debut);
    curseur.addEventListener('keydown', debut);
    curseur.addEventListener('input', () => {
      debut();
      const v = depuisCurseur(Number(curseur.value));
      comp.ecrire(cle, v);
      texte.value = f(v, '§', 4, true).replace(' ', '').replace('§', '');
      texte.classList.remove('invalide');
    });
    curseur.addEventListener('change', () => {
      memorise = false;
      this.planifierSauvegarde();
    });
    champ.append(curseur);
  }

  private majMesures(): void {
    const dl = document.getElementById('mesures-direct');
    if (!dl) return;
    const lignes: [string, string][] = [];
    const c = this.composantSelectionne();
    const fil = this.filSelectionne();
    const ac = this.circuit.regimeVariable;
    if (fil) lignes.push([ac ? 'Courant instantané' : 'Courant', f(Math.abs(fil.courant), 'A')]);
    else if (c instanceof Multimetre) {
      lignes.push(['Lecture', c.mode === 'off' ? 'appareil éteint' : c.affichage()]);
    } else if (c instanceof Oscilloscope) {
      const dT = c.ecartCurseurs();
      lignes.push(['ΔT (T2 − T1)', f(dT, 's')], ['1/ΔT', dT > 0 ? f(1 / dT, 'Hz') : '—']);
      const m = c.mesures;
      if (m) {
        lignes.push(
          ['Période T', Number.isNaN(m.periode) ? 'moins de 2 périodes à l’écran' : f(m.periode, 's')],
          ['Fréquence f', Number.isNaN(m.periode) ? '—' : f(m.frequence, 'Hz')],
          ['Tension max', f(m.max, 'V')],
          ['Crête à crête', f(m.crete, 'V')],
          ['Efficace', f(m.efficace, 'V')],
        );
      }
    } else if (c instanceof Wattmetre) {
      lignes.push(
        [ac ? 'Puissance moyenne' : 'Puissance P', f(c.pAffichee, 'W', 4)],
        [ac ? 'Tension efficace' : 'Tension U', f(c.uAffichee, 'V', 4)],
        [ac ? 'Courant efficace' : 'Courant I', f(c.iAffichee, 'A', 4)],
      );
    } else if (c && ac) {
      lignes.push(
        ['Tension efficace', f(c.tensionEff, 'V')],
        ['Courant efficace', f(c.courantEff, 'A')],
        [c instanceof Pile ? 'Puissance fournie' : 'Puissance moyenne', f(Math.abs(c.puissanceMoy), 'W')],
      );
      if (c instanceof GenerateurAlternatif) lignes.push(['Tension crête Û', f(c.crete(), 'V')], ['Période T', f(1 / c.num('frequence'), 's')]);
      if (c instanceof Led) lignes.push(['Luminosité', `${Math.round(Math.min(1, c.luminosite) * 100)} %`]);
      if (c instanceof Resistance || c instanceof Led) lignes.push(['Échauffement', `${Math.round(Math.min(1, c.echauffement) * 100)} %`]);
    } else if (c) {
      lignes.push(['Tension U', f(c.tension, 'V')], ['Courant I', f(c.courant, 'A')], [c instanceof Pile ? 'Puissance fournie' : 'Puissance P', f(Math.abs(c.puissance), 'W')]);
      if (c instanceof Led) lignes.push(['Luminosité', `${Math.round(Math.min(1, c.luminosite) * 100)} %`]);
      if (c instanceof Resistance || c instanceof Led) lignes.push(['Échauffement', `${Math.round(Math.min(1, c.echauffement) * 100)} %`]);
    }
    dl.replaceChildren(
      ...lignes.flatMap(([k, v]) => {
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        return [dt, dd];
      }),
    );
  }

  private champTexte(libelle: string, valeur: string, valider: (v: string) => boolean, unite?: string, aide?: string): HTMLElement {
    const champ = document.createElement('div');
    champ.className = 'champ';
    const id = `champ-${Math.random().toString(36).slice(2)}`;
    const lab = document.createElement('label');
    lab.textContent = libelle;
    lab.htmlFor = id;
    const ligne = document.createElement('div');
    ligne.className = 'ligne';
    const entree = document.createElement('input');
    entree.type = 'text';
    entree.id = id;
    entree.value = valeur;
    entree.spellcheck = false;
    const appliquer = () => {
      if (entree.value === valeur) return;
      const ok = valider(entree.value);
      entree.classList.toggle('invalide', !ok);
      if (ok) valeur = entree.value;
    };
    entree.addEventListener('change', appliquer);
    entree.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') appliquer();
      if (e.key === 'Escape') {
        entree.value = valeur;
        entree.classList.remove('invalide');
      }
    });
    ligne.append(entree);
    if (unite) {
      const u = document.createElement('span');
      u.className = 'unite';
      u.textContent = unite;
      ligne.append(u);
    }
    champ.append(lab, ligne);
    if (aide) {
      const a = document.createElement('span');
      a.className = 'aide';
      a.textContent = aide;
      champ.append(a);
    }
    return champ;
  }

  private champChoix(libelle: string, valeur: string, choix: { valeur: string; libelle: string }[], changer: (v: string) => void): HTMLElement {
    const champ = document.createElement('div');
    champ.className = 'champ';
    const lab = document.createElement('label');
    lab.textContent = libelle;
    const sel = document.createElement('select');
    for (const c of choix) {
      const o = document.createElement('option');
      o.value = c.valeur;
      o.textContent = c.libelle;
      o.selected = c.valeur === valeur;
      sel.append(o);
    }
    sel.addEventListener('change', () => changer(sel.value));
    lab.append(sel);
    lab.style.display = 'flex';
    lab.style.flexDirection = 'column';
    lab.style.gap = '2px';
    champ.append(lab);
    return champ;
  }

  private bouton(texte: string, action: () => void, principal = false): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = principal ? 'btn btn-sombre' : 'btn';
    b.textContent = texte;
    b.addEventListener('click', action);
    return b;
  }

  /* ============================ alertes ============================ */

  private majAlertes(): void {
    const zone = $('alertes');
    const elements: HTMLElement[] = [];
    const ordre = { danger: 0, avertissement: 1, info: 2 };
    const actuelles = [...this.circuit.alertes].sort((a, b) => ordre[a.niveau] - ordre[b.niveau]);
    for (const a of actuelles) {
      const d = document.createElement('div');
      d.className = `alerte ${a.niveau}`;
      d.textContent = a.message;
      elements.push(d);
    }
    for (const ev of [...this.circuit.journal].reverse().slice(0, 8)) {
      const d = document.createElement('div');
      d.className = `alerte ${ev.niveau} journal`;
      d.textContent = ev.message;
      const s = document.createElement('small');
      s.textContent = `Journal — à t = ${(ev.temps ?? 0).toFixed(1).replace('.', ',')} s`;
      d.append(s);
      elements.push(d);
    }
    if (elements.length === 0) {
      const p = document.createElement('div');
      p.className = 'rien';
      p.textContent = this.circuit.composants.length ? '✔ Aucun problème détecté.' : 'Posez des composants sur la plaque.';
      elements.push(p);
    }
    // Ne reconstruit que si le contenu a changé (évite le scintillement)
    const signature = elements.map((e) => e.textContent).join('|');
    if (zone.dataset.signature !== signature) {
      zone.dataset.signature = signature;
      zone.replaceChildren(...elements);
    }
  }

  /* ============================ tutoriel et exemples ============================ */

  private validerTuto(cle: string): void {
    if (this.tuto[cle]) return;
    this.tuto[cle] = true;
    try {
      localStorage.setItem(CLE_TUTO, JSON.stringify(this.tuto));
    } catch {
      /* sans importance */
    }
    this.rafraichirTuto();
  }

  private controlerTuto(): void {
    const comps = this.circuit.composants;
    if (!this.tuto.simu && comps.some((c) => !(c instanceof Multimetre) && Math.abs(c.courant) > 1e-3)) this.validerTuto('simu');
    if (
      !this.tuto.mesure &&
      comps.some(
        (c) =>
          (c instanceof Multimetre && c.mode !== 'off' && Number.isFinite(c.lecture) && Math.abs(c.lecture) > 1e-3) ||
          (c instanceof Wattmetre && Math.abs(c.puissance) > 1e-6),
      )
    )
      this.validerTuto('mesure');
  }

  private rafraichirTuto(): void {
    const ul = $('contenu-tuto');
    ul.replaceChildren(
      ...ETAPES_TUTO.map((e) => {
        const li = document.createElement('li');
        li.textContent = e.texte;
        li.classList.toggle('fait', !!this.tuto[e.cle]);
        return li;
      }),
    );
    $('score-tuto').textContent = `${ETAPES_TUTO.filter((e) => this.tuto[e.cle]).length}/${ETAPES_TUTO.length}`;
  }

  /** Thème clair/sombre (mémorisé, sinon celui de l'appareil) et plein écran de la plaque */
  private brancherTheme(): void {
    const racine = document.documentElement;
    const appliquer = (t: string) => {
      racine.dataset.theme = t;
      this.accorderPlaque();
      this.rafraichirDiapos();
    };
    $('theme').addEventListener('click', () => {
      const t = racine.dataset.theme === 'sombre' ? 'clair' : 'sombre';
      localStorage.setItem('theme', t);
      appliquer(t);
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      if (!localStorage.getItem('theme')) appliquer(e.matches ? 'sombre' : 'clair');
    });
    $('pleinEcran').addEventListener('click', () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void $('scene').requestFullscreen?.();
    });
    this.accorderPlaque();
  }

  /** La couleur de plaque par défaut suit le thème ; une couleur choisie par l'élève est conservée */
  private accorderPlaque(): void {
    const sombre = document.documentElement.dataset.theme === 'sombre';
    const v = this.couleurTableau.toLowerCase();
    if (sombre && v === PLAQUE_CLAIRE) this.couleurTableau = PLAQUE_SOMBRE;
    else if (!sombre && v === PLAQUE_SOMBRE) this.couleurTableau = PLAQUE_CLAIRE;
    else return;
    $<HTMLInputElement>('couleur-tableau').value = this.couleurTableau;
  }

  private construireExemples(): void {
    const zone = $('contenu-exemples');
    for (const ex of EXEMPLES) {
      const b = document.createElement('button');
      b.className = 'exemple';
      const t = document.createElement('b');
      t.textContent = ex.titre;
      const s = document.createElement('small');
      s.textContent = ex.description;
      b.append(t, s);
      b.addEventListener('click', () => {
        this.memoriser();
        const courant = this.diapos[this.indice];
        // Une diapositive vide est réutilisée, sinon on en ajoute une
        if (courant.circuit.composants.length === 0) {
          courant.nom = ex.titre;
          courant.circuit = ex.creer();
        } else {
          this.diapos.push({ nom: ex.titre, circuit: ex.creer() });
          this.indice = this.diapos.length - 1;
        }
        this.selection = null;
        this.vue = { x: 40, y: 20, zoom: 1 };
        $('btn-zoom').textContent = '100 %';
        this.toutRafraichir();
        // L'exemple se charge sur la plaque, en haut de la page
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      zone.append(b);
    }
  }
}
