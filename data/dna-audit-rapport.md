# AUDIT — page ANALYSE BAHJA (`/dna`)

Mesure du 05/12/2026. Aucune donnée inventée : tout vient de `dna_archive.db`
(86 886 courses, 2019-01-01 → 2026-10-01) et des arrivées réelles.

## Protocole

Deux niveaux, tous les deux **hors échantillon** :

| outil | ce qu'il mesure | courses |
|---|---|---|
| `dna-course/backend/audit_engine.py` | le **classement** (top1 / top3 / top5), profils reconstruits **avant chaque mois**, `_hot_trainers` figés avant chaque course | 2 195 courses ≥ 14 partants, 2026-02 → 2026-09 |
| `dna-course/backend/audit_card.py` | la **vraie carte** : appel de `dna_course_tickets` sur des courses passées → paires, trios, zones, tickets, surfaces | 300 courses ≥ 14 partants, 2026-05 → 2026-09 |
| `dna-course/backend/audit_validation.py` | ce que la page **affiche** comme « Gagnant » vs la vérité | 173 courses du backtest affiché |

Bases de comparaison : le **marché seul** (cote), sur **les mêmes courses**.

## 1. Le classement — 2 195 courses

| ordre | 1er choix gagnant | dans le top3 | dans le top5 | chevaux du quinté /5 | Spearman |
|---|---|---|---|---|---|
| **marché (cote seule)** | **29,2 %** | 57,9 % | 73,7 % | **2,984** | **0,429** |
| moteur `nudge 0.06` (la page) | 28,3 % | 56,9 % | 72,9 % | 2,977 | 0,420 |
| moteur `nudge 0.40` (défaut moteur) | 25,2 % | 53,1 % | 70,6 % | 2,879 | 0,377 |

- `0.06` : −0,9 pt sur le gagnant (p = 0,0675), **podium significativement pire**
  (Δ top3 IC90 [−0,035 ; −0,011], exclut 0), quinté identique.
- `0.40` : **−4,0 pts de gagnants** (p < 0,0001), −0,105 cheval/5
  (IC90 [−0,129 ; −0,082]).

→ Le classement **recopie le marché**. Il n'ajoute rien et retire un peu.

## 2. La carte affichée — 300 courses

| | moteur | marché | Δ | p |
|---|---|---|---|---|
| 1er choix gagnant | 21,7 % | 20,7 % | +1,0 pt | 0,58 (bruit) |
| chevaux du quinté /5 | 2,677 | 2,653 | +2,3 pts de 5 | 1,00 (bruit) |
| **6 paires — couple exact dedans** | **21,3 %** | **29,7 %** | **−8,3 pts** | **0,0034** |
| **6 trios — trio exact dedans** | **12,3 %** | **16,7 %** | **−4,3 pts** | **0,0259** |

- 21 courses où le moteur trouve la paire et le marché non · **46 l'inverse**.
- 8 trios : le moteur gagne 8 fois, le marché 21 fois.
- Trio unique affiché : **4,0 %** exact · zone A : **3,7 %**.
- Ticket 5 couples : 25,3 % · ticket 8 trios : 19,0 %.

→ Le classement vaut le marché ; **les combinaisons affichées sont
significativement moins bonnes que le marché**.

## 3. Ce que la page affiche comme « Gagnant » — 173 courses

`_validate()` calcule `core_top1` avec `a2` (les **2** premiers) mais la page
l'étiquette **« Gagnant »**.

| | moteur | marché |
|---|---|---|
| A. affiché « Gagnant » (= dans les 2 premiers) | **57,2 %** | 55,5 % |
| B. la vérité (le 1er choix EST le gagnant) | **32,9 %** | 31,8 % |

→ La page annonce **57 %** de gagnants là où le vrai taux est **33 %**.

## 4. Ce qui marche

Les deux surfaces filtrées (forme seule, sans terme de marché) :

| | rappel |
|---|---|
| outsider retrouvé dans le top5 | **59,0 %** |
| tocard retrouvé dans le top5 | **57,7 %** |

C'est le seul endroit où le moteur apporte quelque chose que la cote ne donne pas.

## Conclusion

1. Le **classement** n'est pas un moteur : c'est la cote, avec une perte.
2. Le `nudge 0.40` du moteur détruit 4 points de gagnants → **0 est meilleur**.
3. Les **paires et trios** affichés sont mesurablement pires que le marché
   (p = 0,0034 et p = 0,0259) : c'est le vrai échec.
4. La **validation affichée est fausse** (57 % au lieu de 33 %) : elle fait croire
   que le moteur gagne alors qu'il copie le marché.

Artefacts : `data/dna-audit-quinte.json`, `data/dna-audit-card-006.json`,
`data/dna-audit-card-000.json`.
