"""
socle.py — Base de données, jetons et helpers HTTP, implémentation Python.

Équivalent de impl-node/src/{bdd,jeton,http}.js. Bibliothèque standard uniquement :
sqlite3, hashlib, hmac, base64, json. Aucun pip install.
"""

import base64
import hashlib
import hmac
import json
import os
import re
import sqlite3
import time
import uuid
from datetime import datetime, timezone

SOCLE = os.path.join(os.path.dirname(__file__), "..", "..", "socle")

BASE_TYPE = ("https://github.com/Djomnang8/api-contrat-reference/"
             "blob/main/docs/erreurs.md#")

TITRES = {
    400: "Requête incorrecte",
    401: "Authentification requise",
    403: "Droits insuffisants",
    404: "Ressource introuvable",
    405: "Méthode non autorisée",
    409: "Conflit avec une règle métier",
    422: "Entité non traitable",
    429: "Trop de requêtes",
    500: "Erreur interne",
}


def maintenant_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + \
        f"{datetime.now(timezone.utc).microsecond // 1000:03d}Z"


# ------------------------------------------------------------ Base de données


def ouvrir(chemin=":memory:"):
    """
    Ouvre la base et la peuple si nécessaire.

    check_same_thread=False parce que ThreadingHTTPServer sert chaque requête
    dans un fil différent ; les accès sont sérialisés par un verrou côté serveur.
    """
    db = sqlite3.connect(chemin, check_same_thread=False)
    db.row_factory = sqlite3.Row
    # Les contraintes de clé étrangère ne sont PAS actives par défaut dans SQLite.
    db.execute("PRAGMA foreign_keys = ON")

    deja = db.execute(
        "SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='intervention'"
    ).fetchone()["n"] > 0

    if not deja:
        for nom in ("schema.sql", "semences.sql"):
            with open(os.path.join(SOCLE, nom), encoding="utf-8") as f:
                db.executescript(f.read())
        db.commit()
    return db


def competences_de(db, table, colonne, ident):
    return sorted(r["competence_code"] for r in db.execute(
        f"SELECT competence_code FROM {table} WHERE {colonne} = ?", (ident,)))


def technicien_depuis_ligne(db, l):
    if l is None:
        return None
    return {
        "id": l["id"],
        "nom": l["nom"],
        "email": l["email"],
        "zone_code": l["zone_code"],
        "itinerant": l["itinerant"] == 1,
        "actif": l["actif"] == 1,
        "competences": competences_de(db, "technicien_competence", "technicien_id", l["id"]),
    }


def intervention_depuis_ligne(db, l):
    if l is None:
        return None
    sla = l["sla_respecte"]
    return {
        "id": l["id"],
        "reference": l["reference"],
        "titre": l["titre"],
        "description": l["description"],
        "client_id": l["client_id"],
        "zone_code": l["zone_code"],
        "priorite": l["priorite"],
        "statut": l["statut"],
        "technicien_id": l["technicien_id"],
        "creneau_debut": l["creneau_debut"],
        "creneau_fin": l["creneau_fin"],
        "motif_annulation": l["motif_annulation"],
        "competences_requises": competences_de(
            db, "intervention_competence", "intervention_id", l["id"]),
        "cree_le": l["cree_le"],
        "close_le": l["close_le"],
        # SQLite ne connaît pas le booléen : on rétablit le type attendu au contrat.
        "sla_respecte": None if sla is None else sla == 1,
    }


def lire_technicien(db, ident):
    return technicien_depuis_ligne(
        db, db.execute("SELECT * FROM technicien WHERE id = ?", (ident,)).fetchone())


def lire_intervention(db, ident):
    return intervention_depuis_ligne(
        db, db.execute("SELECT * FROM intervention WHERE id = ?", (ident,)).fetchone())


def journaliser(db, intervention_id, acteur, action, detail=None):
    db.execute(
        "INSERT INTO journal (intervention_id, horodatage, acteur, action, detail) "
        "VALUES (?, ?, ?, ?, ?)",
        (intervention_id, maintenant_iso(), acteur, action, detail))
    db.commit()


def prochaine_reference(db):
    annee = datetime.now(timezone.utc).year
    prefixe = f"INT-{annee}-"
    derniere = db.execute(
        "SELECT reference FROM intervention WHERE reference LIKE ? "
        "ORDER BY reference DESC LIMIT 1", (prefixe + "%",)).fetchone()
    n = int(derniere["reference"][len(prefixe):]) + 1 if derniere else 1
    return f"{prefixe}{n:04d}"


def nouvel_identifiant():
    return "int-" + uuid.uuid4().hex[:8]


# ------------------------------------------------------------------- Jetons --


