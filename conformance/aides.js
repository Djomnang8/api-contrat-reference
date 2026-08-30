'use strict';
/**
 * aides.js — Fabriques partagées par les cas de conformance.
 *
 * Chaque cas qui modifie l'état crée ses propres données. Sans cette règle, un
 * cas casse le suivant et l'ordre d'exécution devient une dépendance cachée.
 */

const COMPTES = {
  admin:  ['admin', 'motdepasse-admin'],
  planif: ['planif', 'motdepasse-planif'],
  tech:   ['beatrice', 'motdepasse-tech'],   // rattaché à tec-001
  tech2:  ['serge', 'motdepasse-tech'],      // rattaché à tec-002
  lecteur:['lecteur', 'motdepasse-lecture'],
};

/** Connecte le client principal en planificateur. */
const enPlanificateur = (client) => client.connecter(...COMPTES.planif);

/**
 * Crée une intervention et renvoie son corps.
 * Les valeurs par défaut sont volontairement valides : un cas qui veut tester
 * une erreur surcharge explicitement le champ concerné, ce qui rend son
 * intention lisible.
 */
async function creerIntervention(client, surcharges = {}) {
  const corps = {
    titre: 'Cas de conformance',
    client_id: 'cli-001',
    zone_code: 'DLA-AKW',
    priorite: 'P3',
    competences_requises: ['ELEC'],
    ...surcharges,
  };
  const r = await client.post('/interventions', corps);
  if (r.statut !== 201) {
    throw new Error(`création impossible (${r.statut}) : ${JSON.stringify(r.corps)}`);
  }
  return r.corps;
}

/** Crée une intervention déjà assignée et planifiée, prête à passer en_cours. */
async function creerPlanifiee(client, surcharges = {}) {
  // Créneau lointain et unique par appel : évite tout chevauchement fortuit
  // avec les données de semences ou avec un autre cas.
  const base = Date.UTC(2027, 0, 1) + Math.floor(Math.random() * 9e6) * 1000;
  const debut = new Date(base).toISOString();
  const fin = new Date(base + 2 * 3600 * 1000).toISOString();

  const i = await creerIntervention(client, {
    creneau_debut: debut, creneau_fin: fin, ...surcharges,
  });
  const a = await client.post(`/interventions/${i.id}/assignation`, { technicien_id: 'tec-001' });
  if (a.statut !== 200) {
    throw new Error(`assignation impossible (${a.statut}) : ${JSON.stringify(a.corps)}`);
  }
  const p = await client.post(`/interventions/${i.id}/transition`, { statut: 'planifiee' });
  if (p.statut !== 200) {
    throw new Error(`planification impossible (${p.statut}) : ${JSON.stringify(p.corps)}`);
  }
  return p.corps;
}

module.exports = { COMPTES, enPlanificateur, creerIntervention, creerPlanifiee };
