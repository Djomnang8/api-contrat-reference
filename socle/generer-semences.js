#!/usr/bin/env node
/**
 * generer-semences.js — Produit socle/semences.sql.
 *
 * Généré plutôt qu'écrit à la main pour une raison précise : les empreintes de
 * mots de passe doivent être calculées, pas recopiées. Une empreinte fausse
 * dans un jeu de démonstration, c'est une heure perdue par la première personne
 * qui clone le dépôt.
 *
 * Les dates sont FIXES et non relatives à « maintenant » : la suite de
 * conformance vérifie des statistiques de SLA, qui doivent donner le même
 * résultat aujourd'hui et dans six mois.
 *
 * Usage : node socle/generer-semences.js
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* Même fonction que dans les deux implémentations — voir docs/decisions.md D-04. */
const empreinte = (sel, motDePasse) =>
  crypto.createHash('sha256').update(sel + ':' + motDePasse).digest('hex');

const q = (v) => (v === null || v === undefined ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'");

const L = [];
L.push('-- =============================================================================');
L.push('-- semences.sql — GÉNÉRÉ par socle/generer-semences.js — NE PAS ÉDITER.');
L.push('--');
L.push('-- Jeu de démonstration et socle des tests de conformance.');
L.push('-- Les dates sont fixes : les statistiques de SLA doivent être reproductibles.');
L.push('-- =============================================================================');
L.push('');

/* ------------------------------------------------------------------ Zones -- */
const ZONES = [
  ['DLA-AKW', 'Douala — Akwa'],
  ['DLA-BON', 'Douala — Bonabéri'],
  ['DLA-NDO', 'Douala — Ndokotti'],
  ['YDE-CTR', 'Yaoundé — Centre'],
];
L.push('-- Zones');
ZONES.forEach(([c, l]) => L.push(`INSERT INTO zone VALUES (${q(c)}, ${q(l)});`));
L.push('');

/* ------------------------------------------------------------ Compétences -- */
const COMPETENCES = [
  ['ELEC', 'Électricité basse tension'],
  ['RESEAU', 'Réseau et câblage'],
  ['CLIM', 'Climatisation'],
  ['PLOMB', 'Plomberie'],
  ['SECU', 'Habilitation sécurité'],
];
L.push('-- Compétences');
COMPETENCES.forEach(([c, l]) => L.push(`INSERT INTO competence VALUES (${q(c)}, ${q(l)});`));
L.push('');

/* ------------------------------------------------------------ Techniciens -- */
/* Les profils sont choisis pour que chaque règle ait un cas favorable ET un cas
   défavorable dans le jeu de données. Sans ça, un test « passe » sans rien
   prouver. */
const TECHNICIENS = [
  // id, nom, email, zone, itinerant, actif, compétences
  ['tec-001', 'Awono Béatrice', 'b.awono@exemple.cm', 'DLA-AKW', 0, 1, ['ELEC', 'SECU']],
  ['tec-002', 'Mbarga Serge',   's.mbarga@exemple.cm', 'DLA-AKW', 0, 1, ['RESEAU']],
  ['tec-003', 'Ngo Balla Rita', 'r.ngoballa@exemple.cm', 'DLA-BON', 0, 1, ['ELEC', 'RESEAU', 'SECU']],
  ['tec-004', 'Etoundi Paul',   'p.etoundi@exemple.cm', 'DLA-NDO', 0, 1, ['CLIM', 'PLOMB']],
  // Itinérant : sert à prouver l'exception de la règle R-07
  ['tec-005', 'Fotso Michel',   'm.fotso@exemple.cm',  'YDE-CTR', 1, 1, ['ELEC', 'RESEAU', 'CLIM', 'SECU']],
  // Inactif : ne doit jamais être proposé comme candidat
  ['tec-006', 'Njoya Aïcha',    'a.njoya@exemple.cm',  'DLA-AKW', 0, 0, ['ELEC']],
];
L.push('-- Techniciens');
TECHNICIENS.forEach(([id, nom, mail, zone, itin, actif]) =>
  L.push(`INSERT INTO technicien VALUES (${q(id)}, ${q(nom)}, ${q(mail)}, ${q(zone)}, ${itin}, ${actif}, '2026-01-05T08:00:00Z');`)
);
L.push('');
L.push('-- Compétences des techniciens');
TECHNICIENS.forEach(([id, , , , , , comps]) =>
  comps.forEach((c) => L.push(`INSERT INTO technicien_competence VALUES (${q(id)}, ${q(c)});`))
);
L.push('');

/* ---------------------------------------------------------------- Clients -- */
const CLIENTS = [
  ['cli-001', 'Pharmacie du Wouri', 'DLA-AKW'],
  ['cli-002', 'Hôtel Bonabéri Plaza', 'DLA-BON'],
  ['cli-003', 'Lycée technique de Ndokotti', 'DLA-NDO'],
  ['cli-004', 'Centre médical Nkolbisson', 'YDE-CTR'],
];
L.push('-- Clients');
CLIENTS.forEach(([id, nom, zone]) => L.push(`INSERT INTO client VALUES (${q(id)}, ${q(nom)}, ${q(zone)});`));
L.push('');

/* ---------------------------------------------------------------- Comptes -- */
/* Mots de passe de démonstration, écrits en clair dans le README : ce dépôt est
   public et ne contient aucun secret réel. Voir docs/decisions.md, D-04. */
const COMPTES = [
  ['admin',    'motdepasse-admin',   'admin',         null],
  ['planif',   'motdepasse-planif',  'planificateur', null],
  ['beatrice', 'motdepasse-tech',    'technicien',    'tec-001'],
  ['serge',    'motdepasse-tech',    'technicien',    'tec-002'],
  ['lecteur',  'motdepasse-lecture', 'lecture',       null],
];
L.push('-- Comptes de démonstration (mots de passe documentés dans le README)');
COMPTES.forEach(([ident, mdp, role, tec], i) => {
  const sel = 'sel' + String(i + 1).padStart(2, '0');
  L.push(`INSERT INTO compte VALUES (${q(ident)}, ${q(sel)}, ${q(empreinte(sel, mdp))}, ${q(role)}, ${q(tec)});`);
});
L.push('');

/* ---------------------------------------------------------- Interventions -- */
/* Sept interventions couvrant tous les états, avec des dates fixes.
   Quatre sont closes : elles alimentent les statistiques de SLA, dont le
   résultat attendu est vérifié par conformance/cas/06-statistiques.js. */
const INTERVENTIONS = [
  // id, ref, titre, client, zone, priorite, statut, tech, debut, fin, cree, close, sla
  ['int-001', 'INT-2026-0001', 'Panne électrique bloc opératoire', 'cli-001', 'DLA-AKW', 'P1', 'terminee', 'tec-001',
   '2026-02-02T09:00:00Z', '2026-02-02T11:00:00Z', '2026-02-02T08:00:00Z', '2026-02-02T11:15:00Z', 1, ['ELEC', 'SECU']],
  ['int-002', 'INT-2026-0002', 'Coupure réseau salle serveurs', 'cli-002', 'DLA-BON', 'P1', 'terminee', 'tec-003',
   '2026-02-03T14:00:00Z', '2026-02-03T16:00:00Z', '2026-02-03T07:00:00Z', '2026-02-03T18:30:00Z', 0, ['RESEAU']],
  ['int-003', 'INT-2026-0003', 'Climatisation en panne', 'cli-003', 'DLA-NDO', 'P2', 'terminee', 'tec-004',
   '2026-02-05T10:00:00Z', '2026-02-05T12:00:00Z', '2026-02-04T16:00:00Z', '2026-02-05T12:20:00Z', 1, ['CLIM']],
  ['int-004', 'INT-2026-0004', 'Fuite sanitaire réfectoire', 'cli-003', 'DLA-NDO', 'P3', 'terminee', 'tec-004',
   '2026-02-06T08:00:00Z', '2026-02-06T09:30:00Z', '2026-02-05T09:00:00Z', '2026-02-06T09:45:00Z', 1, ['PLOMB']],
  ['int-005', 'INT-2026-0005', 'Reprise câblage étage 2', 'cli-002', 'DLA-BON', 'P2', 'en_cours', 'tec-003',
   '2026-02-10T09:00:00Z', '2026-02-10T12:00:00Z', '2026-02-09T15:00:00Z', null, null, ['RESEAU']],
  ['int-006', 'INT-2026-0006', 'Contrôle tableau électrique', 'cli-001', 'DLA-AKW', 'P3', 'planifiee', 'tec-001',
   '2026-02-12T14:00:00Z', '2026-02-12T16:00:00Z', '2026-02-10T10:00:00Z', null, null, ['ELEC']],
  ['int-007', 'INT-2026-0007', 'Diagnostic groupe froid', 'cli-004', 'YDE-CTR', 'P2', 'brouillon', null,
   null, null, '2026-02-11T11:00:00Z', null, null, ['CLIM', 'ELEC']],
  // Annulée : doit être EXCLUE des statistiques de SLA (règle R-06)
  ['int-008', 'INT-2026-0008', 'Intervention annulée par le client', 'cli-001', 'DLA-AKW', 'P1', 'annulee', null,
   null, null, '2026-02-08T08:00:00Z', '2026-02-08T09:00:00Z', null, ['ELEC']],
];
L.push('-- Interventions');
INTERVENTIONS.forEach((i) => {
  const [id, ref, titre, cli, zone, prio, statut, tec, deb, fin, cree, close, sla] = i;
  L.push(
    `INSERT INTO intervention VALUES (${q(id)}, ${q(ref)}, ${q(titre)}, NULL, ${q(cli)}, ${q(zone)}, ` +
    `${q(prio)}, ${q(statut)}, ${q(tec)}, ${q(deb)}, ${q(fin)}, NULL, ${q(cree)}, ${q(close)}, ` +
    `${sla === null ? 'NULL' : sla});`
  );
});
L.push('');
L.push('-- Compétences requises par intervention');
INTERVENTIONS.forEach((i) => {
  const id = i[0], comps = i[i.length - 1];
  comps.forEach((c) => L.push(`INSERT INTO intervention_competence VALUES (${q(id)}, ${q(c)});`));
});
L.push('');

const sortie = path.join(__dirname, 'semences.sql');
fs.writeFileSync(sortie, L.join('\n') + '\n', 'utf8');

/* Le résultat attendu des statistiques, calculé ici pour éviter de le recopier
   à la main dans les tests. */
const closes = INTERVENTIONS.filter((i) => i[6] === 'terminee');
const respectes = closes.filter((i) => i[12] === 1).length;
console.log(`semences.sql généré — ${L.length} lignes`);
console.log(`  ${ZONES.length} zones · ${COMPETENCES.length} compétences · ${TECHNICIENS.length} techniciens`);
console.log(`  ${CLIENTS.length} clients · ${COMPTES.length} comptes · ${INTERVENTIONS.length} interventions`);
console.log(`  SLA attendu : ${respectes}/${closes.length} respectés, soit ${Math.round((respectes / closes.length) * 100)} %`);
console.log('  (une intervention annulée est exclue du calcul — règle R-06)');
