'use strict';
/**
 * routes.js — Les gestionnaires de l'API.
 *
 * Chaque gestionnaire reçoit un contexte `{ db, req, rep, params, requete, corps, acteur }`
 * et délègue toute décision métier à src/regles.js. Aucune règle n'est écrite ici :
 * si une condition métier apparaît dans ce fichier, c'est qu'elle est au mauvais
 * endroit et que l'implémentation Python va diverger.
 */

const crypto = require('node:crypto');
const H = require('./http');
const R = require('./regles');
const D = require('./bdd');
const J = require('./jeton');

const VERSION = '1.0.0';
const DUREE_JETON_S = 3600;

/* ------------------------------------------------------------ Exploitation */

function sante({ db, rep }) {
  let base = 'accessible';
  try { db.prepare('SELECT 1').get(); } catch { base = 'inaccessible'; }
  return H.json(rep, base === 'accessible' ? 200 : 503, {
    statut: base === 'accessible' ? 'ok' : 'degrade',
    implementation: 'node',
    version: VERSION,
    base_de_donnees: base,
  });
}

/* --------------------------------------------------------- Authentification */

function obtenirJeton({ db, rep, corps, secret }) {
  const erreurs = H.valider(corps, {
    identifiant: { requis: true, type: 'string' },
    mot_de_passe: { requis: true, type: 'string' },
  });
  if (erreurs.length) {
    return H.probleme(rep, 422, 'validation', 'corps invalide', { erreurs });
  }

  const compte = db.prepare('SELECT * FROM compte WHERE identifiant = ?').get(corps.identifiant);

  // Même réponse que le compte existe ou non : sinon on offre un moyen
  // d'énumérer les identifiants valides.
  const attendue = compte ? compte.empreinte : 'x'.repeat(64);
  const fournie = J.empreinte(compte ? compte.sel : 'sel-inexistant', corps.mot_de_passe);
  if (!compte || !J.empreintesEgales(fournie, attendue)) {
    return H.probleme(rep, 401, 'identifiants_invalides', 'identifiant ou mot de passe incorrect');
  }

  const jeton = J.emettre(
    { sub: compte.identifiant, role: compte.role, technicien_id: compte.technicien_id },
    secret, DUREE_JETON_S
  );
  return H.json(rep, 200, { jeton, type: 'Bearer', expire_dans: DUREE_JETON_S, role: compte.role });
}

/* -------------------------------------------------------------- Référentiel */

const listerZones = ({ db, rep }) =>
  H.json(rep, 200, { donnees: db.prepare('SELECT code, libelle FROM zone ORDER BY code').all() });

const listerCompetences = ({ db, rep }) =>
  H.json(rep, 200, { donnees: db.prepare('SELECT code, libelle FROM competence ORDER BY code').all() });

/* -------------------------------------------------------------- Techniciens */