def _b64url(donnees: bytes) -> str:
    return base64.urlsafe_b64encode(donnees).decode().rstrip("=")


def _de_b64url(texte: str) -> bytes:
    return base64.urlsafe_b64decode(texte + "=" * (-len(texte) % 4))


def _signer(donnees: str, secret: str) -> str:
    return _b64url(hmac.new(secret.encode(), donnees.encode(), hashlib.sha256).digest())


def emettre_jeton(charge, secret, duree_s):
    maintenant = int(time.time())
    entete = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"},
                                separators=(",", ":")).encode())
    corps = _b64url(json.dumps({**charge, "iat": maintenant, "exp": maintenant + duree_s},
                               separators=(",", ":")).encode())
    a_signer = f"{entete}.{corps}"
    return f"{a_signer}.{_signer(a_signer, secret)}"


def verifier_jeton(jeton, secret):
    """Renvoie la charge, ou None. Ne lève jamais : un jeton malformé est normal."""
    if not isinstance(jeton, str):
        return None
    parts = jeton.split(".")
    if len(parts) != 3:
        return None
    entete, corps, signature = parts
    # compare_digest : comparaison à temps constant, sinon la signature fuit
    # octet par octet en mesurant le temps de réponse.
    if not hmac.compare_digest(signature, _signer(f"{entete}.{corps}", secret)):
        return None
    try:
        charge = json.loads(_de_b64url(corps).decode())
    except Exception:
        return None
    if not isinstance(charge.get("exp"), int) or charge["exp"] < int(time.time()):
        return None
    return charge


def empreinte(sel, mot_de_passe):
    """Identique à socle/generer-semences.js et impl-node/src/jeton.js."""
    return hashlib.sha256(f"{sel}:{mot_de_passe}".encode()).hexdigest()


# ------------------------------------------------------------ Réponses HTTP --


class Reponse:
    """Réponse construite par un gestionnaire, écrite par le serveur."""

    def __init__(self, statut, corps, entetes=None, probleme=False):
        self.statut = statut
        self.corps = json.dumps(corps, ensure_ascii=False)
        self.entetes = entetes or {}
        self.type_contenu = ("application/problem+json; charset=utf-8" if probleme
                             else "application/json; charset=utf-8")


def json_ok(statut, corps, entetes=None):
    return Reponse(statut, corps, entetes)


def probleme(statut, code, detail=None, extra=None):
    corps = {
        "type": BASE_TYPE + code,
        "title": TITRES.get(statut, "Erreur"),
        "status": statut,
        "code": code,
    }
    if detail:
        corps["detail"] = detail
    if extra:
        corps.update(extra)
    return Reponse(statut, corps, probleme=True)


def pagination(params):
    def entier(nom, defaut):
        try:
            return int(params.get(nom, [str(defaut)])[0])
        except (ValueError, TypeError):
            return defaut
    page = max(1, entier("page", 1))
    taille = min(100, max(1, entier("taille", 20)))
    return page, taille, (page - 1) * taille


def enveloppe_pagination(page, taille, total):
    return {"page": page, "taille": taille, "total": total,
            "pages": max(1, -(-total // taille))}


_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$")


def valider(objet, regles):
    """Validation minimale, miroir de H.valider côté Node."""
    erreurs = []
    for champ, r in regles.items():
        v = objet.get(champ)
        absent = v is None or v == ""

        if r.get("requis") and absent:
            erreurs.append({"champ": champ, "message": "champ obligatoire"})
            continue
        if absent:
            continue

        if r.get("type") == "string" and not isinstance(v, str):
            erreurs.append({"champ": champ, "message": "doit être une chaîne"})
            continue
        if r.get("type") == "array" and not isinstance(v, list):
            erreurs.append({"champ": champ, "message": "doit être un tableau"})
            continue
        if r.get("min") and isinstance(v, str) and len(v) < r["min"]:
            erreurs.append({"champ": champ, "message": f"au moins {r['min']} caractères"})
        if r.get("max") and isinstance(v, str) and len(v) > r["max"]:
            erreurs.append({"champ": champ, "message": f"au plus {r['max']} caractères"})
        if r.get("minItems") and isinstance(v, list) and len(v) < r["minItems"]:
            erreurs.append({"champ": champ, "message": f"au moins {r['minItems']} élément(s)"})
        if r.get("parmi") and v not in r["parmi"]:
            erreurs.append({"champ": champ,
                            "message": "valeur attendue parmi : " + ", ".join(r["parmi"])})
        if r.get("dateHeure") and not _ISO.match(str(v)):
            erreurs.append({"champ": champ, "message": "date-heure ISO 8601 attendue"})
    return erreurs
