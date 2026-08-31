<h1 align="center">API de référence — un contrat, deux implémentations</h1>

<p align="center">
  <strong>Une spécification OpenAPI comme source de vérité.<br>
  Deux services indépendants — Node et Python — qui la respectent.<br>
  Une seule suite de conformance qui valide les deux.</strong>
</p>

<p align="center">
  387 assertions · 9 règles métier tracées · zéro dépendance
</p>

<p align="center">
  <a href="#-essayer-en-deux-minutes"><strong>▶ Essayer en deux minutes</strong></a> ·
  <a href="docs/regles-metier.md">Les règles métier</a> ·
  <a href="contrat/openapi.yaml">Le contrat</a> ·
  <a href="docs/decisions.md">Les décisions</a>
</p>

---

## Le résultat

```
✔ node    7/7 cas · 387/387 assertions · 710 ms
✔ python  7/7 cas · 387/387 assertions · 498 ms

✔ Les 2 implémentations se comportent à l'identique sur les 7 cas.
```

```
Traçabilité règle → test → code
────────────────────────────────────────────────────────────────────────────
  ✓ R-01  Compétences requises              03-assignation     node + python
  ✓ R-02  Pas de chevauchement              03-assignation     node + python
  ✓ R-03  Transitions d'état                04-cycle-de-vie    node + python
  ✓ R-04  Passage à planifiee               04-cycle-de-vie    node + python
  ✓ R-05  Immuabilité après clôture         04-cycle-de-vie    node + python
  ✓ R-06  Délais de traitement (SLA)        04, 06             node + python
  ✓ R-07  Cohérence de zone                 03-assignation     node + python
  ✓ R-08  Créneau cohérent                  02-interventions   node + python
  ✓ R-09  Périmètre d'un technicien         05-droits          node + python
────────────────────────────────────────────────────────────────────────────
✔ 9 règles, toutes testées et présentes dans les deux implémentations.
```

---

## Le projet en images

### La conformance : deux implémentations, un seul contrat

![Sortie du harnais de conformance : pour chacune des deux implémentations, les sept cas de test avec leur nombre d'assertions et leur durée, puis le bilan « 7/7 cas · 387/387 assertions » pour node et pour python, et la conclusion « Les 2 implémentations se comportent à l'identique sur les 7 cas ».](docs/01-conformance.png)

Le même harnais interroge les deux implémentations par HTTP et vérifie qu'elles
répondent **à l'identique** : 387 assertions chacune, 7 cas, zéro écart. C'est ce
qui prouve que le contrat OpenAPI est la source de vérité, et non la
documentation d'une implémentation particulière.

### La traçabilité : chaque règle métier est testée

