# SimuCircuit

Simulateur de circuits électroniques **libre, gratuit et entièrement hors ligne**, pensé pour la classe
(Bac Pro CIEL, collège, lycée). On pose des piles, des résistances, des LED, des interrupteurs et des
appareils de mesure sur une plaque perforée, on les relie par des fils, et le circuit est calculé en temps
réel : la LED s'allume, les multimètres affichent leurs mesures, et les erreurs classiques (LED sans
résistance, court-circuit, ampèremètre en parallèle) ont des conséquences visibles.

Aucun compte, aucune publicité, aucune connexion Internet requise une fois le projet installé.

---

## Sommaire

1. [Installation](#installation)
2. [Lancement](#lancement)
3. [Tests](#tests)
4. [Utilisation](#utilisation)
5. [Composants disponibles](#composants-disponibles)
6. [Modèle physique](#modèle-physique)
7. [Architecture du code](#architecture-du-code)
8. [Déploiement en salle de classe](#déploiement-en-salle-de-classe)
9. [Limites connues et pistes](#limites-connues-et-pistes)

---

## Installation

Prérequis : **Node.js 20 ou plus récent** (testé avec Node 24) et npm.

```bash
cd "D:\Mes Documents\Documents\Claude\Web\SimuCircuit"
npm install
```

`npm install` ne télécharge que les outils de développement (Vite, TypeScript, Vitest). L'application
elle-même n'a **aucune dépendance** : tout le code est dans `src/`.

## Lancement

### Mode développement (rechargement automatique)

```bash
npm run dev
```

Le navigateur s'ouvre sur <http://localhost:5173>. Chaque modification d'un fichier source recharge la page.

Pour que les postes de la salle y accèdent depuis le poste enseignant :

```bash
npx vite --host
```

Vite affiche alors l'adresse réseau à donner aux élèves (par exemple `http://192.168.1.20:5173`).

### Version de production

```bash
npm run build      # vérifie les types puis produit le dossier html/
npm run preview    # sert html/ sur http://localhost:4173
```

Le dossier `html/` (moins de 100 Ko) contient une page statique autonome : il suffit de le copier sur
n'importe quel serveur web (Apache, Nginx, IIS, conteneur Docker, NAS…).

Le dossier `html/` est **versionné** : après une modification des sources, relancer `npm run build` et
valider (commit) `html/` avec les sources, pour que GitHub contienne toujours le site prêt à copier.

### Structure du serveur CIEL

Le dépôt reprend la structure de `/var/www/simucircuit/` sur SRV-WEB-CIEL (7.22.0.20, Apache) :

```
html/    ->  /var/www/simucircuit/html/   DocumentRoot du vhost simucircuit.eetaae.fr (contenu copié tel quel)
logs/    ->  /var/www/simucircuit/logs/   error.log et access.log d'Apache (vide dans le dépôt)
```

Mettre à jour le serveur = remplacer le contenu de `html/` par celui du dépôt (propriétaire `www-data`).

> Ouvrir directement `html/index.html` par double-clic ne fonctionne pas : les navigateurs bloquent
> les modules JavaScript chargés depuis `file://`. Passez par `npm run preview` ou un serveur web.

## Tests

```bash
npm test             # exécute tous les tests une fois
npm run test:watch   # relance les tests à chaque modification
npm run verifier     # vérification des types TypeScript seule
```

Les tests (`tests/solveur.test.ts`, `tests/alternatif.test.ts`, `tests/oscilloscope.test.ts`, `tests/formes.test.ts`, `tests/format.test.ts`) couvrent le moteur de simulation sans
navigateur :

| Test | Ce qui est vérifié |
| --- | --- |
| Algèbre linéaire | résolution d'un système 2×2, détection d'une matrice singulière |
| Pont diviseur | Us = E × R2 / (R1 + R2) = 8 V sous 12 V, loi des nœuds dans chaque fil |
| Mesures | voltmètre (7,999 V), ampèremètre (4 mA), ohmmètre (4,7 kΩ, puis « OL » pointes en l'air) |
| LED avec résistance | 9 V + 330 Ω : I ≈ 21 mA, LED allumée, aucune alerte |
| LED sans résistance | destruction immédiate, message « a grillé : surintensité », plus de courant ensuite |
| LED à l'envers | aucun courant, alerte d'information |
| Légère surintensité | avertissement puis destruction après échauffement progressif |
| Court-circuit | fil direct sur la pile : I = E / r, tension effondrée, alerte « danger » |
| Seuil critique | court-circuit signalé sous 1 Ω de charge, plus au-dessus |
| Ampèremètre en parallèle | court-circuit et fusible fondu (« FUSE ») |
| Interrupteur | ouvert : 0 A ; fermé : la LED conduit |
| Wattmètre | P = U × I = 0,1 W sur 1 kΩ sous 10 V |
| Résistance sous-dimensionnée | brûle quand P > 10 × Pmax |
| Sérialisation | un circuit enregistré puis rechargé donne les mêmes résultats |
| Performance | 1 000 pas d'un circuit à 5 LED en moins d'une seconde |
| Générateur alternatif | e(t) = U·√2·sin(2πft), découpage en sous-pas (24 points par période) |
| Mesures en alternatif | V∿ = 10 V eff, V⎓ ≈ 0, A∿ = U / R, wattmètre P moy = 1 W |
| LED sur alternatif | une alternance sur deux ; LED tête-bêche qui s'allument tour à tour à 1 Hz |
| Court-circuit alternatif | alerte maintenue malgré les passages par zéro, un seul événement au journal |
| Oscilloscope | T = 20 ms et f = 50 Hz mesurés, Umax = U·√2, trace stable (déclenchement), 1 kHz sur 0,2 ms/div |
| Formes d'onde | sinus, carré, triangle : crête = U·√2, U, U·√3 ; V∿ = U ; T mesurée à 50 Hz et à 1 kHz ; plafond à 1 kHz |
| Oscilloscope (suite) | curseurs ΔT, boutons cran par cran, tension continue = droite, redressement par une LED, acquisition < 30 ms |

## Utilisation

L'interface reprend l'ergonomie habituelle des laboratoires virtuels :

- **Barre du haut** : Nouveau, Ouvrir, Enregistrer (fichier `.json`), Exporter en image (PNG), zoom, aide.
- **Barre d'outils** : marche/arrêt de la simulation, Supprimer, Annuler, Rétablir, Pivoter, Retourner,
  Réparer tout, affichage du sens du courant, étiquettes, **couleur du tableau**.
- **Palette de composants** : glissez une vignette sur la plaque (ou cliquez dessus pour la poser au centre).
- **Plaque perforée** : les composants s'aimantent sur la grille de 20 px.
- **Colonne de gauche** : **Diapositives** (plusieurs circuits dans un même projet : ajouter, dupliquer,
  supprimer, double-clic pour renommer) et rappel des **raccourcis**.
- **Colonne de droite** : **Propriétés** de l'élément sélectionné avec mesures en direct, **Alertes**
  (état courant + journal des incidents), petit parcours « Votre premier circuit » et **exemples** prêts à l'emploi.

### Gestes

| Action | Geste |
| --- | --- |
| Poser un composant | glisser depuis la palette |
| Relier deux bornes | cliquer sur une borne puis glisser jusqu'à une autre (la borne survolée s'entoure de vert) |
| Déplacer | glisser le composant |
| Basculer un interrupteur | clic simple |
| Bouton poussoir | maintenir le clic sur le bouton rouge |
| Fonction d'un multimètre | cliquer sur OFF / V⎓ / A⎓ / Ω sur l'appareil |
| Plier un fil | glisser le fil, ou double-clic pour ajouter un coude ; double-clic sur un coude pour le retirer |
| Se déplacer sur la plaque | glisser le fond (ou clic droit / molette enfoncée) |
| Zoomer | molette de la souris |
| Infobulle U, I, P | survoler un composant ou un fil |

Saisie des valeurs : `330`, `4,7k`, `4k7`, `2.2 kΩ`, `20m` (milli), `1M` (méga) sont acceptés.

### Raccourcis clavier

`Ctrl+C` / `Ctrl+V` copier-coller · `Ctrl+Z` annuler · `Ctrl+Y` (ou `Ctrl+Maj+Z`) rétablir ·
`R` pivoter · `F` retourner · `D` ou `Suppr` supprimer · flèches : déplacer · `Espace` : simulation ·
`Échap` : annuler l'action en cours.

### Enregistrement

Le projet est enregistré **automatiquement dans le navigateur** (localStorage) à chaque modification.
Le bouton **Enregistrer** télécharge un fichier `.json` (toutes les diapositives) que l'on rouvre avec
**Ouvrir** : pratique pour distribuer un TP aux élèves ou ramasser leur travail.

## Composants disponibles

| Composant | Paramètres modifiables | Comportement |
| --- | --- | --- |
| Pile / batterie (1,5 V, 4,5 V, 9 V, 12 V) | f.é.m. (champ + curseur), résistance interne | source de tension réelle ; alerte de court-circuit |
| Générateur de signaux ~ | forme (sinusoïdal, carré, triangulaire), tension efficace U, fréquence f de 0,01 Hz à 1 kHz (champs + curseurs), résistance interne | le symbole dessine la forme choisie et un point rouge la parcourt ; alerte de court-circuit |
| Résistance | valeur (Ω), puissance max (1/8 à 5 W) | code des couleurs dessiné ; brûle si P > Pmax trop longtemps |
| LED (rouge, orange, jaune, verte, bleue, blanche) | couleur, seuil V_F, courant nominal, courant max | luminosité proportionnelle au courant ; grille en surintensité ; signale un montage à l'envers |
| Interrupteur | fermé / ouvert | contact de 1 mΩ |
| Bouton poussoir | — | fermé tant qu'on maintient le clic |
| Multimètre numérique | fonction (V⎓, V∿, A⎓, A∿, Ω, arrêt) | afficheur 4 chiffres, « OL » hors calibre, fusible 10 A |
| Multimètre analogique | fonction | aiguille avec calibre automatique, échelle inversée en ohmmètre |
| Wattmètre | — | circuit courant en série, circuit tension en parallèle, affiche P, U et I (en alternatif : P moyenne, U et I efficaces) |
| Oscilloscope (voie CH1) | VOLTS/DIV, TIME/DIV, Y-POS, curseurs T1/T2, mesures automatiques | écran 10 × 8 divisions, sonde CH1 + masse (1 MΩ), mesure de T, f, Umax, Ucc, Ueff |

## Modèle physique

### Analyse nodale modifiée (MNA)

Le circuit est mis en équations à chaque image (environ 60 fois par seconde) :

1. Les **fils sont des conducteurs parfaits** : les bornes reliées sont regroupées en *équipotentielles*
   (algorithme Union-Find). Chaque équipotentielle devient un nœud ; la borne − de la première pile sert de masse.
2. Chaque composant « tamponne » sa contribution dans le système **A·x = b** :
   - résistance : conductance G = 1/R (loi d'Ohm) ;
   - pile : source de tension E avec résistance interne r, soit v(+) − v(−) = E − r·I (loi des mailles) ;
   - les lignes des nœuds expriment la **loi des nœuds de Kirchhoff**.
3. Le système est résolu par élimination de Gauss avec pivot partiel (`src/moteur/algebre.ts`).
4. Une conductance minuscule (10⁻¹² S) relie chaque nœud à la masse pour qu'un morceau de circuit
   « en l'air » ne rende pas le système insoluble.

### LED : modèle non linéaire

La LED est une diode de Shockley I = Is·(e^(V/nVt) − 1) en série avec une résistance interne de 5 Ω.
Is est calculé pour que la tension de jonction vaille le **seuil de conduction V_F** au courant nominal
(20 mA). L'équation non linéaire est résolue par **Newton-Raphson**, avec la limitation de pas
« pnjlim » de SPICE pour éviter les divergences, et un démarrage à chaud d'une image à l'autre
(une à trois itérations suffisent en régime établi).

### Régime alternatif

Le générateur délivre un signal **sinusoïdal, carré ou triangulaire** (sélecteur « Forme du signal »
dans le panneau Propriétés), de 0,01 Hz à **1 kHz** ; le curseur de fréquence est logarithmique
(autant de course de 1 à 10 Hz que de 100 Hz à 1 kHz). U est toujours la **valeur efficace** réglée,
ce qui donne une valeur crête différente selon la forme :

| Forme | e(t) sur une période | Valeur crête Û |
| --- | --- | --- |
| Sinusoïdal | Û·sin(2πft) | U × √2 |
| Carré | +Û pendant la 1re demi-période, −Û pendant la 2e | U |
| Triangulaire | rampes linéaires 0 → +Û → −Û → 0 | U × √3 |

Le voltmètre V∿ affiche donc la même valeur U pour les trois formes, alors que l'oscilloscope montre
des tensions maximales différentes : bon support pour expliquer la notion de valeur efficace. Dès qu'un générateur est présent, chaque image (1/60 s) est découpée en **sous-pas** :
au moins 24 calculs par période, 96 au plus par image. Chaque sous-pas est une résolution complète à
l'instant t, ce qui est exact tant que le circuit ne contient ni condensateur ni bobine.

Les appareils se comportent comme de vrais appareils :

- position **V⎓ / A⎓** : valeur **moyenne** (≈ 0 sur une sinusoïde) ;
- position **V∿ / A∿** : valeur **efficace** de la composante alternative, √(⟨x²⟩ − ⟨x⟩²) (type « TRMS AC ») ;
- **wattmètre** : puissance **moyenne** P = ⟨u·i⟩, tension et courant efficaces ;
- **panneau Propriétés et info-bulles** : tension et courant efficaces, puissance moyenne, valeur crête et période.

Les moyennes sont glissantes (constante de temps 0,3 s) : à très basse fréquence (1 Hz), l'affichage
suit les alternances, comme sur un vrai multimètre. La luminosité des LED est moyennée sur 40 ms
(persistance rétinienne) : à 1 Hz une LED clignote, à 50 Hz elle paraît fixe.

### Oscilloscope

L'oscilloscope n'a qu'une voie, **CH1** : la fiche rouge (CH1) et la fiche noire (masse) se relient aux
deux points dont on veut voir la tension. L'écran compte **10 divisions horizontales et 8 verticales**.

| Commande | Rôle |
| --- | --- |
| **VOLTS/DIV** | sensibilité verticale, de 10 mV à 20 V par division |
| **TIME/DIV** | base de temps, de 0,1 ms à 1 s par division |
| **Y-POS** | décale la trace verticalement (le triangle jaune repère le 0 V) |
| **T1 / T2** | curseurs temporels : cliquez ou glissez sur l'écran ; ΔT et 1/ΔT s'affichent |
| **Auto** | mesures automatiques : période T, fréquence f, Umax, tension crête à crête |

Sur les boutons rotatifs, un clic sur la **moitié gauche** baisse d'un cran, sur la **moitié droite**
monte d'un cran. Tous les réglages existent aussi dans le panneau Propriétés.

Pour mesurer une période : **T = nombre de divisions d'une période × TIME/DIV**, puis **f = 1 / T**.
Par exemple, à 5 ms/div, une période de 4 divisions donne T = 20 ms et f = 50 Hz. On peut aussi
placer T1 et T2 sur deux crêtes successives : ΔT = T.

**Acquisition.** Le circuit n'ayant pas de mémoire (ni condensateur ni bobine), l'oscilloscope le
résout directement aux 301 instants de l'écran : c'est un *échantillonnage en temps équivalent*,
exact quelle que soit la base de temps. La trace part du passage par zéro montant du premier
générateur (déclenchement, avec un échantillon de pré-déclenchement pour voir le front montant d'un
signal carré), ce qui donne une image stable ; elle est rafraîchie dix fois par seconde.
Les mesures automatiques repèrent les fronts montants au niveau milieu (avec hystérésis) ; il faut au
moins deux périodes à l'écran pour obtenir T et f.

### Court-circuit

Pour chaque pile ou générateur, on calcule la résistance vue de ses bornes, R = |U| / |I|. En dessous du **seuil critique
de 1 Ω** (et au-delà de 50 mA), le court-circuit est déclaré : bandeau rouge clignotant, pile et fils
parcourus par le fort courant soulignés en rouge, alerte dans le panneau et le journal. Le courant est
limité par la résistance interne (I = E / r) et la tension aux bornes s'effondre, comme sur une vraie pile.

### Destruction des composants

- **LED** : si I_F dépasse 3 × I_F max, destruction immédiate ; entre 1 × et 3 ×, l'échauffement
  s'accumule et la LED grille au bout de quelques secondes. Une LED grillée devient noire, fume et se
  comporte comme un circuit ouvert.
- **Résistance** : la puissance dissipée P = U × I est comparée à Pmax ; au-delà de 10 × Pmax elle brûle
  aussitôt, sinon elle chauffe (corps qui rougit) puis brûle.
- **Multimètre en ampèremètre** : au-delà de 10 A, le fusible fond (afficheur « FUSE ») — c'est ce qui arrive
  quand on branche un ampèremètre en parallèle sur une pile.

Le bouton **Réparer tout** (ou « Remplacer le composant » dans les propriétés) remet les composants en état.

### Appareils de mesure

| Appareil | Modèle |
| --- | --- |
| Voltmètre | résistance d'entrée de 10 MΩ |
| Ampèremètre | shunt de 10 mΩ (source de tension nulle avec résistance série) |
| Ohmmètre | source de courant de 1 mA ; « OL » au-delà de 20 MΩ |
| Wattmètre | shunt de 10 mΩ côté courant, 10 MΩ côté tension, P = U × I |

Les appareils perturbent donc légèrement le circuit, comme de vrais appareils.

### Courant dans les fils

Les fils étant idéaux, leur courant ne sort pas directement du système. Il est reconstruit dans chaque
équipotentielle à partir d'un arbre couvrant des fils, en appliquant la loi des nœuds depuis les feuilles.
C'est ce courant qui anime les points jaunes (sens conventionnel, vitesse logarithmique).

## Architecture du code

```
SimuCircuit/
├── index.html              Page et disposition des panneaux
├── package.json            Scripts npm (dev, build, preview, test)
├── vite.config.ts          Configuration Vite + Vitest
├── src/
│   ├── main.ts             Point d'entrée
│   ├── style.css           Styles (aucune police externe)
│   ├── moteur/             Simulation — sans aucune dépendance au navigateur
│   │   ├── algebre.ts      Élimination de Gauss avec pivot partiel
│   │   ├── systeme.ts      Système MNA et « tampons » (conductance, sources)
│   │   ├── composants.ts   Classes Pile, Resistance, Led, Interrupteur, Poussoir, Multimetre, Wattmetre
│   │   ├── circuit.ts      Équipotentielles, Newton-Raphson, alertes, courant des fils, sérialisation
│   │   └── format.ts       Affichage et saisie des grandeurs (virgule, préfixes SI)
│   └── ui/                 Interface
│       ├── application.ts  Éditeur, boucle temps réel, panneaux, historique, diapositives
│       ├── rendu.ts        Dessin Canvas 2D des composants, fils, plaque
│       ├── geometrie.ts    Repères local/plaque, zones cliquables
│       └── exemples.ts     Circuits d'exemple
├── tests/                  Tests unitaires Vitest
├── html/                   Site construit (npm run build), copié dans /var/www/simucircuit/html
└── logs/                   Emplacement des journaux Apache sur le serveur (vide ici)
```

### Ajouter un composant

1. Créer une classe qui étend `Composant` dans `src/moteur/composants.ts` : bornes, `stamp()`,
   `courantsBornes()`, éventuellement `mettreAJour()` et `proprietes()`.
2. L'ajouter au type `TypeComposant` et à `creerComposant()`.
3. Lui donner une boîte dans `boiteLocale()` (`src/ui/geometrie.ts`) et un dessin dans `src/ui/rendu.ts`.
4. L'ajouter à la `PALETTE` de `src/ui/application.ts`, puis écrire un test.

## Déploiement en salle de classe

### Serveur du labo (en place) : http://172.20.200.5/

Un conteneur **nginx** (`nginx:stable-alpine`, nom `nginx`) sur le **port 80** du LXC 102 DOCKER-LAB
(nœud PVE1-LAB 172.20.200.141) sert **deux sites** :

| Adresse | Site | Dossier sur le serveur |
| --- | --- | --- |
| http://172.20.200.5/ | page d'accueil avec les deux liens | (intégrée à `nginx.conf`) |
| http://172.20.200.5/simucircuit/ | SimuCircuit | `/srv/docker/nginx/site/simucircuit/` |
| http://172.20.200.5/simuoscillo/ | SimuOscillo (GBF et oscilloscope) | `/srv/docker/nginx/site/simuoscillo/` |

Dans `/srv/docker/nginx/` : `compose.yaml` (le conteneur), `nginx.conf` (les deux sites) et `site/`
(monté en `/usr/share/nginx/html`). Des copies de `compose.yaml` et `nginx.conf` sont dans le dossier
`deploiement/` du projet.

**Hôtes virtuels par nom** : `nginx.conf` déclare aussi `simucircuit.*` et `simuoscillo.*`. Ils
serviront dès qu'un nom DNS (ou une ligne du fichier `hosts` d'un poste) pointera vers 172.20.200.5, par
exemple `simucircuit.lab` → http://simucircuit.lab/. Sans DNS, utiliser les chemins ci-dessus.

**Prérequis** : sur le serveur, Docker avec `docker compose`, le port 80 libre et l'accès à Docker Hub
(une seule fois, pour télécharger l'image nginx). Node.js n'est **pas** nécessaire sur le serveur : le
site est construit sur le poste. Sur le poste : Node.js, Git Bash et une clé SSH root vers le nœud Proxmox.

**Mettre à jour SimuCircuit après une modification** (depuis Git Bash, à la racine du projet) :

```bash
bash deploiement/deployer.sh
```

Le script lance les tests, construit `html/`, l'envoie sur le nœud (`scp`) puis dans le LXC
(`pct push`) et remplace **seulement** le contenu de `site/simucircuit/`. Il ne touche ni à
`compose.yaml` ni à SimuOscillo. Avec `--config`, il met aussi à jour `nginx.conf` : la nouvelle
configuration est d'abord validée (`nginx -t` dans un conteneur jetable), l'ancienne est gardée en
`nginx.conf.precedent`, puis nginx est rechargé sans coupure. Variables modifiables : `NOEUD`, `CTID`,
`CLE` (voir l'en-tête du script).

> Le fichier `/srv/docker/npm/compose.yml` du même LXC (Nginx Proxy Manager, jamais démarré) réclame
> aussi les ports 80, 81 et 443 : il ne peut pas être lancé tel quel à côté de ce nginx.

Chaque navigateur garde ses circuits pour lui (stockage local) : rien n'est enregistré sur le serveur.
Pour rendre un travail, l'élève utilise **Enregistrer** et transmet le fichier `.json`.

### Autres possibilités

- **Sur un serveur du lycée** : `npm run build`, puis copier `html/` dans un serveur web, par exemple un
  conteneur `nginx:alpine` avec `-v ./html:/usr/share/nginx/html:ro`. Aucune base de données, aucun accès
  Internet nécessaire.
- **Sur chaque poste** : installer Node.js, copier le dossier du projet, lancer `npm install` une fois
  (avec Internet) puis `npm run dev` ou `npm run preview` (sans Internet).

## Limites connues et pistes

- Pas de condensateur ni de bobine : le régime alternatif est calculé point par point (quasi statique).
  L'architecture MNA permettrait de les ajouter avec une intégration temporelle (méthode d'Euler implicite).
- Les fils sont parfaits ; leur résistance n'est pas prise en compte.
- La décharge des piles n'est pas simulée.
- L'oscilloscope n'a qu'une voie et un déclenchement automatique sur le générateur.
- Pistes : seconde voie d'oscilloscope, potentiomètre, ampoule à incandescence, diode de redressement, transistor, export PDF du TP.

## Licence

MIT — libre d'utilisation, de modification et de redistribution.
