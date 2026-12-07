# GENESIS — base technique (v0.1)

Jeu web incrémental / auto-battler / génétique. HTML + CSS + JavaScript (ES Modules) + Phaser 3 (fourni dans `vendor/`). Aucun serveur applicatif, sauvegarde en LocalStorage.

## Installation et lancement
Prérequis : Node.js 18+ (uniquement pour le mini-serveur statique ; aucune dépendance à installer).
```
Double-cliquez sur `LANCER_GENESIS.bat` (Windows) ou `LANCER_GENESIS.command` (Mac/Linux), ou :
node server.mjs        # puis ouvrir http://localhost:8080   (npm start fonctionne aussi)
node tests/run-tests.mjs   # tests automatisés de la logique (npm test)
```
Alternative : `python3 -m http.server 8080`. Le jeu ne fonctionne pas via `file://` (modules ES + fetch JSON).

## Architecture
| Dossier | Rôle |
|---|---|
| `src/data/*.json` | TOUT le contenu : config, espèces, gènes, compétences, ennemis, donjons, bâtiments, recherches |
| `src/core/` | `Game` (assemblage + boucle 4 Hz), `GameState`, `ResourceManager`, `SaveManager`, `IdleManager`, `Data` (chargement + validation), `EventBus` |
| `src/creatures/` | `Creature` (stats finales), `CreatureFactory`, `Genetics`, `Evolution`, `Squad`, `CreatureRenderer` (couches de sprites), `AssetManager` |
| `src/combat/` | `CombatManager` (logique temps réel, sans Phaser), `CombatAI`, `DamageCalculator`, `Unit`, `Enemy`, `CombatScene` (rendu Phaser) |
| `src/dungeon/` | `DungeonManager`, `RoomGenerator`, `LootManager` |
| `src/laboratory/` | `Building`, `Research`, `Incubator` |
| `src/ui/` | une classe par section + `Navigation`, `SettingsUI`, `UIKit` |
| `assets/` | vos images (voir `ASSET_GUIDE.md`) |

Principes : la logique ne touche jamais le DOM (testable sous Node) ; l'UI écoute l'`EventBus` ; toute modification de ressource passe par `ResourceManager` ; rien d'important n'est codé en dur dans l'UI.