function listerTechniciens({ db, rep, requete }) {
  const { page, taille, decalage } = H.pagination(requete);
  const conditions = [];
  const valeurs = [];

  if (requete.get('zone')) { conditions.push('t.zone_code = ?'); valeurs.push(requete.get('zone')); }
  if (requete.get('actif') !== null) {
    conditions.push('t.actif = ?');
    valeurs.push(requete.get('actif') === 'true' ? 1 : 0);
  }
  if (requete.get('competence')) {
    conditions.push('EXISTS (SELECT 1 FROM technicien_competence tc WHERE tc.technicien_id = t.id AND tc.competence_code = ?)');
    valeurs.push(requete.get('competence'));
  }

  const ou = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) n FROM technicien t${ou}`).get(...valeurs).n;
  const lignes = db.prepare(`SELECT t.* FROM technicien t${ou} ORDER BY t.nom LIMIT ? OFFSET ?`)
    .all(...valeurs, taille, decalage);

  return H.json(rep, 200, {
    donnees: lignes.map((l) => D.technicienDepuisLigne(db, l)),
    pagination: H.enveloppePagination(page, taille, total),
  });
}

function lireTechnicien({ db, rep, params }) {
  const t = D.lireTechnicien(db, params.id);
  if (!t) return H.probleme(rep, 404, 'technicien_introuvable', `aucun technicien ${params.id}`);
  return H.json(rep, 200, t);
}

/* ------------------------------------------------------------ Interventions */

const TRIS = {
  'cree_le': 'cree_le ASC', '-cree_le': 'cree_le DESC',
  'priorite': 'priorite ASC', '-priorite': 'priorite DESC',
  'reference': 'reference ASC', '-reference': 'reference DESC',
};

function listerInterventions({ db, rep, requete }) {
  const { page, taille, decalage } = H.pagination(requete);
  const conditions = [];
  const valeurs = [];

  const filtres = [
    ['statut', 'statut', ['brouillon', 'planifiee', 'en_cours', 'terminee', 'annulee']],
    ['priorite', 'priorite', ['P1', 'P2', 'P3']],
    ['zone', 'zone_code', null],
    ['technicien', 'technicien_id', null],
  ];
  for (const [param, colonne, valides] of filtres) {
    const v = requete.get(param);
    if (v === null) continue;
    if (valides && !valides.includes(v)) {
      return H.probleme(rep, 422, 'filtre_invalide', `valeur « ${v} » invalide pour ${param}`, {
        erreurs: [{ champ: param, message: `valeur attendue parmi : ${valides.join(', ')}` }],
      });
    }
    conditions.push(`${colonne} = ?`);
    valeurs.push(v);
  }

  const tri = requete.get('tri') || '-cree_le';
  if (!TRIS[tri]) {
    return H.probleme(rep, 422, 'tri_invalide', `tri « ${tri} » inconnu`, {
      erreurs: [{ champ: 'tri', message: `valeur attendue parmi : ${Object.keys(TRIS).join(', ')}` }],
    });
  }

  const ou = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) n FROM intervention${ou}`).get(...valeurs).n;
  // TRIS est une table blanche : aucune valeur utilisateur n'atteint le SQL.
  const lignes = db.prepare(`SELECT * FROM intervention${ou} ORDER BY ${TRIS[tri]} LIMIT ? OFFSET ?`)
    .all(...valeurs, taille, decalage);

  return H.json(rep, 200, {
    donnees: lignes.map((l) => D.interventionDepuisLigne(db, l)),
    pagination: H.enveloppePagination(page, taille, total),
  });
}

function lireIntervention({ db, rep, params }) {
  const i = D.lireIntervention(db, params.id);
  if (!i) return H.probleme(rep, 404, 'intervention_introuvable', `aucune intervention ${params.id}`);
  return H.json(rep, 200, i);
}

