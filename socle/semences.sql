-- =============================================================================
-- semences.sql — GÉNÉRÉ par socle/generer-semences.js — NE PAS ÉDITER.
--
-- Jeu de démonstration et socle des tests de conformance.
-- Les dates sont fixes : les statistiques de SLA doivent être reproductibles.
-- =============================================================================

-- Zones
INSERT INTO zone VALUES ('DLA-AKW', 'Douala — Akwa');
INSERT INTO zone VALUES ('DLA-BON', 'Douala — Bonabéri');
INSERT INTO zone VALUES ('DLA-NDO', 'Douala — Ndokotti');
INSERT INTO zone VALUES ('YDE-CTR', 'Yaoundé — Centre');

-- Compétences
INSERT INTO competence VALUES ('ELEC', 'Électricité basse tension');
INSERT INTO competence VALUES ('RESEAU', 'Réseau et câblage');
INSERT INTO competence VALUES ('CLIM', 'Climatisation');
INSERT INTO competence VALUES ('PLOMB', 'Plomberie');
INSERT INTO competence VALUES ('SECU', 'Habilitation sécurité');

-- Techniciens
INSERT INTO technicien VALUES ('tec-001', 'Awono Béatrice', 'b.awono@exemple.cm', 'DLA-AKW', 0, 1, '2026-01-05T08:00:00Z');
INSERT INTO technicien VALUES ('tec-002', 'Mbarga Serge', 's.mbarga@exemple.cm', 'DLA-AKW', 0, 1, '2026-01-05T08:00:00Z');
INSERT INTO technicien VALUES ('tec-003', 'Ngo Balla Rita', 'r.ngoballa@exemple.cm', 'DLA-BON', 0, 1, '2026-01-05T08:00:00Z');
INSERT INTO technicien VALUES ('tec-004', 'Etoundi Paul', 'p.etoundi@exemple.cm', 'DLA-NDO', 0, 1, '2026-01-05T08:00:00Z');
INSERT INTO technicien VALUES ('tec-005', 'Fotso Michel', 'm.fotso@exemple.cm', 'YDE-CTR', 1, 1, '2026-01-05T08:00:00Z');
INSERT INTO technicien VALUES ('tec-006', 'Njoya Aïcha', 'a.njoya@exemple.cm', 'DLA-AKW', 0, 0, '2026-01-05T08:00:00Z');

-- Compétences des techniciens
INSERT INTO technicien_competence VALUES ('tec-001', 'ELEC');
INSERT INTO technicien_competence VALUES ('tec-001', 'SECU');
INSERT INTO technicien_competence VALUES ('tec-002', 'RESEAU');
INSERT INTO technicien_competence VALUES ('tec-003', 'ELEC');
INSERT INTO technicien_competence VALUES ('tec-003', 'RESEAU');
INSERT INTO technicien_competence VALUES ('tec-003', 'SECU');
INSERT INTO technicien_competence VALUES ('tec-004', 'CLIM');
INSERT INTO technicien_competence VALUES ('tec-004', 'PLOMB');
INSERT INTO technicien_competence VALUES ('tec-005', 'ELEC');
INSERT INTO technicien_competence VALUES ('tec-005', 'RESEAU');
INSERT INTO technicien_competence VALUES ('tec-005', 'CLIM');
INSERT INTO technicien_competence VALUES ('tec-005', 'SECU');
INSERT INTO technicien_competence VALUES ('tec-006', 'ELEC');

-- Clients
INSERT INTO client VALUES ('cli-001', 'Pharmacie du Wouri', 'DLA-AKW');
INSERT INTO client VALUES ('cli-002', 'Hôtel Bonabéri Plaza', 'DLA-BON');
INSERT INTO client VALUES ('cli-003', 'Lycée technique de Ndokotti', 'DLA-NDO');
INSERT INTO client VALUES ('cli-004', 'Centre médical Nkolbisson', 'YDE-CTR');

