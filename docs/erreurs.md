# Catalogue des erreurs

Toutes les erreurs de l'API suivent le format **Problem Details (RFC 9457)** et
sont servies avec le type `application/problem+json`.

Le champ `type` de chaque réponse pointe vers une ancre de cette page.

```json
{
  "type": "https://github.com/Djomnang8/api-contrat-reference/blob/main/docs/erreurs.md#competences_insuffisantes",
  "title": "Conflit avec une règle métier",
  "status": 409,
  "code": "competences_insuffisantes",
  "detail": "compétences manquantes : ELEC",
  "regle": "R-01",
  "competences_manquantes": ["ELEC"]
}
```

## Le champ à exploiter est `code`

`detail` est rédigé en français et **peut changer** : il est destiné à un humain.
`code` est stable et destiné au programme. Un client qui analyse `detail` pour
décider quoi faire se cassera à la première reformulation.

Quand une règle métier est en cause, le champ `regle` la cite. Un client peut
donc renvoyer l'utilisateur vers la documentation de la règle exacte.

---

## Erreurs de règle métier — 409

Ce sont les erreurs qui portent la valeur de l'API : elles disent qu'une
opération syntaxiquement correcte est **métier-invalide**.

### competences_insuffisantes
**Règle R-01** · Le technicien ne possède pas toutes les compétences requises.
Champ additionnel : `competences_manquantes` (tableau).

### chevauchement_creneau
**Règle R-02** · Le technicien a déjà une intervention sur un créneau qui se
chevauche. Champ additionnel : `intervention_en_conflit` (identifiant).

Rappel : les bornes sont semi-ouvertes. Finir à 10h00 et commencer à 10h00 ne
constitue pas un chevauchement.

### transition_invalide
**Règle R-03** · La transition d'état demandée n'est pas autorisée.
Champs additionnels : `statut_actuel`, `transitions_possibles` (tableau).

### planification_incomplete
**Règle R-04** · Passage à `planifiee` sans technicien ou sans créneau complet.
Champ additionnel : `manquants` (tableau des champs à renseigner).

### intervention_close
**Règle R-05** · L'intervention est `terminee` ou `annulee` : plus aucune
modification n'est possible.

### zone_incompatible
**Règle R-07** · Le technicien n'est pas rattaché à la zone de l'intervention et
n'est pas itinérant.

### technicien_inactif
**Règle R-07** · Le technicien existe mais n'est pas actif.

### motif_requis
**Règle R-03** · Une annulation exige un motif non vide.

### cle_idempotence_reutilisee
Une clé `Idempotency-Key` déjà utilisée pour une **autre** requête. Une clé
engage la requête entière, méthode et chemin compris.

---

## Erreurs de validation — 422

### validation
Le corps ou un paramètre est mal formé. Champ additionnel : `erreurs`, un tableau
de `{ champ, message }`.

```json
{
  "code": "validation",
  "status": 422,
  "erreurs": [
    { "champ": "titre", "message": "champ obligatoire" },
    { "champ": "priorite", "message": "valeur attendue parmi : P1, P2, P3" }
  ]
}
```

### creneau_invalide
**Règle R-08** · Fin antérieure ou égale au début, durée supérieure à 12 heures,
ou une seule des deux bornes fournie.

### filtre_invalide
Valeur inconnue pour un filtre de liste (`statut`, `priorite`).

### tri_invalide
Champ de tri inconnu. Les valeurs acceptées sont énumérées dans le message.

---

## Erreurs d'authentification et de droits

### identifiants_invalides — 401
Identifiant ou mot de passe incorrect.

Le message est **volontairement identique** que le compte existe ou non : une
réponse différenciée offrirait un moyen d'énumérer les identifiants valides.

### jeton_invalide — 401
Jeton absent, malformé, mal signé ou expiré. La réponse porte l'en-tête
`WWW-Authenticate: Bearer`.

### droits_insuffisants — 403
Le rôle ne permet pas l'action. Cite la règle **R-09** quand il s'agit du
périmètre d'un technicien.

---

## Erreurs de ressource

### intervention_introuvable — 404
### technicien_introuvable — 404
### route_introuvable — 404
### methode_non_autorisee — 405
La réponse porte l'en-tête `Allow` avec les méthodes acceptées.

---

## Erreurs de protocole et d'exploitation

### json_invalide — 400
Le corps n'est pas du JSON analysable.

### corps_non_objet — 400
Le corps est du JSON valide mais n'est pas un objet (tableau, nombre, `null`).

### corps_trop_volumineux — 400
Au-delà de 1 Mo.

### debit_depasse — 429
Plus de 300 requêtes par minute et par adresse.

### erreur_interne — 500
Le détail technique part dans le journal, **jamais dans la réponse** : un message
d'erreur bavard est une aide à la reconnaissance pour un attaquant.

---

## Tableau récapitulatif

| Code HTTP | Signification dans cette API |
| ---: | --- |
| **400** | La requête est illisible au niveau protocole |
| **401** | Vous n'êtes pas identifié |
| **403** | Vous êtes identifié, mais votre rôle ne permet pas cette action |
| **404** | La ressource n'existe pas |
| **405** | La ressource existe, pas avec cette méthode |
| **409** | La requête est valide, mais une **règle métier** s'y oppose |
| **422** | La requête est du JSON valide, mais son contenu ne l'est pas |
| **429** | Trop de requêtes |
| **500** | Défaut de notre côté |

La distinction **409 / 422** est la plus utile en pratique : un 422 se corrige en
changeant la saisie, un 409 demande de changer la situation — libérer un créneau,
choisir un autre technicien, attendre une transition.
