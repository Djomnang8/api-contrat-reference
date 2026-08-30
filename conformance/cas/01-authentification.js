'use strict';
const { COMPTES } = require('../aides');

module.exports = {
  nom: 'Authentification et jetons',
  regles: [],
  async executer(client, t) {
    const r = await client.post('/auth/jeton', {
      identifiant: COMPTES.planif[0], mot_de_passe: COMPTES.planif[1],
    });
    t.statut(r, 200, 'un compte valide obtient un jeton');
    t.vrai(typeof r.corps.jeton === 'string' && r.corps.jeton.split('.').length === 3,
      'le jeton a la forme entete.corps.signature');
    t.egal(r.corps.type, 'Bearer', 'le type de jeton est Bearer');
    t.egal(r.corps.role, 'planificateur', 'le role est renvoye');
    t.vrai(typeof r.corps.expire_dans === 'number', 'la duree de validite est un nombre');

    const mauvais = await client.post('/auth/jeton', {
      identifiant: COMPTES.planif[0], mot_de_passe: 'mauvais',
    });
    t.probleme(mauvais, 401, 'identifiants_invalides');

    const inconnu = await client.post('/auth/jeton', {
      identifiant: 'fantome', mot_de_passe: 'peu-importe',
    });
    t.probleme(inconnu, 401, 'identifiants_invalides');
    t.egal(inconnu.corps.detail, mauvais.corps.detail,
      'un compte inconnu et un mot de passe faux donnent le meme message : pas d enumeration');

    const incomplet = await client.post('/auth/jeton', { identifiant: 'planif' });
    t.probleme(incomplet, 422, 'validation');

    const sansJeton = await client.get('/interventions', { jeton: null });
    t.probleme(sansJeton, 401, 'jeton_invalide');
    t.vrai(sansJeton.entetes['www-authenticate'] === 'Bearer',
      'un 401 porte l en-tete WWW-Authenticate');

    const bidon = await client.get('/interventions', { jeton: 'pas.un.jeton' });
    t.probleme(bidon, 401, 'jeton_invalide');

    // Signature modifiee : le corps est valide mais la signature ne correspond plus
    const bon = r.corps.jeton.split('.');
    const falsifie = bon[0] + '.' + bon[1] + '.' + 'A'.repeat(bon[2].length);
    const rejete = await client.get('/interventions', { jeton: falsifie });
    t.probleme(rejete, 401, 'jeton_invalide');

    const sante = await client.get('/sante', { jeton: null });
    t.statut(sante, 200, '/sante repond sans authentification');
    t.vrai(['ok', 'degrade'].includes(sante.corps.statut), '/sante renvoie un statut connu');
  },
};
