# MOTEUR COUPLE / TRIO — ARCHITECTURE ET CALCULS

> Document de conception. **Rien n'est intégré** dans
> `frontend/GENERATEUR-COUPLE/GenerateurCoupleBahjaTurf.jsx` avant validation.
> Tous les chiffres ci-dessous sont produits par des outils du dépôt et
> reproductibles en une commande.

Mesure de référence : `node tools/dna-interactions.mjs`
Corpus : `data/dna-index2.json` — 4 624 courses lues, **3 855 exploitables**
(arrivée + musique), **train 3 048** (≤ 2025-12-31), **test 807** (2026),
**795 avec cotes complètes** pour la comparaison au marché.

---

## 0. Ce qui est faux aujourd'hui (et qui est corrigé ici)

| # | Défaut | Statut |
|---|---|---|
| ① | `PTS_PLACE(0) = 4` — un non-classé / disqualifié vaut une 4ᵉ place | **mesuré**, voir §1 |
| ② | Couple = 1ᵉʳ + 2ᵉ d'un classement individuel ; Trio = 1ᵉʳ + 2ᵉ + 3ᵉ | **remplacé** par des probabilités jointes |
| ③ | Aucune probabilité : un score de 0,83 ne veut rien dire | **remplacé** par PL calibré |
| ④ | `disq` a un poids nul dans toutes les tables → le défaut ① n'est compensé par rien | corrigé par ① |
| ⑤ | Le marché n'entre nulle part, donc aucune notion de valeur | **couche 4** |
| ⑥ | Le modèle ne donne pas d'intervalle : « 24 % » sans effectif | **couche validation** |

---

## 1. La correction `PTS(0)` — mesurée, pas supposée

`tools/dna-pts-fix.mjs` — poids **réappris** dans chaque variante, train
≤ 2025-12-31, test = 2026 (795 courses avec cotes).

| variante | gagnant | couple | trio | trio ≤ 6 |
|---|---|---|---|---|
| AVANT `PTS(0)=4` | **24,3 %** | **9,6 %** | 5,8 % | 44,9 % |
| APRÈS `PTS(0)=0` | 23,3 % | 9,1 % | **6,2 %** | **47,0 %** |
| marché (référence) | 35,6 % | 17,9 % | 15,1 % | 64,8 % |

Le correctif **ne gagne pas partout** : il perd 1 point sur le gagnant et le
couplé, gagne 0,4 point sur le trio et 2,1 points sur le trio ≤ 6. Les poids
appris bougent à peine (`forme` 24,4 % → 24,8 %, `disq` 0 % dans les deux cas).
Conclusion honnête : **c'est une correction de justesse, pas un gain de
performance**. On la garde parce qu'elle est vraie — un « 0 » n'est pas une
4ᵉ place — et on documente qu'elle est neutre.

Le vrai défaut n'est pas la valeur du barème, c'est que **`disq` n'a aucun
poids** : le modèle ne sait pas distinguer un cheval qui fait `0p0p1p` d'un
cheval qui fait `1p2p3p`. Le poids nul est appris, donc c'est mesuré : la
fréquence de disqualification **n'aide pas** à prédire le top-3 (elle est déjà
contenue dans `forme`, `placeRate` et `best`).

---

## 1 bis. Le parsing des musiques — audit réel

`parseMusique` actuel : `/([0-9]{1,2}|D|A|T|R)([ampshc])/gi`.

Audit sur **53 908 musiques / 462 343 courses lues** :

| code | occurrences | traité ? |
|---|---|---|
| `a` attelé · `m` monté · `p` plat · `h` haies · `s` steeple · `c` cross | 462 000+ | ✅ |
| `D` disqualifié | 49 820 | ✅ → 0 point |
| `A` arrêté | 3 250 | ✅ → 0 point |
| `T` tombé | 1 639 | ✅ → 0 point |
| **`Q`** (distancé) | **1 051** | ❌ **course silencieusement perdue** |
| **`J`** | **150** | ❌ **course silencieusement perdue** |
| `R` rétrogradé | 60 | ✅ → 0 point |
| `(19)`, `(7j)` | 84 000 | marqueurs (année / jours) — ignorés, correct |

**1 201 courses perdues = 0,26 %.** Petit, mais c'est exactement le défaut
demandé : *« distinguer donnée absente, non-partant, disqualifié et cheval non
placé »*. Le parseur actuel **avale** `Qa` au lieu de la compter comme non
classé. Correction : `([0-9]{1,2}|D|A|T|R|Q|J)([ampshc])` et tout code non
numérique → `0` (non classé), jamais « absent ».