function creerIntervention({ db, rep, corps, acteur }) {
  if (!R.aLeDroit(acteur.role, 'creer')) {
    return H.probleme(rep, 403, 'droits_insuffisants', `le rôle ${acteur.role} ne peut pas créer d'intervention`);
  }

  const erreurs = H.valider(corps, {
    titre: { requis: true, type: 'string', min: 3, max: 200 },
    description: { type: 'string', max: 2000 },
    client_id: { requis: true, type: 'string' },
    zone_code: { requis: true, type: 'string' },
    priorite: { requis: true, type: 'string', parmi: ['P1', 'P2', 'P3'] },
    competences_requises: { requis: true, type: 'array', minItems: 1 },
    creneau_debut: { dateHeure: true },
    creneau_fin: { dateHeure: true },
  });
  if (erreurs.length) return H.probleme(rep, 422, 'validation', 'corps invalide', { erreurs });

  // Références vers le référentiel : une intervention rattachée à un client
  // inexistant est un incident de production, pas une erreur d'utilisateur.
  if (!db.prepare('SELECT 1 FROM client WHERE id = ?').get(corps.client_id)) {
    return H.probleme(rep, 422, 'validation', 'client inconnu', {
      erreurs: [{ champ: 'client_id', message: `aucun client ${corps.client_id}` }],
    });
  }
  if (!db.prepare('SELECT 1 FROM zone WHERE code = ?').get(corps.zone_code)) {
    return H.probleme(rep, 422, 'validation', 'zone inconnue', {
      erreurs: [{ champ: 'zone_code', message: `aucune zone ${corps.zone_code}` }],
    });
  }
  const inconnues = corps.competences_requises.filter(
    (c) => !db.prepare('SELECT 1 FROM competence WHERE code = ?').get(c)
  );
  if (inconnues.length) {
    return H.probleme(rep, 422, 'validation', 'compétence inconnue', {
      erreurs: inconnues.map((c) => ({ champ: 'competences_requises', message: `compétence ${c} inconnue` })),
    });
  }

  // R-08
  const pbCreneau = R.verifierCreneau(corps.creneau_debut, corps.creneau_fin);
  if (pbCreneau) {
    return H.probleme(rep, 422, pbCreneau.code, pbCreneau.detail, { regle: 'R-08' });
  }

  const id = 'int-' + crypto.randomUUID().slice(0, 8);
  const maintenant = new Date().toISOString();
  const reference = D.prochaineReference(db);

  db.prepare(`INSERT INTO intervention
    (id, reference, titre, description, client_id, zone_code, priorite, statut,
     technicien_id, creneau_debut, creneau_fin, motif_annulation, cree_le, close_le, sla_respecte)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'brouillon', NULL, ?, ?, NULL, ?, NULL, NULL)`)
    .run(id, reference, corps.titre, corps.description || null, corps.client_id,
         corps.zone_code, corps.priorite, corps.creneau_debut || null,
         corps.creneau_fin || null, maintenant);

  for (const c of corps.competences_requises) {
    db.prepare('INSERT INTO intervention_competence VALUES (?, ?)').run(id, c);
  }
  D.journaliser(db, id, acteur.sub, 'creation', `priorité ${corps.priorite}`);

  return H.json(rep, 201, D.lireIntervention(db, id), { Location: `/v1/interventions/${id}` });
}

function modifierIntervention({ db, rep, params, corps, acteur }) {
  if (!R.aLeDroit(acteur.role, 'creer')) {
    return H.probleme(rep, 403, 'droits_insuffisants', `le rôle ${acteur.role} ne peut pas modifier une intervention`);
  }
  const i = D.lireIntervention(db, params.id);
  if (!i) return H.probleme(rep, 404, 'intervention_introuvable', `aucune intervention ${params.id}`);

  // R-05
  if (R.STATUTS_CLOS.includes(i.statut)) {
    return H.probleme(rep, 409, 'intervention_close',
      `l'intervention est ${i.statut} et ne peut plus être modifiée`, { regle: 'R-05' });
  }

  const erreurs = H.valider(corps, {
    titre: { type: 'string', min: 3, max: 200 },
    description: { type: 'string', max: 2000 },
    priorite: { type: 'string', parmi: ['P1', 'P2', 'P3'] },
    competences_requises: { type: 'array', minItems: 1 },
    creneau_debut: { dateHeure: true },
    creneau_fin: { dateHeure: true },
  });
  if (erreurs.length) return H.probleme(rep, 422, 'validation', 'corps invalide', { erreurs });
  if (Object.keys(corps).length === 0) {
    return H.probleme(rep, 422, 'validation', 'aucun champ à modifier');
  }

  const debut = corps.creneau_debut !== undefined ? corps.creneau_debut : i.creneau_debut;
  const fin = corps.creneau_fin !== undefined ? corps.creneau_fin : i.creneau_fin;
  const pbCreneau = R.verifierCreneau(debut, fin);
  if (pbCreneau) return H.probleme(rep, 422, pbCreneau.code, pbCreneau.detail, { regle: 'R-08' });

  const champs = [];
  const valeurs = [];
  for (const c of ['titre', 'description', 'priorite', 'creneau_debut', 'creneau_fin']) {
    if (corps[c] !== undefined) { champs.push(`${c} = ?`); valeurs.push(corps[c]); }
  }
  if (champs.length) {
    db.prepare(`UPDATE intervention SET ${champs.join(', ')} WHERE id = ?`).run(...valeurs, params.id);
  }
  if (corps.competences_requises) {
    db.prepare('DELETE FROM intervention_competence WHERE intervention_id = ?').run(params.id);
    for (const c of corps.competences_requises) {
      db.prepare('INSERT INTO intervention_competence VALUES (?, ?)').run(params.id, c);
    }
  }
  D.journaliser(db, params.id, acteur.sub, 'modification', Object.keys(corps).join(', '));
  return H.json(rep, 200, D.lireIntervention(db, params.id));
}

