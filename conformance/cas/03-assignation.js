'use strict';
const { enPlanificateur, creerIntervention } = require('../aides');

module.exports = {
  nom: 'Assignation : compétences, zone, créneau',
  regles: ['R-01', 'R-02', 'R-07'],
  async executer(client, t) {
    await enPlanificateur(client);

    /* ---- R-07 : cohérence de zone, vérifiée AVANT les compétences -------- */
    const yaounde = await creerIntervention(client, {
      zone_code: 'YDE-CTR', client_id: 'cli-004', competences_requises: ['ELEC'],
    });
    const horsZone = await client.post(`/interventions/${yaounde.id}/assignation`,
      { technicien_id: 'tec-001' });
    t.probleme(horsZone, 409, 'zone_incompatible', 'R-07');

    // tec-005 est itinérant : l'exception à R-07 doit s'appliquer
    const itinerant = await client.post(`/interventions/${yaounde.id}/assignation`,
      { technicien_id: 'tec-005' });
    t.statut(itinerant, 200, 'un technicien itinérant intervient hors de sa zone');
    t.egal(itinerant.corps.technicien_id, 'tec-005', 'le technicien est bien assigné');

    /* ---- R-01 : TOUTES les compétences, pas au moins une ----------------- */
    const deuxCompetences = await creerIntervention(client, {
      zone_code: 'DLA-AKW', competences_requises: ['ELEC', 'RESEAU'],
    });
    // tec-002 est en DLA-AKW mais ne possède que RESEAU
    const partielle = await client.post(`/interventions/${deuxCompetences.id}/assignation`,
      { technicien_id: 'tec-002' });
    t.probleme(partielle, 409, 'competences_insuffisantes', 'R-01');
    t.egal(partielle.corps.competences_manquantes, ['ELEC'],
      'la réponse liste précisément les compétences manquantes');

    // tec-001 a ELEC et SECU mais pas RESEAU : refus également
    const autrePartielle = await client.post(`/interventions/${deuxCompetences.id}/assignation`,
      { technicien_id: 'tec-001' });
    t.probleme(autrePartielle, 409, 'competences_insuffisantes', 'R-01');

    /* ---- R-02 : chevauchement de créneau --------------------------------- */
    const debut = '2027-05-10T09:00:00Z';
    const milieu = '2027-05-10T11:00:00Z';
    const fin = '2027-05-10T13:00:00Z';

    const premiere = await creerIntervention(client, {
      creneau_debut: debut, creneau_fin: milieu, competences_requises: ['ELEC'],
    });
    const a1 = await client.post(`/interventions/${premiere.id}/assignation`,
      { technicien_id: 'tec-001' });
    t.statut(a1, 200, 'la première assignation passe');

    const chevauchante = await creerIntervention(client, {
      creneau_debut: '2027-05-10T10:00:00Z', creneau_fin: fin, competences_requises: ['ELEC'],
    });
    const conflit = await client.post(`/interventions/${chevauchante.id}/assignation`,
      { technicien_id: 'tec-001' });
    t.probleme(conflit, 409, 'chevauchement_creneau', 'R-02');
    t.egal(conflit.corps.intervention_en_conflit, premiere.id,
      'la réponse désigne précisément l intervention en conflit');

    // Bornes semi-ouvertes : commencer quand l'autre finit ne chevauche pas
    const accolee = await creerIntervention(client, {
      creneau_debut: milieu, creneau_fin: fin, competences_requises: ['ELEC'],
    });
    const okAccolee = await client.post(`/interventions/${accolee.id}/assignation`,
      { technicien_id: 'tec-001' });
    t.statut(okAccolee, 200,
      'un créneau qui commence à la fin du précédent ne chevauche pas : bornes semi-ouvertes');

    /* ---- Technicien inactif ---------------------------------------------- */
    const pourInactif = await creerIntervention(client, { competences_requises: ['ELEC'] });
    const inactif = await client.post(`/interventions/${pourInactif.id}/assignation`,
      { technicien_id: 'tec-006' });
    t.probleme(inactif, 409, 'technicien_inactif', 'R-07');

    /* ---- Candidats -------------------------------------------------------- */
    const candidats = await client.get(`/interventions/${deuxCompetences.id}/candidats`);
    t.statut(candidats, 200, 'la liste des candidats répond');
    t.vrai(Array.isArray(candidats.corps.donnees), 'les candidats éligibles forment un tableau');
    t.vrai(Array.isArray(candidats.corps.ecartes), 'les écartés forment un tableau');
    t.vrai(candidats.corps.donnees.every(
      (x) => x.competences.includes('ELEC') && x.competences.includes('RESEAU')),
      'tout candidat éligible possède les deux compétences requises');
    t.vrai(candidats.corps.ecartes.every((e) => /^R-\d\d$/.test(e.regle)),
      'chaque exclusion cite la règle qui la motive');
    t.vrai(!candidats.corps.donnees.some((x) => x.id === 'tec-006'),
      'un technicien inactif n est jamais proposé');

    /* ---- Erreurs de référence --------------------------------------------- */
    const technicienInconnu = await client.post(`/interventions/${pourInactif.id}/assignation`,
      { technicien_id: 'tec-999' });
    t.probleme(technicienInconnu, 404, 'technicien_introuvable');

    const sansCorps = await client.post(`/interventions/${pourInactif.id}/assignation`, {});
    t.probleme(sansCorps, 422, 'validation');

    const interventionInconnue = await client.post('/interventions/int-fantome/assignation',
      { technicien_id: 'tec-001' });
    t.probleme(interventionInconnue, 404, 'intervention_introuvable');
  },
};
