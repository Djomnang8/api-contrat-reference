# Règles métier — Planification d'interventions terrain

Ce document précède le code. Il est la référence commune de la spécification
OpenAPI, des deux implémentations et de la suite de conformance : **toute règle
énoncée ici porte un identifiant, et chaque identifiant a un test.**

---

## 1. Le domaine

Une entreprise de maintenance envoie des **techniciens** réaliser des
**interventions** chez des clients. Chaque intervention exige une ou plusieurs
**compétences**, se déroule dans une **zone**, et doit être traitée dans un
délai qui dépend de sa **priorité**.

La difficulté n'est pas de stocker ces données. Elle est de garantir qu'aucune
intervention ne parte avec un technicien qui n'a pas la compétence, et qu'aucun
technicien ne se retrouve à deux endroits en même temps. Ce sont ces deux règles
qui font la valeur de l'API — le reste est de la plomberie.

### Entités

| Entité | Rôle |
| --- | --- |
| **Technicien** | Une personne, un ensemble de compétences, une zone de rattachement |
| **Compétence** | Une qualification (électricité, réseau, plomberie…) |
| **Intervention** | Une demande client : description, priorité, zone, compétences requises, créneau |
| **Client** | Le demandeur, rattaché à une zone |

### Cycle de vie d'une intervention

```
  brouillon ──► planifiee ──► en_cours ──► terminee
      │             │             │
      └─────────────┴─────────────┴──────► annulee
```

---

## 2. Les règles

Chaque règle porte un identifiant `R-nn`, un énoncé, le code d'erreur renvoyé
quand elle est violée, et le cas de conformance qui la vérifie.

### R-01 — Compétences requises

> Une intervention ne peut être assignée qu'à un technicien possédant
> **toutes** les compétences qu'elle requiert.

Pas « au moins une » : **toutes**. C'est le point qui se trompe le plus souvent
en spécification, et la source la plus fréquente de déplacements inutiles.

- **Erreur :** `409 competences_insuffisantes`, avec la liste des compétences manquantes
- **Test :** `cas/03-assignation.js`

### R-02 — Pas de chevauchement

> Un technicien ne peut pas avoir deux interventions dont les créneaux se
> chevauchent.

Deux créneaux `[d1, f1[` et `[d2, f2[` se chevauchent si `d1 < f2` **et**
`d2 < f1`. Les bornes sont semi-ouvertes : une intervention qui finit à 10h00 et
une qui commence à 10h00 **ne** se chevauchent **pas**.

- **Erreur :** `409 chevauchement_creneau`, avec l'identifiant de l'intervention en conflit
- **Test :** `cas/03-assignation.js`

### R-03 — Transitions d'état

> Les seules transitions autorisées sont celles du diagramme ci-dessus.
> Aucun retour en arrière.

| Depuis | Vers autorisé |
| --- | --- |
| `brouillon` | `planifiee`, `annulee` |
| `planifiee` | `en_cours`, `annulee` |
| `en_cours` | `terminee`, `annulee` |
| `terminee` | *(aucune)* |
| `annulee` | *(aucune)* |

- **Erreur :** `409 transition_invalide`, avec l'état actuel et les transitions possibles
- **Test :** `cas/04-cycle-de-vie.js`

### R-04 — Passage à `planifiee`

> Une intervention ne peut passer à `planifiee` que si elle a **un technicien
> assigné** et **un créneau complet** (début et fin).

Cette règle évite l'erreur classique : une intervention marquée planifiée que
personne n'a réellement prise.

- **Erreur :** `409 planification_incomplete`
- **Test :** `cas/04-cycle-de-vie.js`

### R-05 — Immuabilité après clôture

> Une intervention `terminee` ou `annulee` ne peut plus être modifiée.

- **Erreur :** `409 intervention_close`
- **Test :** `cas/04-cycle-de-vie.js`

### R-06 — Délais de traitement (SLA)

> Le délai maximal entre la création et la clôture dépend de la priorité.

