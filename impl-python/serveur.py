#!/usr/bin/env python3
"""
serveur.py — Implémentation Python de l'API de planification d'interventions.

Bibliothèque standard uniquement : http.server, sqlite3, json, secrets.
Démarrage :  python impl-python/serveur.py
Options   :  PORT=8082  BDD=:memory:  SECRET=...

Miroir fonctionnel de impl-node/serveur.js. Les deux services doivent passer la
même suite de conformance ; toute divergence est un bogue de l'un des deux.
"""

import json
import os
import re
import secrets
import sys
import threading
import time
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from api import routes  # noqa: E402
from api import socle as S  # noqa: E402

PORT = int(os.environ.get("PORT", "8082"))
# Meme choix que l implementation Node : boucle locale uniquement par defaut.
HOTE = os.environ.get("HOTE", "127.0.0.1")
CHEMIN_BDD = os.environ.get("BDD", ":memory:")
# En l'absence de secret fourni, on en tire un au hasard : un secret par défaut
# codé en dur est la faille la plus banale et la plus exploitée.
SECRET = os.environ.get("SECRET") or secrets.token_hex(32)

DB = S.ouvrir(CHEMIN_BDD)
# sqlite3 en mode multi-fils : on sérialise les accès plutôt que d'ouvrir une
# connexion par requête, ce qui perdrait la base :memory:.
VERROU = threading.Lock()

# --------------------------------------------------------------- Routage -----

TABLE = [
    ("GET",   re.compile(r"^/v1/sante$"),                              routes.sante,                    False),
    ("POST",  re.compile(r"^/v1/auth/jeton$"),                         routes.obtenir_jeton,            False),
    ("GET",   re.compile(r"^/v1/zones$"),                              routes.lister_zones,             True),
    ("GET",   re.compile(r"^/v1/competences$"),                        routes.lister_competences,       True),
    ("GET",   re.compile(r"^/v1/techniciens$"),                        routes.lister_techniciens,       True),
    ("GET",   re.compile(r"^/v1/techniciens/([^/]+)$"),                routes.lire_technicien,          True),
    ("GET",   re.compile(r"^/v1/interventions$"),                      routes.lister_interventions,     True),
    ("POST",  re.compile(r"^/v1/interventions$"),                      routes.creer_intervention,       True),
    ("GET",   re.compile(r"^/v1/interventions/([^/]+)$"),              routes.lire_intervention,        True),
    ("PATCH", re.compile(r"^/v1/interventions/([^/]+)$"),              routes.modifier_intervention,    True),
    ("POST",  re.compile(r"^/v1/interventions/([^/]+)/assignation$"),  routes.assigner,                 True),
    ("GET",   re.compile(r"^/v1/interventions/([^/]+)/candidats$"),    routes.lister_candidats,         True),
    ("POST",  re.compile(r"^/v1/interventions/([^/]+)/transition$"),   routes.changer_etat,             True),
    ("GET",   re.compile(r"^/v1/interventions/([^/]+)/journal$"),      routes.lire_journal_intervention, True),
    ("GET",   re.compile(r"^/v1/statistiques/sla$"),                   routes.statistiques_sla,         True),
]

# ------------------------------------------------------ Limitation de débit --

FENETRE_S = 60
MAX_REQUETES = 300
_compteurs = defaultdict(list)


def debit_depasse(cle):
    maintenant = time.time()
    liste = [t for t in _compteurs[cle] if maintenant - t < FENETRE_S]
    liste.append(maintenant)
    _compteurs[cle] = liste
    return len(liste) > MAX_REQUETES


# --------------------------------------------------------------- Gestionnaire


