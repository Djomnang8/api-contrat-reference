'use strict';
const { enPlanificateur } = require('../aides');

module.exports = {
  nom: 'Contrat HTTP : pagination, erreurs, idempotence',
  regles: [],
  async executer(client, t) {
    await enPlanificateur(client);

    /* ---- Enveloppe de pagination ------------------------------------------ */
    const p1 = await client.get('/interventions?page=1&taille=2');
    t.statut(p1, 200, 'la liste paginée répond');
    t.vrai(Array.isArray(p1.corps.donnees), 'les données forment un tableau');
    t.vrai(p1.corps.donnees.length <= 2, 'la taille de page est respectée');
    for (const champ of ['page', 'taille', 'total', 'pages']) {
      t.vrai(p1.corps.pagination[champ] !== undefined,
        `la pagination expose le champ « ${champ} »`);
    }
    t.egal(p1.corps.pagination.page, 1, 'le numéro de page est repris');
    t.egal(p1.corps.pagination.taille, 2, 'la taille de page est reprise');
    t.egal(p1.corps.pagination.pages,
      Math.max(1, Math.ceil(p1.corps.pagination.total / 2)),
      'le nombre de pages est cohérent avec le total');

    const p2 = await client.get('/interventions?page=2&taille=2');
    t.statut(p2, 200, 'la deuxième page répond');
    if (p1.corps.donnees.length && p2.corps.donnees.length) {
      t.vrai(p1.corps.donnees[0].id !== p2.corps.donnees[0].id,
        'deux pages successives ne renvoient pas les mêmes éléments');
    }

    // Bornes : une taille absurde est ramenée dans l'intervalle, pas rejetée
    const bornes = await client.get('/interventions?page=0&taille=9999');
    t.statut(bornes, 200, 'des paramètres hors bornes sont normalisés');
    t.egal(bornes.corps.pagination.page, 1, 'page 0 devient page 1');
    t.egal(bornes.corps.pagination.taille, 100, 'la taille est plafonnée à 100');

    /* ---- Filtres ----------------------------------------------------------- */
    const parStatut = await client.get('/interventions?statut=terminee');
    t.statut(parStatut, 200, 'le filtre par statut répond');
    t.vrai(parStatut.corps.donnees.every((i) => i.statut === 'terminee'),
      'toutes les interventions renvoyées ont le statut demandé');

    const parPriorite = await client.get('/interventions?priorite=P1');
    t.vrai(parPriorite.corps.donnees.every((i) => i.priorite === 'P1'),
      'le filtre par priorité est effectif');

    const filtreInvalide = await client.get('/interventions?statut=inexistant');
    t.probleme(filtreInvalide, 422, 'filtre_invalide');

    const triInvalide = await client.get('/interventions?tri=n_importe_quoi');
    t.probleme(triInvalide, 422, 'tri_invalide');

    const triDecroissant = await client.get('/interventions?tri=-reference&taille=100');
    t.statut(triDecroissant, 200, 'le tri décroissant est accepté');
    const refs = triDecroissant.corps.donnees.map((i) => i.reference);
    t.egal(refs, [...refs].sort().reverse(), 'les références sont bien triées décroissant');

    /* ---- Format des erreurs, RFC 9457 -------------------------------------- */
    const absente = await client.get('/interventions/int-nexiste-pas');
    t.probleme(absente, 404, 'intervention_introuvable');
    t.vrai(String(absente.entetes['content-type'] || '').includes('application/problem+json'),
      'une erreur porte le type application/problem+json');
    t.egal(absente.corps.status, 404, 'le champ status répète le code HTTP');

    const routeInconnue = await client.get('/ceci-nexiste-pas');
    t.probleme(routeInconnue, 404, 'route_introuvable');

    const mauvaiseMethode = await client.requete('PATCH', '/interventions');
    t.probleme(mauvaiseMethode, 405, 'methode_non_autorisee');
    t.vrai(typeof mauvaiseMethode.entetes.allow === 'string' && mauvaiseMethode.entetes.allow.length > 0,
      'un 405 annonce les méthodes acceptées dans l en-tête Allow');

    const jsonCasse = await client.requete('POST', '/interventions', {
      entetes: { 'Content-Type': 'application/json' },
    });
    t.vrai([400, 422].includes(jsonCasse.statut),
      'un corps vide sur un POST qui en exige un est refusé proprement');

    /* ---- Idempotence -------------------------------------------------------- */
    const cle = 'conformance-' + Math.random().toString(36).slice(2);
    const corps = {
      titre: 'Création idempotente', client_id: 'cli-001', zone_code: 'DLA-AKW',
      priorite: 'P3', competences_requises: ['ELEC'],
    };

    const premier = await client.post('/interventions', corps, {
      entetes: { 'Idempotency-Key': cle },
    });
    t.statut(premier, 201, 'la première requête crée la ressource');

    const rejoue = await client.post('/interventions', corps, {
      entetes: { 'Idempotency-Key': cle },
    });
    t.statut(rejoue, 201, 'le rejeu renvoie le même statut');
    t.egal(rejoue.corps.id, premier.corps.id,
      'le rejeu renvoie la ressource d origine, il n en crée pas une seconde');
    t.egal(rejoue.entetes['idempotency-replayed'], 'true',
      'le rejeu est signalé par un en-tête dédié');

    // La même clé sur une autre route doit être refusée
    const detournee = await client.post('/interventions/int-001/assignation',
      { technicien_id: 'tec-001' }, { entetes: { 'Idempotency-Key': cle } });
    t.probleme(detournee, 409, 'cle_idempotence_reutilisee');

    /* ---- Référentiel --------------------------------------------------------- */
    const zones = await client.get('/zones');
    t.statut(zones, 200, 'les zones répondent');
    t.vrai(zones.corps.donnees.length >= 4, 'le référentiel des zones est peuplé');
    t.vrai(zones.corps.donnees.every((z) => z.code && z.libelle),
      'chaque zone porte un code et un libellé');

    const competences = await client.get('/competences');
    t.statut(competences, 200, 'les compétences répondent');
    t.vrai(competences.corps.donnees.length >= 5, 'le référentiel des compétences est peuplé');

    /* ---- Techniciens ---------------------------------------------------------- */
    const techniciens = await client.get('/techniciens?taille=100');
    t.statut(techniciens, 200, 'les techniciens répondent');
    t.vrai(techniciens.corps.donnees.every((x) => Array.isArray(x.competences)),
      'chaque technicien expose ses compétences');
    t.vrai(techniciens.corps.donnees.every((x) => typeof x.itinerant === 'boolean'),
      'itinerant est un booléen, pas un entier SQLite');
    t.vrai(techniciens.corps.donnees.every((x) => typeof x.actif === 'boolean'),
      'actif est un booléen, pas un entier SQLite');

    const parCompetence = await client.get('/techniciens?competence=CLIM&taille=100');
    t.vrai(parCompetence.corps.donnees.every((x) => x.competences.includes('CLIM')),
      'le filtre par compétence est effectif');

    const unTechnicien = await client.get('/techniciens/tec-001');
    t.statut(unTechnicien, 200, 'un technicien est lisible par identifiant');
    t.egal(unTechnicien.corps.id, 'tec-001', 'le bon technicien est renvoyé');

    const technicienAbsent = await client.get('/techniciens/tec-inexistant');
    t.probleme(technicienAbsent, 404, 'technicien_introuvable');
  },
};
