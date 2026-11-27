# Naufragés

Jeu de baston en 3D à la première personne, sur une île déserte, de 2 à 8 joueurs sur mobile (navigateur / PWA).
Three.js + Vite + TypeScript, serveur Node (WebSocket). Remplace Le Casse (et Ascension) : les anciennes versions
restent dans l'historique Git.

**État actuel : étape 3 — duel de mages, les 7 éléments (version ordinateur d'abord).**
Chaque joueur choisit **2 éléments sur 7** et bascule entre eux. Chaque élément a un sort de base (clic gauche, en
rafale) et un grand sort (clic droit, temps de recharge), annoncé par un cercle de runes :

| Élément | Sort de base | Grand sort |
|---|---|---|
| Feu | Boule de feu (brûle) | Souffle ardent : torrent de flammes qui enflamme l'herbe |
| Givre | Éclat de glace (ralentit) | Gel : zone gelée, glace glissante, mer praticable, ennemis pris dans la glace |
| Vent | Rafale (énorme recul) | Bourrasque : balaie tout, attise le feu ; vise le sol pour t'envoler |
| Croissance | Graine (enracine) | Bosquet : un arbre jaillit et projette en l'air, l'herbe repousse, le feu s'éteint |
| Explosion | Charge (souffle, casse les caisses) | Explosion : runes dans le ciel, puis tout saute, décor détruit |
| Singularité | Orbe d'attraction (ramène vers toi) | Trou noir : aspire tout puis s'effondre |
| Tornade | Tourbillon (soulève) | Tornade qui avance et emporte ; sur le feu, tornade de feu |

**L'île vit** : une grille d'un mètre suit chaque case (herbe, sable, eau) et son état (en feu, brûlée, gelée,
luxuriante). Le feu se propage tout seul dans l'herbe (plus vite sous le vent), le givre gèle le sol et la mer (on
marche dessus, puis la glace fond), la croissance fait repousser et éteint le feu. Cabane, caisses, murets,
colonnes et coffre volent en éclats et sont reconstruits à chaque manche. Combos : tornade + feu = tornade de feu,
vent + feu = incendie, givre sur le feu = extinction, gel sous ses pieds quand on est éjecté = on retombe sur la glace.

Nouveau rendu : ciel nuageux, mer turquoise avec écume et reflets, herbe dense en brins qui ondule, se couche sous les
pas, brûle, gèle et repousse, fleurs, flammes et fumée qui courent dans les prés, mages à capuche aux yeux de la couleur
de l'élément, bâton à cristal flottant à la première personne, police Cinzel. Les bots jouent leurs deux éléments
(et gèlent la mer ou s'envolent au vent pour revenir sur l'île).

**Mise à jour « île en bazar organisé »** : village à colombages (deux maisons, cabanon, étal du marché, puits,
tonneaux, barrières), tour de guet, moulin qui tourne au sommet de la colline, arches de pierre en blocs, tente et
épave échouée, 18 grands arbres feuillus et 7 sapins (ils brûlent en rouge, gèlent, et tombent sous les explosions
et les tornades), prés de bleuets, papillons, mouettes, collines boisées dans la brume à l'horizon. Tout ce qui est
grand se casse et revient à chaque manche. Le centre de l'île reste dégagé pour se battre. Côté serveur, un index
spatial divise par 2,5 le coût des collisions malgré deux fois plus d'obstacles.

**Réglages** (accueil, salon, ou Échap en jeu) : sensibilité de la souris, champ de vision, axe vertical inversé, et
toutes les touches (2 par action, clavier, boutons de souris ou molette), enregistrées dans le navigateur.

Limites connues : pensé pour l'ordinateur (le téléphone marche mais n'est pas optimisé : qualité basse, boutons
simples) ; herbe moins dense que dans un moteur de jeu ; débris simples (pas de vraie physique) ; pas encore testé
à plusieurs en vrai.

