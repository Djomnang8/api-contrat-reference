#!/usr/bin/env node
'use strict';
/**
 * serveur.js — Implémentation Node de l'API de planification d'interventions.
 *
 * Aucune dépendance : node:http, node:sqlite, node:crypto.
 * Démarrage :  node --experimental-sqlite impl-node/serveur.js
 * Options   :  PORT=8081  BDD=:memory:  SECRET=...
 *
 * Le drapeau --experimental-sqlite est requis jusqu'à Node 23 ; le script
 * demarrer.js le pose automatiquement.
 */

const http = require('node:http');
const crypto = require('node:crypto');

const H = require('./src/http');
const J = require('./src/jeton');
const D = require('./src/bdd');
const routes = require('./src/routes');

const PORT = parseInt(process.env.PORT || '8081', 10);
// On n'ecoute que la boucle locale par defaut : un serveur de developpement
// qui ecoute sur toutes les interfaces expose la base a tout le reseau.
const HOTE = process.env.HOTE || '127.0.0.1';
const CHEMIN_BDD = process.env.BDD || ':memory:';
// En l'absence de secret fourni, on en tire un au hasard : un secret par défaut
// codé en dur est la faille la plus banale et la plus exploitée.
const SECRET = process.env.SECRET || crypto.randomBytes(32).toString('hex');

const db = D.ouvrir(CHEMIN_BDD);

/* --------------------------------------------------------------- Routage -- */

/** [méthode, motif, gestionnaire, authRequise] */
const TABLE = [
  ['GET',   /^\/v1\/sante$/,                                   routes.sante,            false],
  ['POST',  /^\/v1\/auth\/jeton$/,                             routes.obtenirJeton,     false],
  ['GET',   /^\/v1\/zones$/,                                   routes.listerZones,      true],
  ['GET',   /^\/v1\/competences$/,                             routes.listerCompetences, true],
  ['GET',   /^\/v1\/techniciens$/,                             routes.listerTechniciens, true],
  ['GET',   /^\/v1\/techniciens\/([^/]+)$/,                    routes.lireTechnicien,   true],
  ['GET',   /^\/v1\/interventions$/,                           routes.listerInterventions, true],
  ['POST',  /^\/v1\/interventions$/,                           routes.creerIntervention, true],
  ['GET',   /^\/v1\/interventions\/([^/]+)$/,                  routes.lireIntervention, true],
  ['PATCH', /^\/v1\/interventions\/([^/]+)$/,                  routes.modifierIntervention, true],
  ['POST',  /^\/v1\/interventions\/([^/]+)\/assignation$/,     routes.assigner,         true],
  ['GET',   /^\/v1\/interventions\/([^/]+)\/candidats$/,       routes.listerCandidats,  true],
  ['POST',  /^\/v1\/interventions\/([^/]+)\/transition$/,      routes.changerEtat,      true],
  ['GET',   /^\/v1\/interventions\/([^/]+)\/journal$/,         routes.lireJournalIntervention, true],
  ['GET',   /^\/v1\/statistiques\/sla$/,                       routes.statistiquesSla,  true],
];

/* ------------------------------------------------------ Limitation de débit */

/* Fenêtre glissante en mémoire. Suffisant pour un service à une instance ;
   au-delà il faudrait un stockage partagé, ce qui sort du périmètre démontré. */
const FENETRE_MS = 60_000;
const MAX_REQUETES = 300;
const compteurs = new Map();

function debitDepasse(cle) {
  const maintenant = Date.now();
  const liste = (compteurs.get(cle) || []).filter((t) => maintenant - t < FENETRE_MS);
  liste.push(maintenant);
  compteurs.set(cle, liste);
  return liste.length > MAX_REQUETES;
}
// Purge périodique : sans elle, la Map grossit indéfiniment.
setInterval(() => {
  const maintenant = Date.now();
  for (const [cle, liste] of compteurs) {
    const restants = liste.filter((t) => maintenant - t < FENETRE_MS);
    if (restants.length) compteurs.set(cle, restants); else compteurs.delete(cle);
  }
}, FENETRE_MS).unref();

/* ------------------------------------------------------------- Journal ---- */

const journaliser = (req, statut, debutNs) => {
  const ms = Number(process.hrtime.bigint() - debutNs) / 1e6;
  // Format structuré : exploitable par un collecteur sans expression régulière.
  process.stdout.write(JSON.stringify({
    horodatage: new Date().toISOString(),
    methode: req.method, chemin: req.url, statut,
    duree_ms: Math.round(ms * 100) / 100,
  }) + '\n');
};

/* ------------------------------------------------------------- Serveur ---- */

