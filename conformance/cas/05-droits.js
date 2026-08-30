'use strict';
const { COMPTES, enPlanificateur, creerIntervention, creerPlanifiee } = require('../aides');

module.exports = {
  nom: 'Droits par rôle',
  regles: ['R-09'],
  async executer(client, t) {
    await enPlanificateur(client);

    const lecteur = await client.sousIdentite(...COMPTES.lecteur);
    const technicien = await client.sousIdentite(...COMPTES.tech);   // tec-001
    const technicien2 = await client.sousIdentite(...COMPTES.tech2); // tec-002
    const admin = await client.sousIdentite(...COMPTES.admin);

    /* ---- Lecture : tout le monde ------------------------------------------ */
    for (const [nom, c] of [['lecteur', lecteur], ['technicien', technicien], ['admin', admin]]) {
      const r = await c.get('/interventions');
      t.statut(r, 200, `le rôle ${nom} peut lire les interventions`);
    }

    /* ---- Création : admin et planificateur seulement ---------------------- */
    const corpsValide = {
      titre: 'Tentative selon le rôle', client_id: 'cli-001', zone_code: 'DLA-AKW',
      priorite: 'P3', competences_requises: ['ELEC'],
    };
    const parLecteur = await lecteur.post('/interventions', corpsValide);
    t.probleme(parLecteur, 403, 'droits_insuffisants');

    const parTechnicien = await technicien.post('/interventions', corpsValide);
    t.probleme(parTechnicien, 403, 'droits_insuffisants');

    const parAdmin = await admin.post('/interventions', corpsValide);
    t.statut(parAdmin, 201, 'un admin peut créer une intervention');

    /* ---- Assignation : admin et planificateur seulement ------------------- */
    const cible = await creerIntervention(client);
    const assignParLecteur = await lecteur.post(`/interventions/${cible.id}/assignation`,
      { technicien_id: 'tec-001' });
    t.probleme(assignParLecteur, 403, 'droits_insuffisants');

    const assignParTechnicien = await technicien.post(`/interventions/${cible.id}/assignation`,
      { technicien_id: 'tec-001' });
    t.probleme(assignParTechnicien, 403, 'droits_insuffisants');

    /* ---- Transition : le lecteur n en fait aucune ------------------------- */
    const transParLecteur = await lecteur.post(`/interventions/${cible.id}/transition`,
      { statut: 'annulee', motif: 'essai' });
    t.probleme(transParLecteur, 403, 'droits_insuffisants');

    /* ---- R-09 : le technicien agit sur SES interventions ------------------ */
    const sienne = await creerPlanifiee(client); // assignée à tec-001
    const parLeBon = await technicien.post(`/interventions/${sienne.id}/transition`,
      { statut: 'en_cours' });
    t.statut(parLeBon, 200, 'un technicien démarre une intervention qui lui est assignée');

    const parUnAutre = await technicien2.post(`/interventions/${sienne.id}/transition`,
      { statut: 'terminee' });
    t.probleme(parUnAutre, 403, 'droits_insuffisants', 'R-09');
    t.vrai(/assignée/.test(parUnAutre.corps.detail || ''),
      'le message explique que l intervention appartient à un autre technicien');

    /* ---- R-09 : un technicien n annule jamais ----------------------------- */
    const annulParTechnicien = await technicien.post(`/interventions/${sienne.id}/transition`,
      { statut: 'annulee', motif: 'je préfère ne pas y aller' });
    t.probleme(annulParTechnicien, 403, 'droits_insuffisants', 'R-09');
    t.vrai(/planification/.test(annulParTechnicien.corps.detail || ''),
      'le message rappelle que l annulation est une décision de planification');

    // …mais il peut terminer la sienne
    const termineeParLeBon = await technicien.post(`/interventions/${sienne.id}/transition`,
      { statut: 'terminee' });
    t.statut(termineeParLeBon, 200, 'un technicien termine son intervention');

    /* ---- Modification : le technicien ne modifie pas le fond -------------- */
    const autre = await creerIntervention(client);
    const modifParTechnicien = await technicien.patch(`/interventions/${autre.id}`,
      { titre: 'Titre change par le technicien' });
    t.probleme(modifParTechnicien, 403, 'droits_insuffisants');
  },
};
