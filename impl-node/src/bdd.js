'use strict';
/**
 * bdd.js — Accès à la base, implémentation Node.
 *
 * node:sqlite, module natif depuis Node 22. Aucune dépendance externe :
 * `git clone` puis `node serveur.js` suffit, sans npm install.
 */

const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SOCLE = path.join(__dirname, '..', '..', 'socle');

/**
 * Ouvre la base. En mémoire par défaut : chaque démarrage repart du jeu de
 * semences, ce qui rend la suite de conformance reproductible.
 * @param {string} chemin ':memory:' ou un fichier
 */
function ouvrir(chemin = ':memory:') {
  const db = new DatabaseSync(chemin);

  // Les contraintes de clé étrangère ne sont PAS actives par défaut dans
  // SQLite. Les oublier, c'est laisser passer des interventions rattachées à
  // un client qui n'existe pas.
  db.exec('PRAGMA foreign_keys = ON');

  const dejaInitialisee = db
    .prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='intervention'")
    .get().n > 0;

  if (!dejaInitialisee) {
    db.exec(fs.readFileSync(path.join(SOCLE, 'schema.sql'), 'utf8'));
    db.exec(fs.readFileSync(path.join(SOCLE, 'semences.sql'), 'utf8'));
  }
  return db;
}

/* --------------------------------------------------------- Lectures ------- */

const competencesDe = (db, table, colonne, id) =>
  db.prepare(`SELECT competence_code c FROM ${table} WHERE ${colonne} = ?`)
    .all(id).map((r) => r.c);

/** Transforme une ligne SQL en objet conforme au schéma Technicien du contrat. */
function technicienDepuisLigne(db, l) {
  if (!l) return null;
  return {
    id: l.id,
    nom: l.nom,
    email: l.email,
    zone_code: l.zone_code,
    itinerant: l.itinerant === 1,
    actif: l.actif === 1,
    competences: competencesDe(db, 'technicien_competence', 'technicien_id', l.id).sort(),
  };
}

/** Transforme une ligne SQL en objet conforme au schéma Intervention. */
function interventionDepuisLigne(db, l) {
  if (!l) return null;
  return {
    id: l.id,
    reference: l.reference,
    titre: l.titre,
    description: l.description,
    client_id: l.client_id,
    zone_code: l.zone_code,
    priorite: l.priorite,
    statut: l.statut,
    technicien_id: l.technicien_id,
    creneau_debut: l.creneau_debut,
    creneau_fin: l.creneau_fin,
    motif_annulation: l.motif_annulation,
    competences_requises: competencesDe(db, 'intervention_competence', 'intervention_id', l.id).sort(),
    cree_le: l.cree_le,
    close_le: l.close_le,
    // SQLite ne connaît pas le booléen : on rétablit le type attendu au contrat.
    sla_respecte: l.sla_respecte === null || l.sla_respecte === undefined ? null : l.sla_respecte === 1,
  };
}

const lireTechnicien = (db, id) =>
  technicienDepuisLigne(db, db.prepare('SELECT * FROM technicien WHERE id = ?').get(id));

const lireIntervention = (db, id) =>
  interventionDepuisLigne(db, db.prepare('SELECT * FROM intervention WHERE id = ?').get(id));

/* --------------------------------------------------------- Écritures ------ */

function journaliser(db, interventionId, acteur, action, detail = null) {
  db.prepare(
    'INSERT INTO journal (intervention_id, horodatage, acteur, action, detail) VALUES (?, ?, ?, ?, ?)'
  ).run(interventionId, new Date().toISOString(), acteur, action, detail);
}

/** Référence lisible et séquentielle, du type INT-2026-0009. */
function prochaineReference(db) {
  const annee = new Date().getUTCFullYear();
  const prefixe = `INT-${annee}-`;
  const derniere = db
    .prepare('SELECT reference FROM intervention WHERE reference LIKE ? ORDER BY reference DESC LIMIT 1')
    .get(prefixe + '%');
  const n = derniere ? parseInt(derniere.reference.slice(prefixe.length), 10) + 1 : 1;
  return prefixe + String(n).padStart(4, '0');
}

module.exports = {
  ouvrir,
  lireTechnicien,
  lireIntervention,
  technicienDepuisLigne,
  interventionDepuisLigne,
  competencesDe,
  journaliser,
  prochaineReference,
};