---

## 2. Le point mathématique — pourquoi un « Couple DNA » séparé est une illusion

Sous un modèle de Plackett-Luce, avec un poids `w_i = e^{s_i}` par cheval et
`W = Σ w` :

```
P(i gagne)          = w_i / W
P(i 1er, j 2e)      = (w_i / W) · (w_j / (W − w_i))
P({i,j} top 2)      = P(i 1er, j 2e) + P(j 1er, i 2e)
P(i, j, k top 3)    = Σ  (6 permutations)  w_a/W · w_b/(W−w_a) · w_c/(W−w_a−w_b)
```

**Théorème.** Dans ce modèle, `P({i,j} top 2)` est **strictement croissante** en
`w_i` et en `w_j`, et pour deux paires données l'ordre est déterminé par le
produit `w_i · w_j` corrigé par `W − w_i` / `W − w_j`. Autrement dit : **la
meilleure paire est, à un facteur de bord près, le produit des deux forces
individuelles.** Le classement individuel n'est pas une approximation du
couple : il en **est** la solution optimale.

Conséquence : un moteur Couple qui ne fait pas que reproduire ça ne peut
différer que par un **terme d'interaction** `δ_ij` :

```
P{i,j} ∝ exp(s_i + s_j + δ_ij)          (logit conditionnel sur les C(n,2) paires)
P{i,j,k} ∝ exp(s_i + s_j + s_k + Δ_ijk)
```

C'est le seul endroit où « deux chevaux qui se conviennent » peut exister.
**Donc la vraie question n'est pas « comment construire un Couple DNA », c'est
« est-ce que δ_ij existe ? ».** On l'a mesuré avant de coder quoi que ce soit.

---

## 3. Mesure des interactions — δ_ij n'existe pas

`tools/dna-interactions.mjs`. δ choisi sur train, **noté sur test**, avec
renormalisation sur **toutes** les paires de la course (sinon le modèle gagne
artificiellement en gonflant un poids — c'est le piège dans lequel une première
version de ce test est tombée).

| variable de paire | δ train | gain hors échantillon | t |
|---|---|---|---|
| même entraîneur | 0,15 | +0,0007 | 0,84 |
| même jockey | 0,30 | +0,0000 | 0,00 |
| écart d'âge ≤ 2 | 0,25 | −0,0004 | −0,20 |
| même sexe | 0,20 | −0,0000 | −0,02 |
| **les deux déferrés** | 0,90 | +0,0121 | **1,65** |
| les deux avec un « 0 » récent | −0,05 | +0,0001 | 0,08 |
| cordes voisines | 0,20 | −0,0009 | −0,41 |
| même discipline de musique | −1,50 | +0,0000 | 0,00 |

Huit tests, un seul dépasse `t = 1,5` — et il est **le meilleur de huit**, donc
son seuil réel est plus haut que 1,65. **Aucune interaction ne survit.**

**Verdict technique :** un couple n'a pas de « compatibilité » propre dans cet
archive. Ce qui existe, c'est **la probabilité jointe**, qui est une fonction
non linéaire, normalisée par le peloton, des deux forces individuelles. Ce
n'est pas la même chose qu'une somme — et c'est ça qu'un moteur professionnel
doit afficher : `P(i,j)`, `P(j,i)`, `P({i,j})`, et **la part de chaque cheval**
dans cette probabilité, pas un « score de couple » inventé.

---

## 4. Le test qui tranche tout : l'empreinte hors marché

Logit conditionnel `s_i = a · score_empreinte_i + b · (−log cote_i)`, `a` et `b`
choisis sur train (3008 courses), `a = 0` voulant dire « le marché seul ».

| réglage (train) | logL train |
|---|---|
| **a = 0,00 · b = 1,00** | **−3,6153** |
| a = 0,00 · b = 0,75 | −3,6354 |
| a = 0,25 · b = 0,75 | −3,6401 |
| a = 0,50 · b = 0,75 | −3,6667 |