**Étape 2 — les classes et la grande île** (remplacée par les éléments). **Étape 1 bis — l'arène améliorée.** Île agrandie d'un tiers (murets en ruine, caisses, rochers et
palmiers en plus), colline retexturée (herbe au sommet, roche sur les flancs), modes de jeu **Chacun pour soi**,
**Duos** (les potes ensemble, pas de coups entre coéquipiers) et **Potes contre bots**, flèche verte au-dessus des
coéquipiers, caméra qui suit son coéquipier quand on est à l'eau. Téléphone : boutons en arc autour du pouce
(Saut à gauche de Frapper), Frapper en continu en restant appuyé, caméra lissée avec accélération et sensibilité
réglable, visée assistée pour l'orbe, résolution adaptative (plus de rendu pixelisé), décor fusionné pour la fluidité.
Retours de coups : marqueur sur le viseur, % qui s'envolent, flèches vers les adversaires hors de l'écran, indicateur
de la direction d'où vient le coup.

**Étape 1 — l'arène.** L'île (plage, dune, colline, cabane au toit praticable, caisses, rochers,
palmiers, feu de camp, ponton au-dessus de l'eau, épave au large), la mer cartoon avec écume sur le rivage,
le déplacement à la première personne (course, saut, double saut, esquive), deux attaques communes en attendant
les 6 personnages (coup de poing en combo de 3, orbe d'énergie qui explose), la jauge de dégâts en % (plus elle est
haute, plus on vole loin), la chute dans l'eau = une vie perdue, retour par un rayon de lumière avec 2 s de
bouclier, 3 vies (réglable 1 à 5), dernier debout gagne, classement, revanche. Parties par code, bots pour
s'entraîner seul, reconnexion.

## Commandes

- Ordinateur (par défaut, tout se change dans Réglages) : clic dans le jeu pour viser à la souris, ZQSD (WASD en
  QWERTY) pour bouger, clic gauche = sort de base (rester appuyé), clic droit ou E = grand sort, 1 / 2, molette ou
  F = changer d'élément, Espace = sauter (2 fois), Maj = esquive, Échap = pause.
- Téléphone (à l'horizontale) : pouce gauche = joystick, glisser à droite = regarder, boutons sort / grand sort /
  changer / saut / esquive.

## Jouer en ligne avec des amis (hébergement gratuit sur Render)

1. Va sur <https://render.com> et connecte-toi avec ton compte GitHub.
2. **New +** → **Blueprint** → choisis ce dépôt. Render lit `render.yaml` tout seul. Clique **Apply**.
3. Render donne une adresse du type `https://naufrages-xxxx.onrender.com` : c'est le lien du jeu.

Offre gratuite : le serveur s'endort après 15 minutes sans joueur, le premier à ouvrir le lien attend ~50 s.

## Lancer en local

```bash
npm install
npm run dev:server   # serveur de jeu, port 8787
npm run dev          # site sur http://localhost:5173
```
Version d'aperçu sans serveur (avec des bots) : `npm run build:solo` → `dist-solo/`.
Paramètres d'URL : `?local` (serveur dans la page), `?quality=high|medium|low`, `?train` (entraînement direct).

## Structure

- `shared/island.ts` — l'île : relief, obstacles, points d'apparition (commun au serveur et à la page)
- `shared/fight.ts` — physique des mages (glace, enracinement, forces des tornades et trous noirs)
- `shared/elements.ts` — les 7 éléments et leurs réglages · `shared/grid.ts` — l'île vivante (feu, glace, herbe)
- `shared/core.ts` — serveur de jeu : salons, manches, sorts, propagation, décor détruit, bots
- `shared/protocol.ts` — messages
- `server/` — serveur Node (site + WebSocket `/ws`)
- `src/world.ts` — l'île à l'écran (ciel, mer qui gèle, herbe, feu, débris) · `src/fx.ts` — runes et effets des sorts
- `src/decor.ts` — village, tour, moulin, arches, arbres et sapins, papillons · `src/settings.ts` — réglages et touches
- `src/particles.ts` — particules · `src/avatars.ts` — mages et bâton à la 1re personne · `src/main.ts` — menus, combat, HUD
