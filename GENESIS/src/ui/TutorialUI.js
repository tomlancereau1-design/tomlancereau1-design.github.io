import { modal } from './UIKit.js';

/** Tutoriel de démarrage (s'affiche à la première partie ; relançable via le bouton « ? » ou les Paramètres). */
const STEPS = [
  { t: 'Bienvenue dans GENESIS 🧬', h: '<p>Vous dirigez un <b>laboratoire génétique</b> : créez des créatures, modifiez leur ADN et envoyez-les explorer des donjons. Les combats sont <b>automatiques</b> et le laboratoire <b>produit même quand vous êtes absent</b> (jusqu\'à 8 h).</p><p>Les 4 ressources en haut de l\'écran sont toujours visibles : 🧬 ADN (gènes), 🌿 Biomasse (nourrir les créatures), 💠 Crédits (bâtiments, recherches), 💎 Échantillons rares (nouvelles espèces, évolutions).</p>' },
  { t: '1. Laboratoire 🧪', h: '<p>Vos <b>bâtiments</b> produisent des ressources en continu. Améliorez l\'Extracteur génétique (ADN) et construisez le Centre de biomasse. L\'Incubateur crée des créatures, le Centre de recherche débloque les améliorations.</p><p><b>Où trouver de l\'ADN ?</b> Extracteur (passif), ennemis et boss des donjons, récompenses de donjon, ou les <b>Recherches</b>.</p>' },
  { t: '2. Génétique 🧬', h: '<p>Chaque créature a <b>5 emplacements</b> : Structure, Membres, Organes, Sensoriel, Instinct. Choisissez un emplacement, puis <b>Installer</b> un gène (coût en ADN). Les statistiques et l\'apparence changent immédiatement.</p><p>Vous pouvez retirer, remplacer et <b>améliorer</b> les gènes. Certains combinés créent des <b>synergies</b> ⚡. <b>Où obtenir des gènes ?</b> (1) les ennemis lâchent des <b>fragments</b> : réunissez-en assez pour fabriquer le gène ; (2) les boss lâchent des gènes rares ; (3) la <b>Fusion 🔀</b> combine 3 gènes pour en obtenir un de niveau supérieur.</p>' },
  { t: '3. Escouade 👥', h: '<p>Composez votre équipe (3 créatures au départ). La <b>position</b> compte : l\'avant-garde encaisse (plus de défense, plus ciblée), l\'arrière-garde est plus précise. Utilisez ◀ ▶ pour changer l\'ordre, et « Comparer » pour choisir.</p>' },
  { t: '4. Donjons 🗺️', h: '<p>Lancez une exploration : <b>10 salles</b> (ennemis, événement à choix, mini-boss, boss). Le combat est automatique : réglez la vitesse <b>x1 / x2 / x4</b>. Vos créatures gagnent de l\'XP, vous gagnez du butin.</p><p>Si vous battez le boss final, vous gardez tout et débloquez le donjon suivant. En cas de <b>retraite ou défaite</b>, seule une partie du butin est conservée.</p>' },
  { t: '5. Collection 📚', h: '<p>Ici : <b>incuber</b> de nouvelles créatures, débloquer de nouvelles espèces (💎), <b>nourrir</b> vos créatures avec de la biomasse pour gagner de l\'XP, les renommer et les <b>faire évoluer</b> (Larve → Jeune → Mature → Alpha). Les gènes sont conservés.</p>' },
  { t: '6. Fusion 🔀', h: '<p>Combinez <b>3 gènes</b> de même niveau et de même emplacement pour obtenir <b>un seul gène de niveau supérieur</b> (effets plus puissants). Le premier gène choisi est celui qui est conservé ; un gène équipé est automatiquement retiré de sa créature (le jeu vous le signale).</p><p>Astuce : les gènes en double (fragments fabriqués, butin de boss) servent de matière première.</p>' },
  { t: '7. Hybrides, mutations, clones ☣️', h: '<p>Après quelques recherches (arbre <b>Améliorations</b>) et la construction de 3 bâtiments, vous débloquez : l\'<b>hybridation</b> (onglet Fusion : 2 gènes → 1 gène hybride, risque d\'échec), la <b>Chambre de mutation</b> (onglet Ateliers : bonus permanents ou gènes mutants rares) et la <b>Chambre de clonage</b> (reproduire une créature).</p>' },
  { t: '8. Améliorations 🔬', h: '<p>L\'arbre de recherche (nécessite le Centre de recherche) offre des bonus permanents : production, statistiques, taille d\'escouade, temps hors ligne, et l\'<b>exploration automatique</b> qui travaille pour vous pendant votre absence.</p>' },
  { t: 'Sauvegarde 💾', h: '<p>La partie est <b>sauvegardée automatiquement</b> (toutes les 15 s et à la fermeture). Le bouton 💾 en haut sauvegarde tout de suite. Dans ⚙ Paramètres : export / import de sauvegarde, nouvelle partie, style des créatures. Le bouton <b>?</b> relance ce tutoriel.</p><p><b>Bon jeu !</b></p>' }
];

export class TutorialUI {
  constructor(game, ui) { this.game = game; this.ui = ui; this.m = null; }

  open(i = 0) {
    this.m?.close();
    const last = i === STEPS.length - 1, s = STEPS[i];
    const finish = (close) => { this.game.state.settings.tutorialDone = true; this.game.saves.save(); close(); };
    this.m = modal({
      title: `${s.t}  (${i + 1}/${STEPS.length})`, html: s.h,
      buttons: [
        { label: 'Passer', onClick: finish },
        ...(i > 0 ? [{ label: '◀ Précédent', onClick: () => this.open(i - 1) }] : []),
        last ? { label: 'Commencer', cls: 'primary', onClick: finish } : { label: 'Suivant ▶', cls: 'primary', onClick: () => this.open(i + 1) }
      ]
    });
  }
}
