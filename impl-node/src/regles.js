'use strict';
/**
 * regles.js — Les règles métier R-01 à R-09.
 *
 * Volontairement séparé du transport HTTP : ces fonctions ne connaissent ni
 * requête, ni réponse, ni code de statut. Elles répondent « oui » ou « non, à
 * cause de telle règle ». C'est ce qui les rend testables seules, et c'est ce
 * qui permet à l'implémentation Python d'appliquer exactement la même logique.
 *
 * Énoncés complets : docs/regles-metier.md
 */

/* ------------------------------------------------------------------ R-03 -- */

const TRANSITIONS = {
  brouillon: ['planifiee', 'annulee'],
  planifiee: ['en_cours', 'annulee'],
  en_cours: ['terminee', 'annulee'],
  terminee: [],
  annulee: [],
};

const STATUTS_CLOS = ['terminee', 'annulee'];

/* ------------------------------------------------------------------ R-06 -- */

/** Délai maximal de traitement, en heures, par priorité. */
const DELAIS_HEURES = { P1: 4, P2: 24, P3: 72 };

/* -------------------------------------------------------------- Utilitaires */

const ms = (iso) => new Date(iso).getTime();

/**
 * R-02 — Deux créneaux se chevauchent-ils ?
 * Bornes semi-ouvertes : une intervention qui finit à 10h00 et une qui commence
 * à 10h00 ne se chevauchent pas. Sans cette nuance, on interdit des plannings
 * parfaitement valides et les planificateurs contournent l'outil.
 */
function seChevauchent(debut1, fin1, debut2, fin2) {
  if (!debut1 || !fin1 || !debut2 || !fin2) return false;
  return ms(debut1) < ms(fin2) && ms(debut2) < ms(fin1);
}

/**
 * R-08 — Un créneau est-il cohérent ?
 * @returns {null | {code: string, detail: string}}
 */
function verifierCreneau(debut, fin) {
  if (!debut && !fin) return null;
  if (!debut || !fin) {
    return { code: 'creneau_invalide', detail: 'le début et la fin doivent être fournis ensemble' };
  }
  const d = ms(debut), f = ms(fin);
  if (Number.isNaN(d) || Number.isNaN(f)) {
    return { code: 'creneau_invalide', detail: 'date-heure non analysable' };
  }
  if (f <= d) {
    return { code: 'creneau_invalide', detail: 'la fin doit être strictement postérieure au début' };
  }
  if ((f - d) > 12 * 3600 * 1000) {
    return { code: 'creneau_invalide', detail: 'la durée ne peut excéder 12 heures' };
  }
  return null;
}

/* --------------------------------------------------- Éligibilité technicien */

/**
 * Applique R-07, R-01 et R-02 dans cet ordre, et renvoie le premier obstacle.
 *
 * L'ordre n'est pas anodin : on signale d'abord la mauvaise zone, qui est une
 * erreur de saisie, avant les compétences, qui demandent une décision. Un
 * message d'erreur utile pointe la cause la plus probable en premier.
 *
 * @returns {null | {regle: string, code: string, detail: string, extra?: object}}
 */
function obstacleAssignation(intervention, technicien, interventionsDuTechnicien) {
  if (!technicien.actif) {
    return {
      regle: 'R-07', code: 'technicien_inactif',
      detail: `le technicien ${technicien.id} n'est pas actif`,
    };
  }

  // R-07 — cohérence de zone, sauf pour un itinérant
  if (!technicien.itinerant && technicien.zone_code !== intervention.zone_code) {
    return {
      regle: 'R-07', code: 'zone_incompatible',
      detail: `le technicien est rattaché à ${technicien.zone_code}, l'intervention est en ${intervention.zone_code}`,
    };
  }

  // R-01 — TOUTES les compétences requises, pas au moins une
  const possedees = new Set(technicien.competences);
  const manquantes = intervention.competences_requises.filter((c) => !possedees.has(c));
  if (manquantes.length > 0) {
    return {
      regle: 'R-01', code: 'competences_insuffisantes',
      detail: `compétences manquantes : ${manquantes.join(', ')}`,
      extra: { competences_manquantes: manquantes },
    };
  }

  // R-02 — pas de chevauchement de créneau
  if (intervention.creneau_debut && intervention.creneau_fin) {
    for (const autre of interventionsDuTechnicien) {
      if (autre.id === intervention.id) continue;
      if (STATUTS_CLOS.includes(autre.statut)) continue; // une intervention close ne bloque plus
      if (seChevauchent(intervention.creneau_debut, intervention.creneau_fin,
                        autre.creneau_debut, autre.creneau_fin)) {
        return {
          regle: 'R-02', code: 'chevauchement_creneau',
          detail: `chevauche l'intervention ${autre.reference}`,
          extra: { intervention_en_conflit: autre.id },
        };
      }
    }
  }

  return null;
}

