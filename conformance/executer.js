#!/usr/bin/env node
'use strict';
/**
 * executer.js — Suite de conformance.
 *
 * Exécute les mêmes cas contre n'importe quelle implémentation de l'API.
 * C'est le cœur de la démonstration : le contrat est vérifiable, et deux
 * implémentations écrites dans deux langages différents le respectent.
 *
 * Usage :
 *   node conformance/executer.js http://localhost:8081/v1
 *   node conformance/executer.js http://localhost:8081/v1 http://localhost:8082/v1
 *   node conformance/executer.js --json ...        (sortie exploitable en CI)
 */

const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('./client');

const C = {
  reset: '\x1b[0m', rouge: '\x1b[31m', vert: '\x1b[32m',
  jaune: '\x1b[33m', gris: '\x1b[2m', gras: '\x1b[1m',
};

/* ------------------------------------------------------------ Assertions -- */

class EchecAssertion extends Error {}

/** Collecteur d'assertions passé à chaque cas. */
function creerVerificateur(nomCas) {
  const resultats = [];

  const enregistrer = (ok, message, attendu, obtenu) => {
    resultats.push({ ok, message, attendu, obtenu });
    if (!ok) {
      const detail = attendu !== undefined
        ? `\n      attendu : ${JSON.stringify(attendu)}\n      obtenu  : ${JSON.stringify(obtenu)}`
        : '';
      throw new EchecAssertion(`${message}${detail}`);
    }
  };

  return {
    resultats,
    vrai: (condition, message) => enregistrer(!!condition, message),
    egal: (obtenu, attendu, message) =>
      enregistrer(JSON.stringify(obtenu) === JSON.stringify(attendu), message, attendu, obtenu),
    statut: (rep, attendu, message) =>
      enregistrer(rep.statut === attendu, message || `statut ${attendu}`, attendu,
        `${rep.statut} ${JSON.stringify(rep.corps).slice(0, 160)}`),
    /** Vérifie une réponse d'erreur RFC 9457 et, si demandé, la règle citée. */
    probleme: (rep, statutAttendu, codeAttendu, regleAttendue) => {
      enregistrer(rep.statut === statutAttendu,
        `statut ${statutAttendu} attendu`, statutAttendu, rep.statut);
      enregistrer(rep.corps && rep.corps.code === codeAttendu,
        `code d'erreur « ${codeAttendu} »`, codeAttendu, rep.corps && rep.corps.code);
      // Champs obligatoires du format Problem Details
      for (const champ of ['type', 'title', 'status']) {
        enregistrer(rep.corps && rep.corps[champ] !== undefined,
          `le problème expose le champ « ${champ} » (RFC 9457)`);
      }
      if (regleAttendue) {
        enregistrer(rep.corps.regle === regleAttendue,
          `la règle ${regleAttendue} est citée`, regleAttendue, rep.corps.regle);
      }
    },
    nomCas,
  };
}

/* -------------------------------------------------------------- Exécution -- */

async function executerSuite(base, cas, options = {}) {
  const client = new Client(base);
  const debut = Date.now();
  const rapport = { base, cas: [], total: 0, reussis: 0, echoues: 0 };

  // Identification de l'implémentation testée
  let implementation = 'inconnue';
  try {
    const sante = await client.get('/sante');
    implementation = (sante.corps && sante.corps.implementation) || 'inconnue';
  } catch (err) {
    console.error(`${C.rouge}Impossible de joindre ${base} : ${err.message}${C.reset}`);
    rapport.injoignable = true;
    return rapport;
  }
  rapport.implementation = implementation;

  if (!options.json) {
    console.log(`\n${C.gras}${base}${C.reset}  ${C.gris}implémentation : ${implementation}${C.reset}`);
    console.log('─'.repeat(78));
  }

  for (const unCas of cas) {
    const v = creerVerificateur(unCas.nom);
    const t0 = Date.now();
    let erreur = null;
    try {
      await unCas.executer(client, v);
    } catch (err) {
      erreur = err instanceof EchecAssertion ? err.message : `${err.name}: ${err.message}`;
    }
    const duree = Date.now() - t0;
    const ok = erreur === null;

    rapport.cas.push({
      nom: unCas.nom, regles: unCas.regles || [], ok, erreur,
      assertions: v.resultats.length, duree_ms: duree,
    });
    rapport.total += v.resultats.length;
    rapport.reussis += v.resultats.filter((r) => r.ok).length;
    if (!ok) rapport.echoues += 1;

    if (!options.json) {
      const icone = ok ? `${C.vert}✓${C.reset}` : `${C.rouge}✗${C.reset}`;
      const regles = (unCas.regles || []).length
        ? `${C.gris}[${unCas.regles.join(' ')}]${C.reset}` : '';
      console.log(`  ${icone} ${unCas.nom.padEnd(38)} ${String(v.resultats.length).padStart(3)} assertions  ${String(duree).padStart(4)} ms  ${regles}`);
      if (!ok) console.log(`${C.rouge}      ${erreur.replace(/\n/g, '\n    ')}${C.reset}`);
    }
  }

  rapport.duree_ms = Date.now() - debut;
  return rapport;
}

/* ------------------------------------------------------------------ Main -- */

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const bases = args.filter((a) => !a.startsWith('--'));

  if (bases.length === 0) {
    console.error('Usage : node conformance/executer.js <base_url> [base_url…] [--json]');
    process.exit(2);
  }

  const dossier = path.join(__dirname, 'cas');
  const cas = fs.readdirSync(dossier)
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => require(path.join(dossier, f)));

  const rapports = [];
  for (const base of bases) {
    rapports.push(await executerSuite(base, cas, { json }));
  }

  if (json) {
    console.log(JSON.stringify({ rapports }, null, 2));
  } else {
    console.log('\n' + '═'.repeat(78));
    for (const r of rapports) {
      if (r.injoignable) {
        console.log(`${C.rouge}✖ ${r.base} — injoignable${C.reset}`);
        continue;
      }
      const ok = r.echoues === 0;
      const couleur = ok ? C.vert : C.rouge;
      console.log(`${couleur}${ok ? '✔' : '✖'} ${(r.implementation || '?').padEnd(8)}${C.reset} ` +
        `${r.cas.length - r.echoues}/${r.cas.length} cas · ${r.reussis}/${r.total} assertions · ${r.duree_ms} ms`);
    }

    // La comparaison entre implémentations est l'intérêt du projet : deux
    // services doivent se comporter à l'identique, cas par cas.
    if (rapports.length > 1 && rapports.every((r) => !r.injoignable)) {
      const [a, ...autres] = rapports;
      const divergences = [];
      for (const b of autres) {
        a.cas.forEach((casA, i) => {
          const casB = b.cas[i];
          if (casA.ok !== casB.ok) {
            divergences.push(`${casA.nom} : ${a.implementation}=${casA.ok ? 'ok' : 'échec'} ` +
              `mais ${b.implementation}=${casB.ok ? 'ok' : 'échec'}`);
          }
        });
      }
      console.log('');
      if (divergences.length === 0) {
        console.log(`${C.vert}${C.gras}✔ Les ${rapports.length} implémentations se comportent à l'identique sur les ${a.cas.length} cas.${C.reset}`);
      } else {
        console.log(`${C.rouge}${C.gras}✖ ${divergences.length} divergence(s) entre implémentations :${C.reset}`);
        divergences.forEach((d) => console.log(`   ${d}`));
      }
    }
  }

  const echec = rapports.some((r) => r.injoignable || r.echoues > 0);
  process.exit(echec ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
