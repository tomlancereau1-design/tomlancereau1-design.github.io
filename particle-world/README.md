# Particle World

Bac à sable de particules 2D (web, mobile compris).

## Lancer
- **Direct** : ouvrir `dist/particle-world.html` (un seul fichier, aucun serveur).
- **Développement** : `python3 -m http.server` à la racine, puis ouvrir `http://localhost:8000` (modules ES + JSON chargés par fetch).
- **Reconstruire le fichier autonome** après modification : `node build.js`.

## Réalisme réglable (bouton « ⚙️ Réalisme »)
Quatre préréglages (Léger, Normal, Réaliste, Ultra) et chaque effet est activable séparément :
chute accélérée, angle de talus des poudres, viscosité selon la température, pression hydrostatique (vases communicants),
convection de l'air chaud, flottabilité des gaz selon la température, chaleur latente (ébullition, gel, fusion),
évaporation, feu qui a besoin d'air, souffle des explosions, électricité réaliste (effet Joule, électrolyse de l'eau).
Résolution (nombre de cellules), chute maximale et lueurs se règlent aussi. Les réglages sont mémorisés.
Monde : 3 emplacements de sauvegarde locale, export / import de fichier.

## Ajouter / modifier un matériau (sans toucher au moteur)
Éditer `src/data/materials.json`. Propriétés : `state` (solid/powder/liquid/gas/energy), `dens`, `visc`, `flow`, `cond` (chaleur), `cap`, `temp`, `econd` (électricité), `hi`/`lo` (changement d'état selon la température), `fuel` (combustion), `glow`, `life`, `blast`, `mag`…

## Ajouter / modifier une réaction
Éditer `src/data/reactions.json` (voir le champ `_doc`) : `a`, `b`, `to`, `chance`, `prio`, `heat`, `cost`, `dir`, `minT`/`maxT`, `req`, `fx`.
Les réactions sont triées par priorité, ont chacune une probabilité par contact, et une cellule ne réagit qu'une fois par pas.

## Modules
`world.js` grille, tables et réglages · `fluid.js` vases communicants · `storage.js` sauvegardes · `physics.js` mouvements · `temperature.js` chaleur, états, combustion · `reactionEngine.js` réactions, explosions, électricité · `simulation.js` boucle d'un pas · `particleRenderer.js` rendu et lueurs · `fx.js` effets · `tools.js` outils · `main.js` interface.

## Matériaux (≈95) — catégories
Base · Construction (argile, brique, ciment→béton, cuivre, or, diamant, obsidienne, plastique, cire) · Liquides (alcool, essence, miel, sirop, encre, vinaigre, slime…) · Gaz (CO₂, néon, azote, vapeur d'alcool) · Explosifs (nitro, bombe, thermite, napalm, poussière, phosphore, sodium) · Chimie (chaux, bicarbonate, soufre, sucre, uranium, glace sèche) · Vivant (champignon, algue, poisson) · Sources (eau, lave, sable, huile, acide, feu — infinies), nuage, puits (trou noir) et cloneur.

## Nouvelles mécaniques pilotées par les données
- `emit` : une source/nuage produit un matériau voisin. `clone` : copie le premier matériau touché (pas les immunisés).
- `swim` : les poissons nagent dans l'eau et meurent à sec. `puits` : absorbe tout ce qu'il touche.
- Exemples de réactions : sodium+eau (explosion), bicarbonate+vinaigre (CO₂), ciment+eau (béton), lave+azote (obsidienne), charbon+plasma (diamant).

## Zoom
Molette (zoom sur le curseur), boutons − / 🔍 ×1 / +, pincement à deux doigts (mobile), outil 🔍 Vue ou clic droit/molette enfoncée pour déplacer la vue. Le pinceau reste précis à la cellule près.

## Mondes procéduraux et bonhomme (v4)
- **🌍 Monde** : génère un terrain aléatoire (graine reproductible) en 4 tailles — Petite 384×216, Moyenne 768×432, Grande 1536×864, Immense 2688×1512 — ou un monde vide de même taille pour construire. Relief, biomes (plaine, désert, neige), grottes et tunnels, lacs, lave profonde, minerais, arbres, cactus, pins, champignons. Fichier : `src/worldgen.js`.
- **Caméra / simulation par région** : la grille est indépendante de l'écran ; seule la zone autour de la caméra est simulée et dessinée (budget lié au réglage de réalisme). Zoom molette / pincement / boutons.
- **🧍 Explorer** (`src/player.js`) : bonhomme fil de fer. ZQSD ou flèches, Espace/↑ saut, clic (ou E) pour utiliser l'outil visé, 1–5 pour changer (étincelle, éclair, flamme, jet du matériau choisi, pioche). Physique : collisions, marche sur les pentes, nage, dégâts de chute, poupée de chiffon (Verlet) sur chute/explosion/choc électrique, feu, lave, acide, noyade, écrasement ; réapparition après la mort. Boutons tactiles sur mobile.
- Sauvegardes : les mondes sont enregistrés avec leur taille ; les très grands mondes passent par « Exporter » (fichier).

## v4.1
- Le bonhomme est invulnérable : il réagit (poupée de chiffon, feu, étourdissement électrique, manque d'air) sans mourir.
- Génération **🌿 Naturelle** (roches, eau, lave, minerais à leur place) ou **🎲 Chaotique** (poches de tous les matériaux disséminées).
- En exploration, tous les outils de création restent disponibles : choisir un outil de la rangée (pinceau, gomme, chaleur…) bascule le pointeur en création ; choisir un outil du bonhomme (✨⚡🔥🧪⛏️ ou touches 1–5) le rend au bonhomme. La touche E utilise toujours l'outil du bonhomme.
