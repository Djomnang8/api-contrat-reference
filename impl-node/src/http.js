'use strict';
/**
 * http.js — Helpers de réponse et de lecture de requête.
 *
 * Toutes les erreurs sortent au format Problem Details (RFC 9457) avec un
 * champ `code` stable. Un client doit pouvoir réagir à `competences_insuffisantes`
 * sans analyser un message en français susceptible de changer.
 */

const BASE_TYPE = 'https://github.com/Djomnang8/api-contrat-reference/blob/main/docs/erreurs.md#';

const TITRES = {
  400: 'Requête incorrecte',
  401: 'Authentification requise',
  403: 'Droits insuffisants',
  404: 'Ressource introuvable',
  405: 'Méthode non autorisée',
  409: 'Conflit avec une règle métier',
  422: 'Entité non traitable',
  429: 'Trop de requêtes',
  500: 'Erreur interne',
};

function json(rep, statut, corps, entetes = {}) {
  const texte = JSON.stringify(corps);
  rep.writeHead(statut, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(texte),
    ...entetes,
  });
  rep.end(texte);
  return { statut, corps: texte };
}

/**
 * Réponse d'erreur RFC 9457.
 * @param {string} code   Code stable, ex. 'competences_insuffisantes'
 * @param {object} extra  Champs additionnels : regle, erreurs, detail…
 */
function probleme(rep, statut, code, detail, extra = {}) {
  const corps = {
    type: BASE_TYPE + code,
    title: TITRES[statut] || 'Erreur',
    status: statut,
    code,
    ...(detail ? { detail } : {}),
    ...extra,
  };
  const texte = JSON.stringify(corps);
  rep.writeHead(statut, {
    'Content-Type': 'application/problem+json; charset=utf-8',
    'Content-Length': Buffer.byteLength(texte),
  });
  rep.end(texte);
  return { statut, corps: texte };
}

/** Lit et analyse un corps JSON. Renvoie `{ ok, valeur | erreur }`. */
function lireCorps(req, tailleMax = 1_000_000) {
  return new Promise((resoudre) => {
    let brut = '';
    let trop = false;
    req.on('data', (c) => {
      brut += c;
      if (brut.length > tailleMax) { trop = true; req.destroy(); }
    });
    req.on('end', () => {
      if (trop) return resoudre({ ok: false, erreur: 'corps_trop_volumineux' });
      if (!brut.trim()) return resoudre({ ok: true, valeur: {} });
      try {
        const v = JSON.parse(brut);
        if (v === null || typeof v !== 'object' || Array.isArray(v)) {
          return resoudre({ ok: false, erreur: 'corps_non_objet' });
        }
        resoudre({ ok: true, valeur: v });
      } catch {
        resoudre({ ok: false, erreur: 'json_invalide' });
      }
    });
    req.on('error', () => resoudre({ ok: false, erreur: 'lecture_interrompue' }));
  });
}

/** Normalise les paramètres de pagination, en bornant la taille. */
function pagination(params) {
  const page = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
  const taille = Math.min(100, Math.max(1, parseInt(params.get('taille') || '20', 10) || 20));
  return { page, taille, decalage: (page - 1) * taille };
}

const enveloppePagination = (page, taille, total) => ({
  page, taille, total, pages: Math.max(1, Math.ceil(total / taille)),
});

/* Validation minimale, sans dépendance : suffisante pour ce périmètre et
   entièrement lisible. Chaque erreur cite le champ fautif. */
function valider(objet, regles) {
  const erreurs = [];
  for (const [champ, r] of Object.entries(regles)) {
    const v = objet[champ];
    const absent = v === undefined || v === null || v === '';

    if (r.requis && absent) { erreurs.push({ champ, message: 'champ obligatoire' }); continue; }
    if (absent) continue;

    if (r.type === 'string' && typeof v !== 'string') {
      erreurs.push({ champ, message: 'doit être une chaîne' }); continue;
    }
    if (r.type === 'array' && !Array.isArray(v)) {
      erreurs.push({ champ, message: 'doit être un tableau' }); continue;
    }
    if (r.min && typeof v === 'string' && v.length < r.min) {
      erreurs.push({ champ, message: `au moins ${r.min} caractères` });
    }
    if (r.max && typeof v === 'string' && v.length > r.max) {
      erreurs.push({ champ, message: `au plus ${r.max} caractères` });
    }
    if (r.minItems && Array.isArray(v) && v.length < r.minItems) {
      erreurs.push({ champ, message: `au moins ${r.minItems} élément(s)` });
    }
    if (r.parmi && !r.parmi.includes(v)) {
      erreurs.push({ champ, message: `valeur attendue parmi : ${r.parmi.join(', ')}` });
    }
    if (r.dateHeure && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v)) {
      erreurs.push({ champ, message: 'date-heure ISO 8601 attendue' });
    }
  }
  return erreurs;
}

module.exports = { json, probleme, lireCorps, pagination, enveloppePagination, valider };