/** Interventions non closes d'un technicien — sert à R-02. */
const interventionsDe = (db, technicienId) =>
  db.prepare("SELECT * FROM intervention WHERE technicien_id = ? AND statut NOT IN ('terminee','annulee')")
    .all(technicienId);

function assigner({ db, rep, params, corps, acteur }) {
  if (!R.aLeDroit(acteur.role, 'assigner')) {
    return H.probleme(rep, 403, 'droits_insuffisants', `le rôle ${acteur.role} ne peut pas assigner`);
  }
  const i = D.lireIntervention(db, params.id);
  if (!i) return H.probleme(rep, 404, 'intervention_introuvable', `aucune intervention ${params.id}`);

  if (R.STATUTS_CLOS.includes(i.statut)) {
    return H.probleme(rep, 409, 'intervention_close',
      `l'intervention est ${i.statut}`, { regle: 'R-05' });
  }
  const erreurs = H.valider(corps, { technicien_id: { requis: true, type: 'string' } });
  if (erreurs.length) return H.probleme(rep, 422, 'validation', 'corps invalide', { erreurs });

  const t = D.lireTechnicien(db, corps.technicien_id);
  if (!t) return H.probleme(rep, 404, 'technicien_introuvable', `aucun technicien ${corps.technicien_id}`);

  const obstacle = R.obstacleAssignation(i, t, interventionsDe(db, t.id));
  if (obstacle) {
    return H.probleme(rep, 409, obstacle.code, obstacle.detail,
      { regle: obstacle.regle, ...(obstacle.extra || {}) });
  }

  db.prepare('UPDATE intervention SET technicien_id = ? WHERE id = ?').run(t.id, params.id);
  D.journaliser(db, params.id, acteur.sub, 'assignation', `technicien ${t.id}`);
  return H.json(rep, 200, D.lireIntervention(db, params.id));
}

function listerCandidats({ db, rep, params }) {
  const i = D.lireIntervention(db, params.id);
  if (!i) return H.probleme(rep, 404, 'intervention_introuvable', `aucune intervention ${params.id}`);

  const tous = db.prepare('SELECT * FROM technicien ORDER BY nom').all()
    .map((l) => D.technicienDepuisLigne(db, l));

  const donnees = [];
  const ecartes = [];
  for (const t of tous) {
    const obstacle = R.obstacleAssignation(i, t, interventionsDe(db, t.id));
    if (obstacle) ecartes.push({ technicien_id: t.id, regle: obstacle.regle, motif: obstacle.detail });
    else donnees.push(t);
  }
  return H.json(rep, 200, { donnees, ecartes });
}

