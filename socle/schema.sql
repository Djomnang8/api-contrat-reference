-- =============================================================================
-- schema.sql — Schéma partagé par les deux implémentations.
--
-- Une seule source pour Node et Python : si les deux implémentations passent la
-- suite de conformance, c'est aussi parce qu'elles ne peuvent pas diverger sur
-- la forme des données.
--
-- SQLite, parce qu'il est natif des deux côtés (node:sqlite, sqlite3 stdlib) et
-- qu'il n'impose aucune installation à la personne qui clone le dépôt.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------- Zones -----
CREATE TABLE zone (
  code        TEXT PRIMARY KEY,
  libelle     TEXT NOT NULL
);

-- ---------------------------------------------------------- Compétences -----
CREATE TABLE competence (
  code        TEXT PRIMARY KEY,
  libelle     TEXT NOT NULL
);

-- ----------------------------------------------------------- Techniciens ----
CREATE TABLE technicien (
  id          TEXT PRIMARY KEY,
  nom         TEXT NOT NULL,
  email       TEXT NOT NULL UNIQUE,
  zone_code   TEXT NOT NULL REFERENCES zone(code),
  -- R-07 : un technicien itinérant intervient dans toutes les zones
  itinerant   INTEGER NOT NULL DEFAULT 0 CHECK (itinerant IN (0, 1)),
  actif       INTEGER NOT NULL DEFAULT 1 CHECK (actif IN (0, 1)),
  cree_le     TEXT NOT NULL
);

CREATE TABLE technicien_competence (
  technicien_id   TEXT NOT NULL REFERENCES technicien(id) ON DELETE CASCADE,
  competence_code TEXT NOT NULL REFERENCES competence(code),
  PRIMARY KEY (technicien_id, competence_code)
);

-- --------------------------------------------------------------- Clients ----
CREATE TABLE client (
  id          TEXT PRIMARY KEY,
  nom         TEXT NOT NULL,
  zone_code   TEXT NOT NULL REFERENCES zone(code)
);

-- --------------------------------------------------------- Interventions ----
CREATE TABLE intervention (
  id              TEXT PRIMARY KEY,
  reference       TEXT NOT NULL UNIQUE,
  titre           TEXT NOT NULL,
  description     TEXT,
  client_id       TEXT NOT NULL REFERENCES client(id),
  zone_code       TEXT NOT NULL REFERENCES zone(code),
  priorite        TEXT NOT NULL CHECK (priorite IN ('P1', 'P2', 'P3')),
  statut          TEXT NOT NULL DEFAULT 'brouillon'
                    CHECK (statut IN ('brouillon','planifiee','en_cours','terminee','annulee')),
  technicien_id   TEXT REFERENCES technicien(id),
  creneau_debut   TEXT,
  creneau_fin     TEXT,
  motif_annulation TEXT,
  cree_le         TEXT NOT NULL,
  close_le        TEXT,
  -- R-06 : le respect du délai est FIGÉ à la clôture. Un changement ultérieur
  -- de priorité ne doit pas réécrire l'histoire, d'où cette colonne calculée
  -- une fois plutôt qu'un calcul à la volée.
  sla_respecte    INTEGER CHECK (sla_respecte IN (0, 1))
);

CREATE TABLE intervention_competence (
  intervention_id TEXT NOT NULL REFERENCES intervention(id) ON DELETE CASCADE,
  competence_code TEXT NOT NULL REFERENCES competence(code),
  PRIMARY KEY (intervention_id, competence_code)
);

-- ------------------------------------------------------- Journal d'audit ----
-- Toute transition d'état est tracée. Un historique de maintenance qui ne dit
-- pas qui a fait quoi, quand, n'a aucune valeur en cas de litige.
CREATE TABLE journal (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  intervention_id TEXT NOT NULL REFERENCES intervention(id) ON DELETE CASCADE,
  horodatage      TEXT NOT NULL,
  acteur          TEXT NOT NULL,
  action          TEXT NOT NULL,
  detail          TEXT
);

-- ------------------------------------------------------- Idempotence -------
-- Un POST rejoué avec la même clé Idempotency-Key doit renvoyer la réponse
-- d'origine, pas créer un doublon. C'est ce qui rend l'API sûre derrière un
-- réseau instable — le cas normal sur du terrain mobile.
CREATE TABLE idempotence (
  cle         TEXT PRIMARY KEY,
  methode     TEXT NOT NULL,
  chemin      TEXT NOT NULL,
  statut      INTEGER NOT NULL,
  corps       TEXT NOT NULL,
  cree_le     TEXT NOT NULL
);

-- ------------------------------------------------------------ Comptes ------
CREATE TABLE compte (
  identifiant   TEXT PRIMARY KEY,
  -- SHA-256 du mot de passe avec sel. Volontairement PAS un simple hash :
  -- voir docs/decisions.md, décision D-04, sur les limites assumées.
  sel           TEXT NOT NULL,
  empreinte     TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','planificateur','technicien','lecture')),
  technicien_id TEXT REFERENCES technicien(id)
);

-- ------------------------------------------------------------- Index --------
-- Les index suivent les filtres réellement exposés par l'API, pas une intuition.
CREATE INDEX idx_intervention_statut     ON intervention(statut);
CREATE INDEX idx_intervention_priorite   ON intervention(priorite);
CREATE INDEX idx_intervention_zone       ON intervention(zone_code);
CREATE INDEX idx_intervention_technicien ON intervention(technicien_id);
-- R-02 : la détection de chevauchement filtre sur technicien + créneau
CREATE INDEX idx_intervention_creneau    ON intervention(technicien_id, creneau_debut, creneau_fin);
CREATE INDEX idx_journal_intervention    ON journal(intervention_id, horodatage);