const serveur = http.createServer(async (req, rep) => {
  const debut = process.hrtime.bigint();
  let statutFinal = 500;

  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const chemin = url.pathname.replace(/\/+$/, '') || '/';

    const cleDebit = req.socket.remoteAddress || 'inconnu';
    if (debitDepasse(cleDebit)) {
      statutFinal = 429;
      H.probleme(rep, 429, 'debit_depasse', `maximum ${MAX_REQUETES} requêtes par minute`);
      return;
    }

    const candidates = TABLE.filter(([, motif]) => motif.test(chemin));
    if (candidates.length === 0) {
      statutFinal = 404;
      H.probleme(rep, 404, 'route_introuvable', `${req.method} ${chemin} n'existe pas`);
      return;
    }
    const route = candidates.find(([methode]) => methode === req.method);
    if (!route) {
      statutFinal = 405;
      rep.setHeader('Allow', candidates.map(([m]) => m).join(', '));
      H.probleme(rep, 405, 'methode_non_autorisee',
        `${req.method} non supporté ; méthodes acceptées : ${candidates.map(([m]) => m).join(', ')}`);
      return;
    }

    const [, motif, gestionnaire, authRequise] = route;
    const params = { id: (chemin.match(motif) || [])[1] };

    let acteur = null;
    if (authRequise) {
      const entete = req.headers.authorization || '';
      const jeton = entete.startsWith('Bearer ') ? entete.slice(7) : null;
      acteur = jeton ? J.verifier(jeton, SECRET) : null;
      if (!acteur) {
        statutFinal = 401;
        rep.setHeader('WWW-Authenticate', 'Bearer');
        H.probleme(rep, 401, 'jeton_invalide', 'jeton absent, invalide ou expiré');
        return;
      }
    }

    let corps = {};
    if (['POST', 'PATCH', 'PUT'].includes(req.method)) {
      const lu = await H.lireCorps(req);
      if (!lu.ok) {
        statutFinal = 400;
        H.probleme(rep, 400, lu.erreur, 'corps de requête illisible');
        return;
      }
      corps = lu.valeur;
    }

    /* Idempotence : rejouer un POST avec la même clé renvoie la réponse
       d'origine. Le contexte d'usage est le terrain, avec un réseau qui coupe
       au mauvais moment ; sans ça, on crée des interventions en double. */
    const cleIdem = req.headers['idempotency-key'];
    if (cleIdem && req.method === 'POST') {
      const connue = db.prepare('SELECT * FROM idempotence WHERE cle = ?').get(cleIdem);
      if (connue) {
        if (connue.methode !== req.method || connue.chemin !== chemin) {
          statutFinal = 409;
          H.probleme(rep, 409, 'cle_idempotence_reutilisee',
            'cette clé a déjà servi pour une autre requête');
          return;
        }
        statutFinal = connue.statut;
        rep.writeHead(connue.statut, {
          'Content-Type': 'application/json; charset=utf-8',
          'Idempotency-Replayed': 'true',
        });
        rep.end(connue.corps);
        return;
      }
    }

    const resultat = gestionnaire({ db, req, rep, params, requete: url.searchParams, corps, acteur, secret: SECRET });
    statutFinal = (resultat && resultat.statut) || rep.statusCode;

    if (cleIdem && req.method === 'POST' && resultat && resultat.statut < 400) {
      db.prepare('INSERT INTO idempotence VALUES (?, ?, ?, ?, ?, ?)')
        .run(cleIdem, req.method, chemin, resultat.statut, resultat.corps, new Date().toISOString());
    }
  } catch (err) {
    statutFinal = 500;
    // Le détail technique va dans le journal, jamais dans la réponse : un
    // message d'erreur bavard est une aide au reconnaissance pour un attaquant.
    process.stderr.write(JSON.stringify({
      horodatage: new Date().toISOString(), niveau: 'erreur',
      message: err.message, pile: err.stack,
    }) + '\n');
    if (!rep.headersSent) H.probleme(rep, 500, 'erreur_interne', 'une erreur inattendue est survenue');
  } finally {
    journaliser(req, statutFinal, debut);
  }
});

serveur.listen(PORT, HOTE, () => {
  process.stdout.write(JSON.stringify({
    horodatage: new Date().toISOString(),
    message: 'demarrage', implementation: 'node', version: routes.VERSION,
    hote: HOTE, port: PORT, base: CHEMIN_BDD,
  }) + '\n');
});

const arreter = () => { serveur.close(() => { try { db.close(); } catch {} process.exit(0); }); };
process.on('SIGTERM', arreter);
process.on('SIGINT', arreter);

module.exports = { serveur, db, SECRET };