-- Comptes de démonstration (mots de passe documentés dans le README)
INSERT INTO compte VALUES ('admin', 'sel01', '62dd9285c98f8929026d06de3a3acde6c55f1d27e01e50f0f6bf3b168ec3903b', 'admin', NULL);
INSERT INTO compte VALUES ('planif', 'sel02', '6909c6029cfb649c58d2b8dc0a7eb69aabf05edaae1524d93068fb1135fea24a', 'planificateur', NULL);
INSERT INTO compte VALUES ('beatrice', 'sel03', '3a05a6bb6af8dc33a4c28a121e9d1de63b82c0e7de8683fe3b98efac35152b33', 'technicien', 'tec-001');
INSERT INTO compte VALUES ('serge', 'sel04', 'c40b2f9e4444836c00809bb8530147a3f1613de1a56b4dd260475fe77db64f57', 'technicien', 'tec-002');
INSERT INTO compte VALUES ('lecteur', 'sel05', '2abca071386055c88743fb1d73a0a58a6a66c94e5283b8e8a860d4d41af575d8', 'lecture', NULL);

-- Interventions
INSERT INTO intervention VALUES ('int-001', 'INT-2026-0001', 'Panne électrique bloc opératoire', NULL, 'cli-001', 'DLA-AKW', 'P1', 'terminee', 'tec-001', '2026-02-02T09:00:00Z', '2026-02-02T11:00:00Z', NULL, '2026-02-02T08:00:00Z', '2026-02-02T11:15:00Z', 1);
INSERT INTO intervention VALUES ('int-002', 'INT-2026-0002', 'Coupure réseau salle serveurs', NULL, 'cli-002', 'DLA-BON', 'P1', 'terminee', 'tec-003', '2026-02-03T14:00:00Z', '2026-02-03T16:00:00Z', NULL, '2026-02-03T07:00:00Z', '2026-02-03T18:30:00Z', 0);
INSERT INTO intervention VALUES ('int-003', 'INT-2026-0003', 'Climatisation en panne', NULL, 'cli-003', 'DLA-NDO', 'P2', 'terminee', 'tec-004', '2026-02-05T10:00:00Z', '2026-02-05T12:00:00Z', NULL, '2026-02-04T16:00:00Z', '2026-02-05T12:20:00Z', 1);
INSERT INTO intervention VALUES ('int-004', 'INT-2026-0004', 'Fuite sanitaire réfectoire', NULL, 'cli-003', 'DLA-NDO', 'P3', 'terminee', 'tec-004', '2026-02-06T08:00:00Z', '2026-02-06T09:30:00Z', NULL, '2026-02-05T09:00:00Z', '2026-02-06T09:45:00Z', 1);
INSERT INTO intervention VALUES ('int-005', 'INT-2026-0005', 'Reprise câblage étage 2', NULL, 'cli-002', 'DLA-BON', 'P2', 'en_cours', 'tec-003', '2026-02-10T09:00:00Z', '2026-02-10T12:00:00Z', NULL, '2026-02-09T15:00:00Z', NULL, NULL);
INSERT INTO intervention VALUES ('int-006', 'INT-2026-0006', 'Contrôle tableau électrique', NULL, 'cli-001', 'DLA-AKW', 'P3', 'planifiee', 'tec-001', '2026-02-12T14:00:00Z', '2026-02-12T16:00:00Z', NULL, '2026-02-10T10:00:00Z', NULL, NULL);
INSERT INTO intervention VALUES ('int-007', 'INT-2026-0007', 'Diagnostic groupe froid', NULL, 'cli-004', 'YDE-CTR', 'P2', 'brouillon', NULL, NULL, NULL, NULL, '2026-02-11T11:00:00Z', NULL, NULL);
INSERT INTO intervention VALUES ('int-008', 'INT-2026-0008', 'Intervention annulée par le client', NULL, 'cli-001', 'DLA-AKW', 'P1', 'annulee', NULL, NULL, NULL, NULL, '2026-02-08T08:00:00Z', '2026-02-08T09:00:00Z', NULL);

-- Compétences requises par intervention
INSERT INTO intervention_competence VALUES ('int-001', 'ELEC');
INSERT INTO intervention_competence VALUES ('int-001', 'SECU');
INSERT INTO intervention_competence VALUES ('int-002', 'RESEAU');
INSERT INTO intervention_competence VALUES ('int-003', 'CLIM');
INSERT INTO intervention_competence VALUES ('int-004', 'PLOMB');
INSERT INTO intervention_competence VALUES ('int-005', 'RESEAU');
INSERT INTO intervention_competence VALUES ('int-006', 'ELEC');
INSERT INTO intervention_competence VALUES ('int-007', 'CLIM');
INSERT INTO intervention_competence VALUES ('int-007', 'ELEC');
INSERT INTO intervention_competence VALUES ('int-008', 'ELEC');

