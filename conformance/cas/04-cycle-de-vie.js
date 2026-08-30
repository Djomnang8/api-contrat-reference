'use strict';
const { enPlanificateur, creerIntervention, creerPlanifiee } = require('../aides');

module.exports = {
  nom: 'Cycle de vie : transitions et clôture',
  regles: ['R-03', 'R-04', 'R-05', 'R-06'],
  async executer(client, t) {
    await enPlanificateur(client);

    /* ---- R-03 : transitions autorisées ------------------------------------ */
    const brouillon = await creerIntervention(client);
    const saut = await client.post(`/interventions/${brouillon.id}/transition`,
      { statut: 'terminee' });
    t.probleme(saut, 409, 'transition_invalide', 'R-03');
    t.egal(saut.corps.statut_actuel, 'brouillon', 'l état actuel est rappelé');
    t.egal(saut.corps.transitions_possibles, ['planifiee', 'annulee'],
      'les transitions possibles sont énumérées');

    const enCoursDirect = await client.post(`/interventions/${brouillon.id}/transition`,
      { statut: 'en_cours' });
    t.probleme(enCoursDirect, 409, 'transition_invalide', 'R-03');

    /* ---- R-04 : planification incomplète ---------------------------------- */
    const incomplete = await client.post(`/interventions/${brouillon.id}/transition`,
      { statut: 'planifiee' });
    t.probleme(incomplete, 409, 'planification_incomplete', 'R-04');
    t.vrai(Array.isArray(incomplete.corps.manquants) && incomplete.corps.manquants.length === 3,
      'les trois éléments manquants sont listés');

    // Avec un créneau mais sans technicien : toujours incomplet
    await client.patch(`/interventions/${brouillon.id}`, {
      creneau_debut: '2027-06-01T09:00:00Z', creneau_fin: '2027-06-01T11:00:00Z',
    });
    const sansTechnicien = await client.post(`/interventions/${brouillon.id}/transition`,
      { statut: 'planifiee' });
    t.probleme(sansTechnicien, 409, 'planification_incomplete', 'R-04');
    t.egal(sansTechnicien.corps.manquants, ['technicien_id'],
      'seul le technicien manque désormais');

    /* ---- Parcours nominal complet ----------------------------------------- */
    const planifiee = await creerPlanifiee(client);
    t.egal(planifiee.statut, 'planifiee', 'le passage à planifiee aboutit');

    const enCours = await client.post(`/interventions/${planifiee.id}/transition`,
      { statut: 'en_cours' });
    t.statut(enCours, 200, 'planifiee vers en_cours');
    t.egal(enCours.corps.statut, 'en_cours', 'le statut est à jour');

    const terminee = await client.post(`/interventions/${planifiee.id}/transition`,
      { statut: 'terminee' });
    t.statut(terminee, 200, 'en_cours vers terminee');
    t.vrai(terminee.corps.close_le !== null, 'la date de clôture est renseignée');
    // R-06 : le respect du délai est figé à la clôture — ici immédiate, donc respecté
    t.egal(terminee.corps.sla_respecte, true,
      'le respect du délai est calculé et figé à la clôture');

    /* ---- R-05 : immuabilité après clôture --------------------------------- */
    const apres = await client.post(`/interventions/${planifiee.id}/transition`,
      { statut: 'en_cours' });
    t.probleme(apres, 409, 'intervention_close', 'R-05');

    const modifClose = await client.patch(`/interventions/${planifiee.id}`, { titre: 'Nouveau titre' });
    t.probleme(modifClose, 409, 'intervention_close', 'R-05');

    const assignClose = await client.post(`/interventions/${planifiee.id}/assignation`,
      { technicien_id: 'tec-001' });
    t.probleme(assignClose, 409, 'intervention_close', 'R-05');

    /* ---- Annulation -------------------------------------------------------- */
    const aAnnuler = await creerIntervention(client);
    const sansMotif = await client.post(`/interventions/${aAnnuler.id}/transition`,
      { statut: 'annulee' });
    t.probleme(sansMotif, 409, 'motif_requis');

    const motifVide = await client.post(`/interventions/${aAnnuler.id}/transition`,
      { statut: 'annulee', motif: '   ' });
    t.probleme(motifVide, 409, 'motif_requis');

    const annulee = await client.post(`/interventions/${aAnnuler.id}/transition`,
      { statut: 'annulee', motif: 'Client absent' });
    t.statut(annulee, 200, 'l annulation avec motif aboutit');
    t.egal(annulee.corps.statut, 'annulee', 'le statut est annulee');
    t.egal(annulee.corps.motif_annulation, 'Client absent', 'le motif est conservé');
    t.egal(annulee.corps.sla_respecte, null,
      'une intervention annulée n a pas de respect de délai : elle n a pas été traitée');

    /* ---- Journal ------------------------------------------------------------ */
    const journal = await client.get(`/interventions/${planifiee.id}/journal`);
    t.statut(journal, 200, 'le journal répond');
    t.vrai(journal.corps.donnees.length >= 4,
      'le journal trace la création, l assignation et les transitions');
    t.vrai(journal.corps.donnees.every((e) => e.horodatage && e.acteur && e.action),
      'chaque entrée porte un horodatage, un acteur et une action');

    const journalInconnu = await client.get('/interventions/int-fantome/journal');
    t.probleme(journalInconnu, 404, 'intervention_introuvable');

    const statutInconnu = await client.post(`/interventions/${brouillon.id}/transition`,
      { statut: 'zombie' });
    t.probleme(statutInconnu, 422, 'validation');
  },
};
