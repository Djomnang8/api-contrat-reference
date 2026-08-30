'use strict';
const { enPlanificateur, creerIntervention } = require('../aides');

module.exports = {
  nom: 'Interventions : creation et validation',
  regles: ['R-08'],
  async executer(client, t) {
    await enPlanificateur(client);

    const cree = await creerIntervention(client, { titre: 'Remplacement disjoncteur' });
    t.vrai(/^int-/.test(cree.id), 'l identifiant est prefixe');
    t.vrai(/^INT-\d{4}-\d{4}$/.test(cree.reference), 'la reference suit le format INT-AAAA-NNNN');
    t.egal(cree.statut, 'brouillon', 'une intervention nait en brouillon');
    t.egal(cree.technicien_id, null, 'aucun technicien a la creation');
    t.egal(cree.sla_respecte, null, 'le respect du delai n est pas encore calcule');
    t.egal(cree.competences_requises, ['ELEC'], 'les competences requises sont conservees');

    const lu = await client.get('/interventions/' + cree.id);
    t.statut(lu, 200, 'l intervention est relisible');
    t.egal(lu.corps.id, cree.id, 'le meme identifiant est renvoye');

    // Champs obligatoires
    const sansTitre = await client.post('/interventions', {
      client_id: 'cli-001', zone_code: 'DLA-AKW', priorite: 'P3', competences_requises: ['ELEC'],
    });
    t.probleme(sansTitre, 422, 'validation');
    t.vrai(Array.isArray(sansTitre.corps.erreurs) && sansTitre.corps.erreurs.some(e => e.champ === 'titre'),
      'l erreur designe le champ fautif');

    const prioriteInvalide = await creerRefusee(client, { priorite: 'P9' });
    t.probleme(prioriteInvalide, 422, 'validation');

    const clientInconnu = await creerRefusee(client, { client_id: 'cli-999' });
    t.probleme(clientInconnu, 422, 'validation');

    const zoneInconnue = await creerRefusee(client, { zone_code: 'ZZZ' });
    t.probleme(zoneInconnue, 422, 'validation');

    const competenceInconnue = await creerRefusee(client, { competences_requises: ['MAGIE'] });
    t.probleme(competenceInconnue, 422, 'validation');

    const sansCompetence = await creerRefusee(client, { competences_requises: [] });
    t.probleme(sansCompetence, 422, 'validation');

    // R-08 : coherence du creneau
    const finAvantDebut = await creerRefusee(client, {
      creneau_debut: '2027-03-01T12:00:00Z', creneau_fin: '2027-03-01T10:00:00Z',
    });
    t.probleme(finAvantDebut, 422, 'creneau_invalide', 'R-08');

    const tropLong = await creerRefusee(client, {
      creneau_debut: '2027-03-01T06:00:00Z', creneau_fin: '2027-03-01T20:00:00Z',
    });
    t.probleme(tropLong, 422, 'creneau_invalide', 'R-08');

    const moitie = await creerRefusee(client, { creneau_debut: '2027-03-01T06:00:00Z' });
    t.probleme(moitie, 422, 'creneau_invalide', 'R-08');

    const douzeHeures = await client.post('/interventions', {
      titre: 'Duree limite acceptee', client_id: 'cli-001', zone_code: 'DLA-AKW',
      priorite: 'P3', competences_requises: ['ELEC'],
      creneau_debut: '2027-03-02T06:00:00Z', creneau_fin: '2027-03-02T18:00:00Z',
    });
    t.statut(douzeHeures, 201, 'exactement 12 heures est accepte : la borne est inclusive');

    // Modification
    const modif = await client.patch('/interventions/' + cree.id, { priorite: 'P1' });
    t.statut(modif, 200, 'la modification aboutit');
    t.egal(modif.corps.priorite, 'P1', 'la priorite est mise a jour');

    const vide = await client.patch('/interventions/' + cree.id, {});
    t.probleme(vide, 422, 'validation');

    const absente = await client.get('/interventions/int-inexistante');
    t.probleme(absente, 404, 'intervention_introuvable');
  },
};

async function creerRefusee(client, surcharges) {
  return client.post('/interventions', {
    titre: 'Cas invalide', client_id: 'cli-001', zone_code: 'DLA-AKW',
    priorite: 'P3', competences_requises: ['ELEC'], ...surcharges,
  });
}