| Priorité | Délai | Usage |
| --- | ---: | --- |
| `P1` | 4 heures | Panne bloquante, sécurité |
| `P2` | 24 heures | Dysfonctionnement gênant |
| `P3` | 72 heures | Demande courante |

Le respect est calculé **à la clôture** et figé : un changement ultérieur de
priorité ne réécrit pas l'histoire. Une intervention annulée est exclue du
calcul — elle n'a pas été traitée, elle n'a pas à peser sur le taux.

- **Exposé par :** `GET /v1/statistiques/sla`
- **Test :** `cas/06-statistiques.js`

### R-07 — Cohérence de zone

> Le technicien assigné doit être rattaché à la zone de l'intervention.

Une exception existe : un technicien de rôle `itinerant` peut intervenir dans
toutes les zones. C'est une demande fréquente du terrain, et l'ignorer rend
l'API inutilisable en production.

- **Erreur :** `409 zone_incompatible`
- **Test :** `cas/03-assignation.js`

### R-08 — Créneau cohérent

> La fin d'un créneau doit être strictement postérieure à son début, et la durée
> ne peut excéder 12 heures.

- **Erreur :** `422 creneau_invalide`
- **Test :** `cas/02-interventions.js`

---

## 3. Droits par rôle

| Rôle | Lecture | Créer une intervention | Assigner | Changer l'état | Gérer les techniciens |
| --- | :-: | :-: | :-: | :-: | :-: |
| `admin` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `planificateur` | ✓ | ✓ | ✓ | ✓ | — |
| `technicien` | ✓ | — | — | ✓ *(ses interventions seulement)* | — |
| `lecture` | ✓ | — | — | — | — |

- **Erreur :** `403 droits_insuffisants`
- **Test :** `cas/05-droits.js`

### R-09 — Périmètre d'action d'un technicien

> Un `technicien` ne peut changer l'état que d'une intervention **qui lui est
> assignée**. Il peut la passer `en_cours` puis `terminee`, jamais l'annuler.

L'annulation est une décision de planification, pas une décision de terrain. Un
technicien qui trouve porte close signale la situation ; c'est le planificateur
qui arbitre entre reprogrammer et annuler.

- **Erreur :** `403 droits_insuffisants`, avec la règle citée
- **Test :** `cas/05-droits.js`

---

## 4. Ce qui a été délibérément écarté

Les décisions négatives comptent autant que les autres. Elles sont ici pour être
défendues en entretien, pas pour être devinées.

| Écarté | Pourquoi |
| --- | --- |
| **Suppression d'une intervention** | Un historique de maintenance ne se supprime pas. On annule, ce qui conserve la trace et le motif |
| **Réassignation automatique** | Techniquement facile, humainement faux : un planificateur veut décider qui se déplace. L'API propose des candidats, elle ne tranche pas |
| **Notifications** | Hors périmètre d'une API de données. Un consommateur peut s'abonner aux changements via l'endpoint de journal |
| **Récurrence des interventions** | Ouvre une complexité (exceptions, décalages, fins de série) sans rapport avec ce que ce projet démontre |
| **Géolocalisation temps réel** | Ce serait un autre produit, avec d'autres contraintes de confidentialité |

---

## 5. Traçabilité règle → test

Le tableau ci-dessous est **vérifié automatiquement** : `conformance/verifier-traçabilite.js`
échoue si une règle n'a aucun test, ou si un test référence une règle inexistante.

| Règle | Énoncé court | Cas de conformance |
| --- | --- | --- |
| R-01 | Toutes les compétences requises | `03-assignation` |
| R-02 | Pas de chevauchement de créneau | `03-assignation` |
| R-03 | Transitions d'état autorisées | `04-cycle-de-vie` |
| R-04 | Planification complète | `04-cycle-de-vie` |
| R-05 | Immuabilité après clôture | `04-cycle-de-vie` |
| R-06 | Délais de traitement | `06-statistiques` |
| R-07 | Cohérence de zone | `03-assignation` |
| R-08 | Créneau cohérent | `02-interventions` |
| R-09 | Un technicien n'annule pas | `05-droits` |