## Où modifier quoi
- Constantes de jeu (ressources, stats, stades, positions d'escouade, combat, hors ligne, autosave) : `config.json`
- Ajouter une **espèce** : un objet dans `species.json` (copier `sp_crawler`). Stats de base, attaque (`range` > 60 = à distance), compétences, coût d'incubation, `unlock.cost` (null = débloquée), visuels.
- Ajouter un **gène** : un objet dans `genes.json` (`slot` = structure/limbs/organs/senses/instinct, `stats` `{stat:{add,pct}}`, `ability` = id de compétence, `ai` = surcharge d'IA, `tags`, `requiresFlag`, `compatibleSpecies`, `minStage`, coûts, `render`). Synergies : tableau `synergies` (par `tags` avec seuil ou liste de `genes`).
- Ajouter une **compétence / un statut** : `skills.json`.
- Ajouter un **ennemi** : `enemies.json` (stats, attaque, compétences, `xp`, `loot`). Le butin est une table `{type: resource|fragment|gene, id, min, max, chance}`.
- Créer un **donjon** : dans `dungeons.json`, ajouter un objet dans `dungeons` (`layout` ou liste `rooms` de modèles, `enemyPool` pondéré, `bosses.miniboss/final`, `events`, `rewards`, `unlockedBy`, `difficultyScale`). Nouveaux modèles de salle : `roomTemplates` ; nouveaux événements : `events`.
- Bâtiments : `buildings.json` (formule `(base + add*(L-1)) * mult^(L-1)`, coût `baseCost*costGrowth^L`). Recherches : `research.json` (prérequis, effets `prodMult/statPct/flag/squadSize/offlineHours/xpPct/lootPct`).
- Vérification : Paramètres ⚙ → « Vérifier les JSON » (ou console) liste les références cassées.

## Tester les fonctionnalités
- `npm test` : 25 tests (ressources, bâtiments, gènes, stats, couches de sprites, escouade, combat, donjons, récompenses, sauvegarde/import, hors ligne, incubateur, recherche, évolution).
- Dans le jeu : Paramètres ⚙ → *Outils de test* (+ressources, simuler 1 h / 8 h hors ligne, niveau max, terminer minuteries). Désactivables via `"debug": false`.
- Console navigateur : `GENESIS.game` (ex. `GENESIS.game.resources.add('dna', 999)`).

## Sauvegarde
Automatique toutes les 15 s, à la fermeture et au passage en arrière-plan. Paramètres ⚙ : sauvegarde manuelle, export (fichier ou texte `GENESIS1:…`), import (vérifié : une donnée invalide est réparée ou ignorée, la partie en cours n'est jamais écrasée en cas d'échec), nouvelle partie. Une copie de secours (`genesis.save.backup`) est gardée ; une sauvegarde illisible est conservée sous `genesis.save.corrupt`. Si vous changez le format, incrémentez `saveVersion` et ajoutez une migration dans `SaveManager.js`.
Une exploration en cours n'est pas sauvegardée (quitter la page l'abandonne).

## Hors ligne
Production + minuteries (incubation/recherche) continuent ; plafond 8 h (+ recherche « Stase prolongée »). Une fois la recherche « Exploration automatique » faite, activez-la dans *Donjons* : l'escouade enchaîne des explorations simulées mathématiquement (modèle simplifié PV/DPS, sans animation). Résumé affiché au retour.

## Limites connues (v0.1)
Pas de système audio (dossier `assets/audio` réservé) ; deuxième donjon = démo ; équilibrage non travaillé ; la simulation hors ligne est une approximation.

## Obtenir de l'ADN
Extracteur génétique (passif, aussi hors ligne), butin des ennemis et boss, récompenses de donjon, événements.

## Obtenir des gènes / Fusion
Fragments lâchés par les ennemis (à fabriquer dans Génétique), gènes rares lâchés par les boss, événements. L'onglet **Fusion** combine 3 gènes (même niveau, même emplacement ; règles dans `config.json` → `fusion`) en un gène de niveau +1 (le premier gène choisi est conservé ; un gène équipé est retiré de sa créature et le jeu le notifie).

## Donjons (10) et effets de combat
Chaîne de déblocage : Ruines du laboratoire → Profondeurs mutantes → La Ruche toxique (12 salles, nuées) → Cavernes cristallines (8 salles, élites) → Marais acide → Le Gantelet (15 salles) → Forge infernale (11) → Vide génétique (6, enchaînement de boss) → L'Abysse (15) → Cœur du Génome (12, 2 mini-boss + boss final). Tout est dans `dungeons.json` : `roomTemplates` (types de salles), `layouts` (suites de salles réutilisables), `dungeons` (pool d'ennemis pondéré, boss, événements, récompenses, couleurs de sol). Nouveaux ennemis/compétences : `enemies.json` / `skills.json`.
Effets visuels (`src/combat/CombatFx.js`, procéduraux, sans fichier) : impacts, critiques + tremblement d'écran, projectiles avec traînée, anneaux et zones des compétences, soins, explosion de mort, auras de statuts. Le champ `fx` d'un statut (`skills.json` → `statuses`) choisit l'aura : `bubbles` (poison), `flames` (brûlure), `stars` (étourdi), `frost` (ralenti), `rage`, `shield`. Désactivables dans ⚙ Paramètres → « Effets visuels de combat ».