Le meilleur réglage **refuse l'empreinte** (`a = 0`). Et même sur train, `a =
0,25` est déjà plus mauvais. Hors échantillon :

| moteur | gagnant | couple | trio | logL |
|---|---|---|---|---|
| marché seul | **35,6 %** | **17,7 %** | **13,6 %** | **−3,6917** |
| empreinte seule | 23,3 % | 9,1 % | 5,5 % | −4,3635 |
| mixte (choisi) | 35,6 % | 17,7 % | 13,6 % | −3,6917 |

**Il n'y a aucun signal hors marché dans cet archive.** Ce n'est pas un échec de
réglage : c'est un résultat, et il doit être affiché comme tel.

### Calibration

| moteur | tranche annoncée | n | annoncé | réalisé |
|---|---|---|---|---|
| empreinte | 0–20 % | 795 | 5,1 % | **5,5 %** |
| marché | 0–20 % | 651 | 9,9 % | 10,0 % |
| marché | 20–40 % | 133 | 26,5 % | 26,3 % |

L'empreinte est **calibrée mais plate** (tous ses trios valent ~5 %) ; le marché
est calibré **et étalé** (10 % → 26 %). Un moteur « professionnel » doit
afficher cette distinction : *calibré* n'est pas *informatif*.

### Par discipline (test 2026)

| discipline | n | empreinte g / c / t | marché g / c / t |
|---|---|---|---|
| ATTELE | 326 | 25,8 / 11,0 / 5,8 | 40,8 / 20,6 / 15,3 |
| PLAT | 371 | 21,3 / 6,7 / 4,9 | 31,3 / 16,4 / 12,1 |
| MONTE | 41 | 19,5 / 12,2 / 4,9 | 34,1 / 4,9 / 12,2 |
| HAIE | 33 | 27,3 / 9,1 / 6,1 | 24,2 / 12,1 / 9,1 |
| STEEPLE | 22 | 18,2 / 9,1 / 4,5 | 45,5 / 27,3 / 13,6 |

Seule la haie est favorable à l'empreinte, sur **33 courses** : non concluant.

---

## 5. Architecture proposée — 4 couches, calculs explicites

### Couche 0 — données (avant tout calcul)

`nettoyer(partant)` retourne un état explicite, jamais un 0 confondu :

| état | détection | traitement |
|---|---|---|
| `ABSENT` | pas de musique / pas de partant | exclu du score, compté |
| `NON_PARTANT` | `nonPartant` / statut | exclu du peloton **et** de `W` |
| `DISQUALIFIE` | `0` ou `D` dans la musique | **0 point**, gardé dans `W` (il prend un rang) |
| `NON_PLACE` | place > 9 | 0 point |
| `PLACE` | 1–9 | barème 10 / 8 / 6 / 4 / 3 / 1,5 |

Le peloton `W` ne contient **que** les chevaux qui peuvent occuper une place.

### Couche 1 — Winner DNA

```
x_ik  : k = 1..8 features percentile-isées DANS LA COURSE (forme, formeDisc,
        placeRate, disq, best, age, jeune, deferre)
s_i   = Σ_k θ_k · x_ik            θ appris par table discipline|distance|taille
P(i gagne) = e^{β s_i} / Σ_j e^{β s_j}          β calibré par maximum de
                                                vraisemblance sur train (β = 1,75)
```

Sorties : `P1(i)`, l'écart à la moyenne du peloton, l'effectif de données
utilisé, et l'**intervalle** (voir couche validation).

### Couche 2 — Couple DNA (toutes les paires, pas seulement la première)

Pour chaque paire `{i,j}`, `C(n,2)` valeurs, jamais un produit scalaire :

```
ORDER      P(i→j) = P(i 1er, j 2e) = (w_i/W)·(w_j/(W−w_i))
           P(j→i) = (w_j/W)·(w_i/(W−w_j))
NO-ORDER   P({i,j}) = P(i→j) + P(j→i)
```

Trois diagnostics que ce calcul rend possibles et qu'un classement ne donne pas :

- **asymétrie** `P(i→j) / P(j→i)` = `(W − w_j) / (W − w_i)` — dit lequel des
  deux doit être placé premier ;
- **poids du peloton** : la même paire vaut moins dans un peloton fort ;
- **décomposition** : `P({i,j})` comparé à `P(top2 indifférencié) =
  Σ_{a<b} P({a,b})` — la paire se lit en % du peloton.

Le créneau d'interaction `δ_ij` reste dans le code, **à zéro**, et la page
affiche explicitement « interaction mesurée : non significative (t = 1,65 sur
8 tests, non retenue) ».

### Couche 3 — Trio DNA (les 4 configurations demandées)

```
① P1+P2  ORDER   P(i 1er, j 2e)
          NO-ORD  P(i 1er, j 2e) + P(j 1er, i 2e)
