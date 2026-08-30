'use strict';
/**
 * client.js — Client HTTP minimal pour la suite de conformance.
 *
 * Sans dépendance, et volontairement sans magie : il renvoie toujours
 * { statut, entetes, corps }, y compris sur une erreur. Un client de test qui
 * lève une exception sur un 404 rend impossible de tester les 404.
 */

const http = require('node:http');

class Client {
  /** @param {string} base Ex. 'http://localhost:8081/v1' */
  constructor(base) {
    this.base = base.replace(/\/+$/, '');
    this.jeton = null;
  }

  async requete(methode, chemin, { corps, entetes = {}, jeton } = {}) {
    const url = new URL(this.base + chemin);
    const donnees = corps === undefined ? null : JSON.stringify(corps);
    const jetonUtilise = jeton !== undefined ? jeton : this.jeton;

    const enTetes = { Accept: 'application/json', ...entetes };
    if (donnees) {
      enTetes['Content-Type'] = 'application/json';
      enTetes['Content-Length'] = Buffer.byteLength(donnees);
    }
    if (jetonUtilise) enTetes.Authorization = 'Bearer ' + jetonUtilise;

    return new Promise((resoudre, rejeter) => {
      const req = http.request({
        hostname: url.hostname, port: url.port, path: url.pathname + url.search,
        method: methode, headers: enTetes,
      }, (rep) => {
        let brut = '';
        rep.on('data', (c) => { brut += c; });
        rep.on('end', () => {
          let analyse = null;
          try { analyse = brut ? JSON.parse(brut) : null; } catch { analyse = { _brut: brut }; }
          resoudre({ statut: rep.statusCode, entetes: rep.headers, corps: analyse });
        });
      });
      req.on('error', rejeter);
      req.setTimeout(10000, () => { req.destroy(new Error('délai dépassé')); });
      if (donnees) req.write(donnees);
      req.end();
    });
  }

  get(c, o)    { return this.requete('GET', c, o); }
  post(c, corps, o)  { return this.requete('POST', c, { corps, ...o }); }
  patch(c, corps, o) { return this.requete('PATCH', c, { corps, ...o }); }

  /** Authentifie le client et mémorise le jeton pour les appels suivants. */
  async connecter(identifiant, motDePasse) {
    const r = await this.post('/auth/jeton', { identifiant, mot_de_passe: motDePasse });
    if (r.statut !== 200) throw new Error(`connexion impossible pour ${identifiant} : ${r.statut}`);
    this.jeton = r.corps.jeton;
    return r.corps;
  }

  /** Un client indépendant, connecté sous une autre identité. */
  async sousIdentite(identifiant, motDePasse) {
    const c = new Client(this.base);
    await c.connecter(identifiant, motDePasse);
    return c;
  }
}

module.exports = { Client };