class Gestionnaire(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "api-contrat-reference/python"

    # Le journal par défaut de BaseHTTPRequestHandler est du texte libre.
    # On le remplace par du JSON structuré, exploitable sans expression régulière.
    def log_message(self, format, *args):
        pass

    def _journaliser(self, statut, debut):
        sys.stdout.write(json.dumps({
            "horodatage": S.maintenant_iso(),
            "methode": self.command,
            "chemin": self.path,
            "statut": statut,
            "duree_ms": round((time.perf_counter() - debut) * 1000, 2),
        }) + "\n")
        sys.stdout.flush()

    def _ecrire(self, reponse):
        corps = reponse.corps.encode("utf-8")
        self.send_response(reponse.statut)
        self.send_header("Content-Type", reponse.type_contenu)
        self.send_header("Content-Length", str(len(corps)))
        for k, v in reponse.entetes.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(corps)
        return reponse.statut

    def _traiter(self):
        debut = time.perf_counter()
        statut = 500
        try:
            url = urlparse(self.path)
            chemin = url.path.rstrip("/") or "/"
            requete = parse_qs(url.query)

            if debit_depasse(self.client_address[0]):
                statut = self._ecrire(S.probleme(
                    429, "debit_depasse", f"maximum {MAX_REQUETES} requêtes par minute"))
                return

            candidates = [r for r in TABLE if r[1].match(chemin)]
            if not candidates:
                statut = self._ecrire(S.probleme(
                    404, "route_introuvable", f"{self.command} {chemin} n'existe pas"))
                return

            route = next((r for r in candidates if r[0] == self.command), None)
            if route is None:
                methodes = ", ".join(r[0] for r in candidates)
                rep = S.probleme(405, "methode_non_autorisee",
                                 f"{self.command} non supporté ; méthodes acceptées : {methodes}")
                rep.entetes["Allow"] = methodes
                statut = self._ecrire(rep)
                return

            _, motif, gestionnaire, auth_requise = route
            correspondance = motif.match(chemin)
            params = {"id": correspondance.group(1) if correspondance.groups() else None}

            acteur = None
            if auth_requise:
                entete = self.headers.get("Authorization", "")
                jeton = entete[7:] if entete.startswith("Bearer ") else None
                acteur = S.verifier_jeton(jeton, SECRET) if jeton else None
                if not acteur:
                    rep = S.probleme(401, "jeton_invalide", "jeton absent, invalide ou expiré")
                    rep.entetes["WWW-Authenticate"] = "Bearer"
                    statut = self._ecrire(rep)
                    return

            corps = {}
            if self.command in ("POST", "PATCH", "PUT"):
                longueur = int(self.headers.get("Content-Length") or 0)
                if longueur > 1_000_000:
                    statut = self._ecrire(S.probleme(
                        400, "corps_trop_volumineux", "corps de requête illisible"))
                    return
                brut = self.rfile.read(longueur).decode("utf-8") if longueur else ""
                if brut.strip():
                    try:
                        corps = json.loads(brut)
                    except json.JSONDecodeError:
                        statut = self._ecrire(S.probleme(
                            400, "json_invalide", "corps de requête illisible"))
                        return
                    if not isinstance(corps, dict):
                        statut = self._ecrire(S.probleme(
                            400, "corps_non_objet", "corps de requête illisible"))
                        return

            cle_idem = self.headers.get("Idempotency-Key")

            with VERROU:
                # Idempotence : rejouer un POST avec la même clé renvoie la réponse
                # d'origine. Le contexte d'usage est le terrain, avec un réseau qui
                # coupe au mauvais moment ; sans ça, on crée des doublons.
                if cle_idem and self.command == "POST":
                    connue = DB.execute("SELECT * FROM idempotence WHERE cle = ?",
                                        (cle_idem,)).fetchone()
                    if connue:
                        if connue["methode"] != self.command or connue["chemin"] != chemin:
                            statut = self._ecrire(S.probleme(
                                409, "cle_idempotence_reutilisee",
                                "cette clé a déjà servi pour une autre requête"))
                            return
                        corps_rejoue = connue["corps"].encode("utf-8")
                        self.send_response(connue["statut"])
                        self.send_header("Content-Type", "application/json; charset=utf-8")
                        self.send_header("Content-Length", str(len(corps_rejoue)))
                        self.send_header("Idempotency-Replayed", "true")
                        self.end_headers()
                        self.wfile.write(corps_rejoue)
                        statut = connue["statut"]
                        return

                reponse = gestionnaire({
                    "db": DB, "params": params, "requete": requete,
                    "corps": corps, "acteur": acteur, "secret": SECRET,
                })

                if cle_idem and self.command == "POST" and reponse.statut < 400:
                    DB.execute("INSERT INTO idempotence VALUES (?, ?, ?, ?, ?, ?)",
                               (cle_idem, self.command, chemin, reponse.statut,
                                reponse.corps, S.maintenant_iso()))
                    DB.commit()

            statut = self._ecrire(reponse)

        except Exception as err:  # noqa: BLE001
            statut = 500
            # Le détail technique va dans le journal, jamais dans la réponse.
            sys.stderr.write(json.dumps({
                "horodatage": S.maintenant_iso(), "niveau": "erreur", "message": str(err),
            }) + "\n")
            sys.stderr.flush()
            try:
                self._ecrire(S.probleme(500, "erreur_interne",
                                        "une erreur inattendue est survenue"))
            except Exception:
                pass
        finally:
            self._journaliser(statut, debut)

    do_GET = do_POST = do_PATCH = do_PUT = do_DELETE = _traiter


def main():
    serveur = ThreadingHTTPServer((HOTE, PORT), Gestionnaire)
    sys.stdout.write(json.dumps({
        "horodatage": S.maintenant_iso(), "message": "demarrage",
        "implementation": "python", "version": routes.VERSION,
        "hote": HOTE, "port": PORT, "base": CHEMIN_BDD,
    }) + "\n")
    sys.stdout.flush()
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        serveur.server_close()
        DB.close()


if __name__ == "__main__":
    main()