/* -------------------------------------------------------- Changement d'état */

/**
 * Applique R-05, R-03, R-04 et R-09.
 * @param {object} intervention
 * @param {string} cible          Statut visé
 * @param {object} acteur         { role, technicien_id }
 * @param {string|null} motif
 */
function obstacleTransition(intervention, cible, acteur, motif) {
  // R-05 — immuabilité après clôture. Vérifié en premier : c'est la règle la
  // plus forte, et elle rend toutes les autres sans objet.
  if (STATUTS_CLOS.includes(intervention.statut)) {
    return {
      regle: 'R-05', code: 'intervention_close',
      detail: `l'intervention est ${intervention.statut} et ne peut plus être modifiée`,
    };
  }

  // R-03 — transition autorisée ?
  const permises = TRANSITIONS[intervention.statut] || [];
  if (!permises.includes(cible)) {
    return {
      regle: 'R-03', code: 'transition_invalide',
      detail: `transition ${intervention.statut} → ${cible} non autorisée`,
      extra: { statut_actuel: intervention.statut, transitions_possibles: permises },
    };
  }

  // R-09 — un technicien agit sur ses interventions, et n'annule jamais
  if (acteur.role === 'technicien') {
    if (intervention.technicien_id !== acteur.technicien_id) {
      return {
        regle: 'R-09', code: 'droits_insuffisants',
        detail: "cette intervention n'est pas assignée à ce technicien",
      };
    }
    if (cible === 'annulee') {
      return {
        regle: 'R-09', code: 'droits_insuffisants',
        detail: "l'annulation est une décision de planification",
      };
    }
  }

  // R-04 — passer à « planifiee » exige un technicien ET un créneau complet
  if (cible === 'planifiee') {
    const manque = [];
    if (!intervention.technicien_id) manque.push('technicien_id');
    if (!intervention.creneau_debut) manque.push('creneau_debut');
    if (!intervention.creneau_fin) manque.push('creneau_fin');
    if (manque.length) {
      return {
        regle: 'R-04', code: 'planification_incomplete',
        detail: `éléments manquants : ${manque.join(', ')}`,
        extra: { manquants: manque },
      };
    }
  }

  // Une annulation sans motif est une annulation qu'on ne saura pas expliquer
  // trois mois plus tard.
  if (cible === 'annulee' && (!motif || !String(motif).trim())) {
    return {
      regle: 'R-03', code: 'motif_requis',
      detail: "un motif est obligatoire pour annuler une intervention",
    };
  }

  return null;
}

/* ------------------------------------------------------------------ R-06 -- */

/**
 * Le délai a-t-il été respecté ? Calculé une seule fois, à la clôture.
 * @returns {boolean}
 */
function slaRespecte(priorite, creeLe, closeLe) {
  const limite = DELAIS_HEURES[priorite];
  if (limite === undefined) return false;
  return (ms(closeLe) - ms(creeLe)) <= limite * 3600 * 1000;
}

/* ---------------------------------------------------------------- Droits --- */

/** Matrice de droits — voir docs/regles-metier.md, section 3. */
const DROITS = {
  admin:         ['lire', 'creer', 'assigner', 'transitionner', 'gerer_techniciens'],
  planificateur: ['lire', 'creer', 'assigner', 'transitionner'],
  technicien:    ['lire', 'transitionner'],
  lecture:       ['lire'],
};

const aLeDroit = (role, action) => (DROITS[role] || []).includes(action);

module.exports = {
  TRANSITIONS, STATUTS_CLOS, DELAIS_HEURES, DROITS,
  seChevauchent, verifierCreneau,
  obstacleAssignation, obstacleTransition,
  slaRespecte, aLeDroit,
};
