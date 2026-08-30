'use strict';
/**
 * jeton.js — Émission et vérification de jetons JWT (HS256).
 *
 * Écrit à la main plutôt qu'avec une bibliothèque : ce projet démontre la
 * compréhension du mécanisme, et il n'a de toute façon aucune dépendance.
 *
 * Les limites de cette implémentation sont assumées et documentées dans
 * docs/decisions.md, décision D-04. Elle ne prétend pas remplacer une
 * bibliothèque éprouvée en production.
 */

const crypto = require('node:crypto');

const b64url = (buf) =>
  Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const deB64url = (s) =>
  Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

const signer = (donnees, secret) =>
  b64url(crypto.createHmac('sha256', secret).update(donnees).digest());

/**
 * @param {object} charge  Contenu du jeton
 * @param {string} secret
 * @param {number} dureeS  Validité en secondes
 */
function emettre(charge, secret, dureeS) {
  const maintenant = Math.floor(Date.now() / 1000);
  const entete = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const corps = b64url(JSON.stringify({ ...charge, iat: maintenant, exp: maintenant + dureeS }));
  const aSigner = entete + '.' + corps;
  return aSigner + '.' + signer(aSigner, secret);
}

/**
 * Vérifie un jeton et renvoie sa charge, ou `null` s'il est invalide.
 * Ne lève jamais : un jeton malformé est un cas normal, pas une exception.
 */
function verifier(jeton, secret) {
  if (typeof jeton !== 'string') return null;
  const parts = jeton.split('.');
  if (parts.length !== 3) return null;

  const [entete, corps, signature] = parts;
  const attendue = signer(entete + '.' + corps, secret);

  // Comparaison à temps constant : une comparaison naïve laisse fuir la
  // signature octet par octet en mesurant le temps de réponse.
  const a = Buffer.from(signature);
  const b = Buffer.from(attendue);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let charge;
  try {
    charge = JSON.parse(deB64url(corps).toString('utf8'));
  } catch {
    return null;
  }

  if (typeof charge.exp !== 'number' || charge.exp < Math.floor(Date.now() / 1000)) return null;
  return charge;
}

/** Empreinte d'un mot de passe — identique côté Python, voir socle/generer-semences.js */
const empreinte = (sel, motDePasse) =>
  crypto.createHash('sha256').update(sel + ':' + motDePasse).digest('hex');

/** Comparaison à temps constant de deux empreintes hexadécimales. */
function empreintesEgales(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

module.exports = { emettre, verifier, empreinte, empreintesEgales };