function changerEtat({ db, rep, params, corps, acteur }) {
  if (!R.aLeDroit(acteur.role, 'transitionner')) {
    return H.probleme(rep, 403, 'droits_insuffisants', `le rôle ${acteur.role} ne peut pas changer d'état`);
  }
  const i = D.lireIntervention(db, params.id);
  if (!i) return H.probleme(rep, 404, 'intervention_introuvable', `aucune intervention ${params.id}`);

  const erreurs = H.valider(corps, {
    statut: { requis: true, type: 'string', parmi: ['brouillon', 'planifiee', 'en_cours', 'terminee', 'annulee'] },
    motif: { type: 'string', max: 500 },
  });
  if (erreurs.length) return H.probleme(rep, 422, 'validation', 'corps invalide', { erreurs });

  const obstacle = R.obstacleTransition(i, corps.statut, acteur, corps.motif);
  if (obstacle) {
    const statut = obstacle.code === 'droits_insuffisants' ? 403 : 409;
    return H.probleme(rep, statut, obstacle.code, obstacle.detail,
      { regle: obstacle.regle, ...(obstacle.extra || {}) });
  }

  const maintenant = new Date().toISOString();
  if (corps.statut === 'terminee') {
    // R-06 — le respect du délai est figé ici, une fois pour toutes.
    const respecte = R.slaRespecte(i.priorite, i.cree_le, maintenant);
    db.prepare('UPDATE intervention SET statut = ?, close_le = ?, sla_respecte = ? WHERE id = ?')
      .run('terminee', maintenant, respecte ? 1 : 0, params.id);
  } else if (corps.statut === 'annulee') {
    db.prepare('UPDATE intervention SET statut = ?, close_le = ?, motif_annulation = ? WHERE id = ?')
      .run('annulee', maintenant, corps.motif, params.id);
  } else {
    db.prepare('UPDATE intervention SET statut = ? WHERE id = ?').run(corps.statut, params.id);
  }

  D.journaliser(db, params.id, acteur.sub, 'transition',
    `${i.statut} → ${corps.statut}` + (corps.motif ? ` (${corps.motif})` : ''));
  return H.json(rep, 200, D.lireIntervention(db, params.id));
}

function lireJournalIntervention({ db, rep, params }) {
  if (!db.prepare('SELECT 1 FROM intervention WHERE id = ?').get(params.id)) {
    return H.probleme(rep, 404, 'intervention_introuvable', `aucune intervention ${params.id}`);
  }
  const donnees = db.prepare(
    'SELECT horodatage, acteur, action, detail FROM journal WHERE intervention_id = ? ORDER BY id'
  ).all(params.id);
  return H.json(rep, 200, { donnees });
}

/* -------------------------------------------------------------- Statistiques */

function statistiquesSla({ db, rep, requete }) {
  const conditions = ["statut = 'terminee'"];
  const valeurs = [];
  if (requete.get('depuis')) { conditions.push('cree_le >= ?'); valeurs.push(requete.get('depuis')); }
  if (requete.get('jusqu_a')) { conditions.push('cree_le <= ?'); valeurs.push(requete.get('jusqu_a') + 'T23:59:59Z'); }

  const ou = ' WHERE ' + conditions.join(' AND ');
  const lignes = db.prepare(`SELECT priorite, sla_respecte FROM intervention${ou}`).all(...valeurs);

  const agreger = (ens) => {
    const closes = ens.length;
    const respectes = ens.filter((l) => l.sla_respecte === 1).length;
    return { closes, respectes, taux: closes ? Math.round((respectes / closes) * 100) : null };
  };

  const parPriorite = {};
  for (const p of ['P1', 'P2', 'P3']) {
    parPriorite[p] = agreger(lignes.filter((l) => l.priorite === p));
  }
  return H.json(rep, 200, { global: agreger(lignes), par_priorite: parPriorite });
}

module.exports = {
  VERSION, DUREE_JETON_S,
  sante, obtenirJeton, listerZones, listerCompetences,
  listerTechniciens, lireTechnicien,
  listerInterventions, lireIntervention, creerIntervention, modifierIntervention,
  assigner, listerCandidats, changerEtat, lireJournalIntervention,
  statistiquesSla,
};
