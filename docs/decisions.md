# Décisions d'architecture

Les arbitrages qui ont demandé un choix, et pourquoi. Cette page existe pour être
défendue en entretien — y compris sur ce qui n'a pas été fait.

---

## D-01 — Une spécification, deux implémentations

**Décision.** `contrat/openapi.yaml` est la source de vérité. Deux services la
respectent, un en Node et un en Python, et une seule suite de conformance les
valide tous les deux.

**Pourquoi.** Un projet qui montre « une API en Node » prouve qu'on sait écrire
du Node. Un projet qui montre **le même contrat honoré par deux services
différents** prouve qu'on sait ce qu'est un contrat d'interface — c'est
exactement le métier d'intégrateur d'API.

**Ce que ça coûte.** Toute règle métier doit être écrite deux fois.
`conformance/verifier-tracabilite.js` échoue si une règle n'apparaît pas dans les
deux implémentations, ce qui rend la divergence détectable en CI plutôt qu'en
production.

---

## D-02 — Zéro dépendance

**Décision.** `node:http`, `node:sqlite`, `node:crypto` côté Node ;
`http.server`, `sqlite3`, `hashlib` côté Python. Aucun `npm install`, aucun
`pip install`.

**Pourquoi.** Trois raisons, dans cet ordre :

1. **Le projet reste exécutable.** `git clone` puis une commande. Un projet de
   portfolio qui ne démarre pas parce qu'une dépendance a changé d'API en trois
   ans ne prouve plus rien.
2. **Le mécanisme reste visible.** Un JWT produit par une bibliothèque montre
   qu'on sait appeler une bibliothèque. Un JWT signé à la main montre qu'on sait
   ce qu'est une signature HMAC et pourquoi la comparaison doit être à temps
   constant.
3. **Contrainte réelle.** L'environnement de développement de ce projet n'avait
   pas d'accès réseau vers npm. La contrainte a précédé le principe, autant le dire.

**Ce que ça coûte.** La validation d'entrée est maison et volontairement
minimale. En production, on utiliserait un validateur adossé au schéma JSON de
l'OpenAPI. Ce n'est pas ce que le projet cherche à démontrer.

---

## D-03 — SQLite, et une base en mémoire par défaut

**Décision.** SQLite, avec `:memory:` comme valeur par défaut.

**Pourquoi.** SQLite est natif des deux côtés, donc aucune installation. Et une
base en mémoire garantit que chaque démarrage repart du même jeu de semences :
la suite de conformance est reproductible, aujourd'hui comme dans six mois.

Les dates du jeu de semences sont **fixes**, jamais relatives à « maintenant ».
Sinon les statistiques de délais changeraient de résultat chaque jour et le test
correspondant deviendrait ininterprétable.

**Ce que ça coûte.** Une base par processus. Pour plusieurs instances, il
faudrait PostgreSQL — le schéma est écrit en SQL standard précisément pour que
la migration soit mécanique.

---

## D-04 — Les limites assumées de la cryptographie maison

**Décision.** Les jetons sont des JWT HS256 signés à la main. Les mots de passe
sont stockés en `SHA-256(sel : mot_de_passe)`.

**Ce qui est correct :**

- signature HMAC-SHA256, conforme à la RFC 7519 ;
- vérification de l'expiration ;
- comparaison de signature **à temps constant** (`timingSafeEqual`,
  `hmac.compare_digest`) — une comparaison naïve laisse fuir la signature octet
  par octet en mesurant le temps de réponse ;
- réponse identique pour un compte inconnu et un mot de passe faux, pour ne pas
  offrir un moyen d'énumérer les identifiants ;
- secret tiré au hasard au démarrage si aucun n'est fourni, plutôt qu'une valeur
  par défaut codée en dur.

**Ce qui ne l'est pas, et qui est délibéré :**

| Limite | Ce qu'il faudrait en production |
| --- | --- |
| **SHA-256 pour les mots de passe** | Un SHA-256 se calcule des milliards de fois par seconde sur un GPU. Il faut une fonction **lente et paramétrable** : Argon2id, scrypt ou bcrypt |
| **Pas de révocation** | Un jeton volé reste valide jusqu'à son expiration. Il faudrait une liste de révocation ou des jetons de rafraîchissement courts |
| **Pas de rotation de secret** | Changer le secret invalide tous les jetons d'un coup |
| **Une seule instance** | La limitation de débit est en mémoire ; elle ne tient pas derrière plusieurs instances |

Ces limites sont écrites ici, et pas cachées. Un projet de démonstration qui
prétendrait à la sécurité de production serait plus inquiétant qu'utile.

Les mots de passe du jeu de démonstration sont d'ailleurs **publics** et écrits
dans le README : ce dépôt ne contient aucun secret réel.

---

## D-05 — Idempotence sur les POST

**Décision.** L'en-tête `Idempotency-Key` est accepté sur tous les POST. Rejouer
la même clé renvoie la réponse d'origine, avec un en-tête `Idempotency-Replayed`.

**Pourquoi.** Le contexte d'usage est le terrain : un technicien sur mobile, un
réseau qui coupe au mauvais moment. Sans idempotence, un client qui n'a pas reçu
la réponse réessaie et crée une seconde intervention. C'est un incident bénin en
apparence, insoluble en pratique — il faut ensuite trier les doublons à la main.

Réutiliser la même clé sur une **autre** route renvoie un 409 : une clé
d'idempotence engage la requête entière, pas seulement son corps.

---

## D-06 — L'API propose, elle ne décide pas

**Décision.** `GET /interventions/{id}/candidats` renvoie les techniciens
éligibles **et** la raison d'exclusion de chacun des autres. Aucune assignation
automatique.

**Pourquoi.** Techniquement, choisir le « meilleur » candidat est facile.
Humainement, c'est faux : un planificateur connaît des contraintes que l'API
n'aura jamais — qui est en formation, qui rentre d'arrêt, quel client demande
quel technicien. Un outil qui décide à sa place se fait contourner en trois
semaines.

Renvoyer les **motifs d'exclusion** est le vrai apport : le planificateur voit
immédiatement que trois techniciens sont écartés pour la zone et un pour les
compétences, et il peut arbitrer.

---

## D-07 — L'ordre de vérification des règles est significatif

**Décision.** À l'assignation, l'ordre est : zone (R-07), puis compétences
(R-01), puis chevauchement (R-02).

**Pourquoi.** Une erreur de zone est presque toujours une erreur de saisie, qu'on
corrige en deux secondes. Une compétence manquante demande une décision. Un
chevauchement demande de replanifier. On signale donc d'abord la cause la plus
probable et la moins coûteuse à corriger.

Ce détail a une conséquence testable : assigner un technicien qui est **à la
fois** hors zone et sans les compétences renvoie `zone_incompatible`, jamais
`competences_insuffisantes`. La suite de conformance le vérifie, et les deux
implémentations doivent se comporter pareil.

---

## D-08 — Ce qui a été délibérément écarté

| Écarté | Pourquoi |
| --- | --- |
| **GraphQL** | Le besoin est un CRUD métier avec des règles fortes. GraphQL déplacerait la complexité vers le client sans rien résoudre |
| **Suppression physique** | Un historique de maintenance ne se supprime pas. On annule, avec un motif |
| **Notifications** | Hors périmètre d'une API de données ; le journal permet à un consommateur de s'abonner |
| **Interface web** | Ce projet démontre une API et un contrat. Une interface diluerait le propos |
| **Docker** | Ajouterait une étape là où `node serveur.js` suffit. Le schéma SQL est standard, la conteneurisation reste triviale à ajouter |
