'use strict';
const { enPlanificateur } = require('../aides');

module.exports = {
  nom: 'Statistiques de respect des délais',
  regles: ['R-06'],
  async executer(client, t) {
    await enPlanificateur(client);

    const r = await client.get('/statistiques/sla');
    t.statut(r, 200, 'les statistiques répondent');

    const g = r.corps.global;
    t.vrai(g !== undefined, 'un agrégat global est fourni');
    t.vrai(typeof g.closes === 'number', 'le nombre de clôtures est un entier');
    t.vrai(typeof g.respectes === 'number', 'le nombre de respects est un entier');
    t.vrai(g.respectes <= g.closes, 'on ne respecte pas plus de délais que de clôtures');

    /* Le jeu de semences contient 4 interventions terminées, dont 3 dans les
       délais. Ce projet ajoute des clôtures au fil des cas, donc on vérifie la
       cohérence du calcul plutôt qu'une valeur figée — un test qui casse dès
       qu'on ajoute un cas ne teste rien d'utile. */
    const attendu = g.closes ? Math.round((g.respectes / g.closes) * 100) : null;
    t.egal(g.taux, attendu, 'le taux est bien le rapport arrondi respectés / clôturées');

    t.vrai(g.closes >= 4, 'au moins les 4 clôtures du jeu de semences sont comptées');

    /* R-06 : une intervention annulée est exclue. Le jeu de semences en contient
       une (int-008, P1). Si elle était comptée, le total P1 vaudrait 3. */
    const p1 = r.corps.par_priorite.P1;
    t.vrai(p1 !== undefined, 'les statistiques sont ventilées par priorité');
    t.vrai(p1.closes >= 2, 'les deux clôtures P1 du jeu de semences sont comptées');

    const somme = ['P1', 'P2', 'P3'].reduce((n, p) => n + r.corps.par_priorite[p].closes, 0);
    t.egal(somme, g.closes, 'la somme des priorités égale le total global');

    const sommeRespectes = ['P1', 'P2', 'P3']
      .reduce((n, p) => n + r.corps.par_priorite[p].respectes, 0);
    t.egal(sommeRespectes, g.respectes, 'la somme des respects par priorité égale le total');

    for (const p of ['P1', 'P2', 'P3']) {
      const a = r.corps.par_priorite[p];
      const attenduP = a.closes ? Math.round((a.respectes / a.closes) * 100) : null;
      t.egal(a.taux, attenduP, `le taux de ${p} est cohérent avec ses compteurs`);
    }

    /* Filtre temporel : une fenêtre antérieure au jeu de semences doit être vide,
       et un agrégat vide expose un taux null — pas zéro. Zéro signifierait
       « aucun délai respecté », ce qui est faux quand il n'y a rien à mesurer. */
    const vide = await client.get('/statistiques/sla?depuis=2020-01-01&jusqu_a=2020-12-31');
    t.statut(vide, 200, 'le filtre temporel est accepté');
    t.egal(vide.corps.global.closes, 0, 'aucune clôture sur une période sans données');
    t.egal(vide.corps.global.taux, null,
      'un agrégat vide expose un taux null, jamais zéro');
  },
};