## Notes de version récentes
- **Nourrir** : maintenez le bouton pour nourrir en continu (accélère progressivement, s'arrête au relâchement ou sans biomasse).
- **Événements aléatoires** : une fenêtre « Résultat » détaille ce qui a été gagné et perdu.

## Contenu avancé : espèces, gènes, hybrides, mutations, clonage
- **8 espèces** : Rampant, Cracheur, Colosse + **Voltigeur** (rapide, vise les ennemis éloignés), **Dévoreur** (se renforce à chaque élimination), **Tisseur** (boucliers d'escouade), **Mycélien** (spores : ATQ/DÉF ennemies réduites), **Miroitier** (renvoie 20 % des dégâts). Fouisseur, Harponneur et Résonateur n'ont pas été retenus (rôles déjà couverts / mécaniques trop lourdes).
- **Gènes** (46 au total) : 19 nouveaux gènes fabricables (fragments lâchés par les ennemis), 5 **mutations rares** (conductrice, évolutive, duplicatrice, symbiotique, spectrale — uniquement via la Chambre de mutation) et 7 **hybrides** (uniquement via la Fusion génétique). Cristallisation, Instinct de meute/berserk, Cœur secondaire, Vision thermique et Récepteur sonar existaient déjà (Carapace cristalline, Instinct de meute, Fureur berserk, Double cœur, Fossette thermique, Organe d'écholocation) et n'ont pas été dupliqués.
- **Passifs** (`passives` dans species/genes/synergies, voir `src/creatures/Passives.js`) : reflect, dodge, pierce, critDmg, execute, lifesteal, doubleStrike, cdr, range, onHit, onKill, growth, adaptive, shock, symbiosis. 7 nouvelles **synergies**.
- **Arbre de recherche** : 3 branches (Fusion génétique, Mutation aléatoire, Clonage), 4 nœuds chacune. Chaque amélioration demande aussi un niveau de bâtiment.
- **Bâtiments** : Séquenceur ADN (onglet Fusion → Hybridation), Chambre de mutation et Chambre de clonage (onglet Ateliers). Les jalons par niveau sont affichés dans le Laboratoire.
- **Rendu** : nouvelles formes procédurales (hex, spikes, web, cluster, legs, antennae, bolt), transparence (`render.bodyAlpha`), halo magenta pour les créatures mutées.
- Réglages : `config.json` → `hybrid`, `mutation`, `cloning` ; recettes dans `genes.json` → `hybrids`.
- Note : la simulation hors ligne/auto-exploration utilise une estimation mathématique qui ignore les passifs (ils ne comptent qu'en combat réel).

## Jouer sur téléphone 📱
Le jeu est adapté au tactile (barre de navigation en bas, ressources compactes, boutons larges, maintien du doigt pour nourrir).
1. **Même Wi-Fi** : lancez le jeu sur l'ordinateur (`LANCER_GENESIS`). La console affiche une ligne « 📱 Sur votre téléphone… http://192.168.x.x:8080 » : ouvrez cette adresse dans le navigateur du téléphone (autorisez Node dans le pare-feu Windows si demandé). L'ordinateur doit rester allumé.
2. **Sans ordinateur** : le jeu est 100 % statique ; déposez le dossier sur un hébergeur gratuit (GitHub Pages, Netlify Drop, Cloudflare Pages…) et ouvrez le lien (HTTPS) sur le téléphone. Dans ce cas il peut aussi être **installé** (« Ajouter à l'écran d'accueil ») et fonctionne hors connexion grâce à `sw.js`.
3. La sauvegarde est stockée **dans le navigateur de chaque appareil** : pour passer du PC au téléphone, utilisez Paramètres ⚙ → Exporter / Importer.
Icônes d'app : `icons/` (remplaçables par les vôtres) ; `manifest.webmanifest` pour le nom et les couleurs.

## Mise à jour — optimisation, équilibrage, mobile
- **Performances** : réglage « Performances » (Auto / Élevée / Économe) dans les paramètres ; Phaser est mis en pause hors de l'onglet Donjons, 30 FPS et effets réduits sur mobile, portraits dessinés seulement s'ils sont visibles. Le service worker (`sw.js`, cache `genesis-v2`) est en « réseau d'abord » : après une mise à jour sur GitHub Pages, rechargez la page une fois.
- **Fusion de gènes** : les stats affichées tiennent compte du niveau (avant → après dans l'aperçu de fusion).
- **Équilibrage** : moins de fragments/gènes/biomasse (butin ×0,4 pour les fragments, 8 fragments par gène, biomasse ÷2, nourrissage 15 biomasse), donjons plus durs (`difficultyScale` de 1 à 10,5 + montée de +50 % au fil des salles, `config.dungeon.roomRamp`). Simulation : `node tools/balance-sim.mjs 3` (variable `GENE_LEVEL`).
- **Mobile** : caméra de combat qui zoome et suit l'action ; laboratoire de recherche en branches repliables avec filtres.

## Mise à jour — confort de gestion
- **Génétique** : bouton « ✨ Équiper automatiquement » (essaie chaque gène libre compatible, garde le plus puissant, à égalité le plus récent ; ne prend jamais un gène équipé ailleurs) et bouton « Évoluer » dans la fiche. Bouton « 🧪 Tout fabriquer » pour les fragments.
- **Collection** : deux sous-onglets « Nos créatures » (nourrir, évoluer, gènes, recycler) et « Espèces » (incubateur, déblocage). Recyclage unitaire ou par sélection (valeurs réglables dans `config.json` > `recycle`) ; au moins une créature est toujours conservée.