![Sortie du vérificateur de traçabilité : la liste des règles métier R-01 à R-09, chacune reliée aux cas de conformance qui la couvrent, avec le nombre d'assertions correspondantes.](docs/02-tracabilite.png)

Chaque règle métier écrite dans la documentation est **reliée aux tests qui la
vérifient**. Une règle sans test est signalée, un test sans règle aussi. Sans ce
lien, une documentation métier devient une intention pieuse au premier
changement.

---

## Pourquoi ce projet plutôt qu'une API de plus

Un dépôt qui montre « une API REST en Node » prouve qu'on sait écrire du Node.
Celui-ci démontre autre chose : **qu'un contrat d'interface est une chose
vérifiable**, et qu'on sait le faire respecter par des implémentations qui ne
partagent pas une ligne de code.

C'est le métier d'intégrateur d'API, et c'est aussi ce qui rend une équipe
capable de remplacer un service sans casser ses clients.

Le domaine choisi — la planification d'interventions terrain — n'est pas décoratif.
Il porte deux invariants qu'aucun CRUD générique ne gère :

> **Aucune intervention ne part avec un technicien qui n'a pas la compétence.**
> **Aucun technicien ne se retrouve à deux endroits en même temps.**

Le reste est de la plomberie. Ces deux règles sont la valeur.

---

## ▶ Essayer en deux minutes

Aucune installation. Node 22+ et Python 3.11+ suffisent.

```bash
node --experimental-sqlite impl-node/serveur.js
```

```bash
python impl-python/serveur.py
```

Puis, dans un troisième terminal :

```bash
node conformance/executer.js http://127.0.0.1:8081/v1 http://127.0.0.1:8082/v1
```

La suite s'exécute contre les deux services et signale **toute divergence de
comportement** entre eux.

### Comptes de démonstration

Publics et sans valeur : ce dépôt ne contient aucun secret réel.

| Identifiant | Mot de passe | Rôle |
| --- | --- | --- |
| `admin` | `motdepasse-admin` | admin |
| `planif` | `motdepasse-planif` | planificateur |
| `beatrice` | `motdepasse-tech` | technicien (tec-001) |
| `lecteur` | `motdepasse-lecture` | lecture |

### Voir une règle refuser une opération

```bash
curl -s -X POST http://127.0.0.1:8081/v1/auth/jeton -H 'Content-Type: application/json' -d '{"identifiant":"planif","mot_de_passe":"motdepasse-planif"}'
```

Puis, avec le jeton obtenu, tenter d'assigner un technicien de Douala à une
intervention de Yaoundé :

```bash
curl -s -X POST http://127.0.0.1:8081/v1/interventions/int-007/assignation -H "Authorization: Bearer VOTRE_JETON" -H 'Content-Type: application/json' -d '{"technicien_id":"tec-001"}'
```

```json
{
  "status": 409,
  "code": "zone_incompatible",
  "detail": "le technicien est rattaché à DLA-AKW, l'intervention est en YDE-CTR",
  "regle": "R-07"
}
```

L'erreur **cite la règle**. Un client peut renvoyer l'utilisateur vers sa
documentation exacte.

---

## Ce que couvre l'API

| Domaine | Points d'entrée |
| --- | --- |
| Authentification | Jeton JWT HS256, 4 rôles |
| Interventions | Liste filtrée et triée, création, modification, lecture, journal d'audit |
| Assignation | Assignation contrôlée, **et liste des candidats éligibles avec motif d'exclusion** |
| Cycle de vie | Machine à états à 5 statuts, transitions contrôlées |
| Référentiel | Zones, compétences, techniciens |
| Statistiques | Respect des délais, global et par priorité |
| Exploitation | Sonde de santé, journal structuré, limitation de débit, idempotence |

### Trois détails qui font la différence

**Les candidats, pas la décision.** `GET /interventions/{id}/candidats` renvoie
les techniciens éligibles **et la raison d'exclusion de chacun des autres** :

```json
{
  "donnees": [ { "id": "tec-005", "…": "…" } ],
  "ecartes": [
    { "technicien_id": "tec-001", "regle": "R-07", "motif": "le technicien est rattaché à DLA-AKW…" },
    { "technicien_id": "tec-006", "regle": "R-07", "motif": "le technicien tec-006 n'est pas actif" }
  ]
}
```

L'API propose, le planificateur décide. Le pourquoi est dans
[decisions.md, D-06](docs/decisions.md).

**L'idempotence.** Le contexte d'usage est le terrain, avec un réseau qui coupe.
Rejouer un POST avec le même `Idempotency-Key` renvoie la réponse d'origine au
lieu de créer un doublon.

**Le respect des délais est figé à la clôture.** Un changement ultérieur de
priorité ne réécrit pas l'histoire. C'est une colonne calculée une fois, pas un
calcul à la volée.

---

## Structure

```
api-contrat-reference/
├── contrat/openapi.yaml     La source de vérité
├── docs/
│   ├── regles-metier.md     Les 9 règles, écrites AVANT le code
│   ├── decisions.md         Les arbitrages, y compris les limites assumées
│   └── erreurs.md           Le catalogue des codes d'erreur
├── socle/                   Schéma SQL + jeu de semences généré
├── impl-node/               Implémentation Node — node:http, node:sqlite
├── impl-python/             Implémentation Python — http.server, sqlite3
└── conformance/             La suite qui valide n'importe quelle implémentation
```

---

## Le document écrit avant le code

[`docs/regles-metier.md`](docs/regles-metier.md) a été rédigé **avant** la
première ligne d'implémentation. Il énonce neuf règles, chacune avec son
identifiant, son code d'erreur et son cas de test.

C'est le livrable d'un analyste fonctionnel, et il est vérifiable :

```bash
node conformance/verifier-tracabilite.js
```

Ce script échoue si une règle est documentée sans test, testée sans être
documentée, ou présente dans une seule des deux implémentations. **Il a servi
dès le premier passage** : R-09 était appliquée par le code et couverte par un
test, mais rédigée en note de bas de section plutôt qu'en règle à part entière.
La documentation avait déjà dérivé du code au bout d'une journée.

---

## Ce que ce projet ne cache pas

**La cryptographie est de démonstration.** Les mots de passe sont en
`SHA-256(sel : mot de passe)`. C'est correct sur le principe du salage, et
insuffisant en production : un SHA-256 se calcule des milliards de fois par
seconde sur un GPU. Il faudrait Argon2id ou bcrypt. Les jetons n'ont pas de
mécanisme de révocation. Tout est détaillé dans
[decisions.md, D-04](docs/decisions.md) — avec ce qu'il faudrait faire à la place.

**Une seule instance.** La limitation de débit est en mémoire ; elle ne tient pas
derrière plusieurs instances.

**Pas de tests de charge.** Les durées affichées sont celles de la suite de
conformance sur une machine de développement, pas des mesures de performance.

**La validation est maison.** En production, on la brancherait sur le schéma JSON
de l'OpenAPI plutôt que de la réécrire.

---

## Régénérer et vérifier

```bash
node socle/generer-semences.js
```
Régénère le jeu de données, empreintes de mots de passe comprises.

```bash
node conformance/verifier-tracabilite.js
```
Vérifie que chaque règle est documentée, testée et implémentée deux fois.

```bash
node conformance/executer.js http://127.0.0.1:8081/v1 --json
```
Sortie exploitable en intégration continue.

---

## Projets liés

| Projet | Objet |
| --- | --- |
| [Module e-learning accessible](https://github.com/Djomnang8/module-elearning-accessible) | Un module de 12 minutes sur l'accessibilité, lui-même conforme WCAG 2.1 AA |
| [Kit Design Pédagogique & IA](https://github.com/Djomnang8/kit-design-pedagogique-ia) | Système de design dont chaque paire de couleurs est mesurée |
| [Audit d'accessibilité](https://github.com/Djomnang8/audit-accessibilite-supports-pedagogiques) | Étude de cas avant/après : 46 non-conformités ramenées à 0 |

---

<p align="center">
  <sub>Conçu et développé par <strong>Joyce Djomnang</strong> · Licence MIT</sub>
</p>
