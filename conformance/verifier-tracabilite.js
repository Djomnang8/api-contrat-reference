#!/usr/bin/env node
'use strict';
/**
 * verifier-tracabilite.js — Chaque règle métier a-t-elle un test ?
 *
 * Un document de règles qui promet une couverture sans la vérifier finit
 * toujours par mentir. Ce script lit docs/regles-metier.md, lit les cas de
 * conformance, et échoue si :
 *   - une règle énoncée n'est couverte par aucun cas ;
 *   - un cas référence une règle qui n'existe pas ;
 *   - une règle est citée par une implémentation mais absente du document.
 *
 * Sort en code 1 en cas d'écart : utilisable en CI.
 */

const fs = require('node:fs');
const path = require('node:path');

const RACINE = path.join(__dirname, '..');
const C = { rouge: '\x1b[31m', vert: '\x1b[32m', gris: '\x1b[2m', gras: '\x1b[1m', reset: '\x1b[0m' };

/* ---- 1. Les règles énoncées dans le document ---------------------------- */
const doc = fs.readFileSync(path.join(RACINE, 'docs', 'regles-metier.md'), 'utf8');
const reglesDoc = new Set();
for (const m of doc.matchAll(/^### (R-\d\d) — (.+)$/gm)) reglesDoc.add(m[1]);
const enonces = Object.fromEntries(
  [...doc.matchAll(/^### (R-\d\d) — (.+)$/gm)].map((m) => [m[1], m[2]])
);

/* ---- 2. Les règles couvertes par les cas de conformance ----------------- */
const dossierCas = path.join(__dirname, 'cas');
const reglesCas = new Map();
for (const fichier of fs.readdirSync(dossierCas).filter((f) => f.endsWith('.js'))) {
  const cas = require(path.join(dossierCas, fichier));
  for (const r of cas.regles || []) {
    if (!reglesCas.has(r)) reglesCas.set(r, []);
    reglesCas.get(r).push(fichier.replace('.js', ''));
  }
}

/* ---- 3. Les règles citées par le code ----------------------------------- */
const sources = [
  path.join(RACINE, 'impl-node', 'src', 'regles.js'),
  path.join(RACINE, 'impl-python', 'api', 'regles.py'),
];
const reglesCode = new Map();
for (const src of sources) {
  const contenu = fs.readFileSync(src, 'utf8');
  for (const m of contenu.matchAll(/["']?(R-\d\d)["']?/g)) {
    const nom = path.basename(path.dirname(src)) === 'src' ? 'node' : 'python';
    if (!reglesCode.has(m[1])) reglesCode.set(m[1], new Set());
    reglesCode.get(m[1]).add(nom);
  }
}

/* ---- Confrontation ------------------------------------------------------ */
const ecarts = [];

for (const r of [...reglesDoc].sort()) {
  if (!reglesCas.has(r)) ecarts.push(`${r} est énoncée dans le document mais aucun cas ne la teste`);
  const impls = reglesCode.get(r);
  if (!impls) ecarts.push(`${r} est énoncée dans le document mais absente des deux implémentations`);
  else if (impls.size < 2) {
    ecarts.push(`${r} n'apparaît que dans l'implémentation ${[...impls][0]} : risque de divergence`);
  }
}
for (const r of reglesCas.keys()) {
  if (!reglesDoc.has(r)) ecarts.push(`le cas ${reglesCas.get(r).join(', ')} référence ${r}, qui n'est pas documentée`);
}
for (const r of reglesCode.keys()) {
  if (!reglesDoc.has(r)) ecarts.push(`le code cite ${r}, qui n'est pas documentée`);
}

/* ---- Restitution -------------------------------------------------------- */
console.log(`${C.gras}Traçabilité règle → test → code${C.reset}`);
console.log('─'.repeat(88));
for (const r of [...reglesDoc].sort()) {
  const cas = reglesCas.get(r) || [];
  const impls = reglesCode.get(r) ? [...reglesCode.get(r)].sort().join(' + ') : '—';
  const ok = cas.length > 0 && reglesCode.get(r) && reglesCode.get(r).size === 2;
  const icone = ok ? `${C.vert}✓${C.reset}` : `${C.rouge}✗${C.reset}`;
  console.log(`  ${icone} ${r}  ${enonces[r].slice(0, 42).padEnd(44)} ${C.gris}${(cas.join(', ') || 'aucun test').padEnd(20)} ${impls}${C.reset}`);
}
console.log('─'.repeat(88));

if (ecarts.length === 0) {
  console.log(`${C.vert}${C.gras}✔ ${reglesDoc.size} règles, toutes testées et présentes dans les deux implémentations.${C.reset}`);
  process.exit(0);
}
console.log(`${C.rouge}${C.gras}✖ ${ecarts.length} écart(s) :${C.reset}`);
ecarts.forEach((e) => console.log(`   ${e}`));
process.exit(1);