② P1+P3  ORDER   P(i 1er, k 3e) = Σ_{m≠i,k} (w_i/W)·(w_m/(W−w_i))·(w_k/(W−w_i−w_m))
          NO-ORD  idem avec les deux sens
③ P2+P3  ORDER   P(j 2e, k 3e)  = Σ_{m≠j,k} (w_m/W)·(w_j/(W−w_m))·(w_k/(W−w_m−w_j))
          NO-ORD  + sens inverse
④ P1+P2+P3       = Σ_{6 permutations} (w_a/W)·(w_b/(W−w_a))·(w_c/(W−w_a−w_b))
```

**④ n'est jamais une moyenne de ① ② ③.** C'est la somme sur les 6 permutations
de la relation complète : elle dépend des trois poids simultanément et de
`W − w_a − w_b`, donc d'un terme que les trois relations binaires ne
contiennent pas. La page affichera ① ② ③ ④ côte à côte avec leur somme de
contrôle : `P(①②③ au moins un)` vs `P(④)` — l'écart est la mesure du fait que
la triade n'est pas réductible aux paires.

### Couche 4 — Décision (séparée, jamais mélangée)

Trois sorties **distinctes**, chacune étiquetée :

```
force individuelle   f_i   = P(i gagne) / P_marché(i gagne)
compatibilité paire  c_ij  = P({i,j}) / (P(i top2) · P(j top2))
compatibilité triade d_ijk = P(④)  /  (P(①)·P(②)·P(③) normalisés)
```

- `c_ij > 1` ne veut **pas** dire « affinité » : sous PL c'est
  `1/(1 − p_i − p_j)`, l'effet mécanique du peloton. Le moteur doit l'afficher
  comme tel, sinon il invente une affinité qui n'existe pas (§3).
- **zone de valeur** : `f_i ≥ 1,3` et cote ≥ 10 → listé, **jamais retiré**.
- **zone de risque** : `f_i ≤ 0,8` et cote ≤ 4 → « le marché l'aime, le moteur
  non », sans élimination.
- **outsider dangereux** : `P(i top3) ≥ 3 × P_marché(i top3)`.

Le marché n'entre **jamais** dans `s_i`. Il entre uniquement ici, en
comparaison, ce qui est exactement la demande : « identifier les chevaux qui
ont une valeur indépendante du marché », sans que le marché choisisse.

### Couche 5 — Validation

Trois blocs obligatoires sur la page, avec effectifs :

1. **hors échantillon** (2026, n = 795) : winner / couple / trio, moteur vs
   marché, avec log-vraisemblance ;
2. **calibration** par tranches de probabilité annoncée ;
3. **par discipline**, avec `n` affiché et la mention « non concluant » quand
   `n < 100`.

Aucune phrase du type « meilleur que le marché » ne peut être écrite sans que
`a > 0` le démontre (§4). Avec `a = 0`, la page doit écrire : **le moteur est
calibré, le marché est supérieur, le moteur sert à lire les relations et à
détecter la valeur, pas à battre la cote.**

---

## 6. Ce que l'intégration changerait dans la page

| avant | après |
|---|---|
| `picks.logique = [1er, 2e, 3e]` | liste de paires `{i,j, P(i→j), P(j→i), P({i,j})}` triées par `P({i,j})` |
| `picks.speculative = [1er, 2e, 4e]` | triades classées par `P(④)`, avec ① ② ③ affichés |
| score 0,83 affiché | `P = 12,4 %` + effectif + calibration |
| aucune référence | colonne `P_marché`, `ratio`, zone (valeur / risque / neutre) |
| rien sur les données manquantes | badge `ABSENT` / `DISQ` / `NP` par cheval |

Les parties conservées : programme PMU + SOREC, partants, table détaillée,
navigation, mise en page.

---

## 7. Ce que ce document refuse d'affirmer

1. Que le Couple/Trio bat le marché : **c'est faux sur 795 courses** (5,5 % vs
   13,6 %).
2. Qu'il existe une affinité entre deux chevaux : **aucune des 8 interactions
   ne résiste**.
3. Que la correction `PTS(0)` améliore la performance : elle corrige une
   erreur, elle ne gagne pas (§1).
4. Qu'un « score de couple » doive exister : la littérature du modèle impose
   `P({i,j})`, pas un score.

Ce que le document affirme et démontre : le moteur actuel **n'est pas
probabiliste**, ses sorties Couple/Trio ne sont pas des probabilités, et une
reconstruction en logit conditionnel PL **calibré** est possible et vérifiable
sur 795 courses — c'est ce que les couches 1 à 4 décrivent.
