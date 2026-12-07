# Guide d'intégration des visuels

Règle générale : **tant qu'un `sprite` vaut `null` (ou que le fichier est introuvable), un placeholder géométrique est dessiné**. Aucune erreur, juste un avertissement console. Pour ajouter un visuel : déposer l'image dans le bon dossier, puis renseigner son chemin dans le JSON. Aucun code à modifier.

Format : **PNG** (transparence), pixel art, chemins relatifs à la racine (`assets/...`). Le rendu est en `image-rendering: pixelated`.

## Dossiers et nommage conseillé
| Dossier | Contenu | Nom conseillé |
|---|---|---|
| `assets/creatures/` | corps des espèces | `{espèce}_{stade}.png` (ex. `sp_crawler_larva.png`) |
| `assets/genes/` | couches de gènes | `{gène}.png` ou `{gène}_{espèce}.png` |
| `assets/enemies/` | ennemis et boss | `{ennemi}.png` |
| `assets/effects/` | effets (auras, etc.) | libre |
| `assets/tilesets/`, `assets/backgrounds/` | sol / fond d'arène | libre |
| `assets/ui/`, `assets/audio/` | réservés (non utilisés par la v0.1) | |

## Dimensions
Taille d'affichage logique = `visual.size` de l'espèce (défaut 48×48, `config.render.defaultSize`), multipliée par `scale` du stade. Fournissez de préférence des images au double ou quadruple de cette taille (ex. 32×32 pour un affichage 32×32 ; les images sont étirées à `width/height`). **Toutes les couches d'une créature doivent avoir le même cadre (même taille, même point d'ancrage)** pour se superposer parfaitement ; sinon ajustez `offset`/`anchor`/`width`/`height` par couche.

## Couches (ordre automatique, `config.render.layerOrder`)
`effects_back → body → structure → limbs → organs → senses → instinct → effects_front`
Le corps vient de l'espèce ; chaque couche d'emplacement vient du **gène installé** (son `slot` = nom de couche).

## Descripteur de sprite
`sprite` peut être une chaîne (`"assets/genes/g_sharp_claws.png"`) ou un objet :
```json
"sprite": { "src": "assets/creatures/sp_crawler_larva.png",
            "frameWidth": 32, "frameHeight": 32,
            "anims": { "idle":   { "frames": [0,1,2,3], "fps": 6, "loop": true },
                       "walk":   { "frames": { "from": 4, "to": 7 }, "fps": 10 },
                       "attack": { "frames": [8,9,10], "fps": 12, "loop": false },
                       "hurt":   { "frames": [11] },
                       "death":  { "frames": [12,13,14], "fps": 8, "loop": false } } }
```
Sans `frameWidth` : image fixe. Planche de sprites : cases de `frameWidth×frameHeight` lues de gauche à droite puis de haut en bas (index 0, 1, 2…). Animations utilisées : `idle`, `walk`, `attack`, `hurt`, `death` (retombe sur `idle` si absente). Jetons dans `src` : `{species}`, `{stage}`, `{variant}`, `{gene}`, `{id}` (ennemis : `{enemy}`).

## Espèce (species.json → visual)
```json
"visual": {
  "size": {"width": 40, "height": 40}, "anchor": {"x": 0.5, "y": 0.5},
  "placeholder": {"shape": "circle", "color": "#00e5ff"},
  "variants": { "default": {}, "rouge": { "body": { "sprite": "assets/creatures/sp_crawler_rouge.png" } } },
  "slotOffsets": { "limbs": {"x": 0, "y": 4} },
  "stages": {
    "larva": { "scale": 0.7,
               "layers": { "body": { "sprite": "assets/creatures/sp_crawler_larva.png" },
                           "effects_front": { "sprite": "assets/effects/sparkle.png" } },
               "slotOffsets": { "senses": {"x": 0, "y": -6} } },
    "young": { ... }, "mature": { ... }, "alpha": { ... } } }
```
- `variants` : une variante est choisie au hasard à la création de la créature.
- `slotOffsets` : décale les couches de gènes (par espèce, et par stade) pour les caler sur le corps.
- Couche : `sprite`, `width`, `height`, `anchor{x,y}` (0–1, point de l'image posé sur la position), `offset{x,y}` en pixels logiques, `placeholder`.

## Gène (genes.json → render)
```json
"render": { "sprite": "assets/genes/{gene}.png",
            "perSpecies": { "sp_brute": { "sprite": "assets/genes/g_sharp_claws_brute.png", "offset": {"x":0,"y":3} } },
            "offset": {"x":0,"y":0}, "width": 48, "height": 48,
            "placeholder": {"shape": "pair", "color": "#ff5555"},
            "effect": {"type": "pulse", "color": "#ff2d2d", "sprite": "assets/effects/aura.png"} }
```
`effect` (`glow` ou `pulse`) ajoute une couche `effects_back`. Formes de placeholder : `circle, square, diamond, triangle, ring, pair, eyes, glow`.

## Ennemis (enemies.json → visual)
`"visual": { "size": {...}, "placeholder": {...}, "layers": { "body": { "sprite": {...} } } }` (mêmes descripteurs, on peut ajouter `effects_back/front`).

## Fonds de donjon (dungeons.json → visual)
`"visual": { "background": "assets/backgrounds/ruines.png", "tile": { "src": "assets/tilesets/sol.png" }, "floorColor": "#0b1320", "gridColor": "#13233a" }`
`background` = image 800×450 étirée ; `tile` = motif répété. Sans image : sol uni + grille.

## Procédures rapides
- **Nouvelle créature** : copier un objet de `species.json`, changer `id`, stats, visuels ; `unlock: null` ou `{ "cost": {"rare": 2} }`.
- **Nouveau gène** : copier un objet de `genes.json`, choisir son `slot`, ajouter des fragments dans le `loot` d'un ennemi (`type: "fragment"`) ou un drop de boss (`type: "gene"`).
- **Nouvel ennemi** : copier dans `enemies.json`, l'ajouter à l'`enemyPool` d'un donjon (ou comme boss dans `bosses`).
- **Nouveau donjon** : ajouter un objet dans `dungeons.json` → `dungeons`, avec `unlockedBy` = id du donjon précédent.
- Après toute modification : recharger la page, puis Paramètres ⚙ → « Vérifier les JSON ».

## Ajouts récents (rendu)
- Formes de placeholder supplémentaires : `hex`, `spikes`, `web`, `cluster`, `legs`, `antennae`, `bolt` (styles fils et plein).
- `render.bodyAlpha` (0–1) dans un gène : rend le corps translucide (mutation spectrale). Les créatures ayant subi des mutations reçoivent un halo magenta (effects_back).
- Nouveaux gènes : mêmes champs `render` qu'avant (sprite/placeholder/effect) ; les sprites se branchent exactement de la même façon.
