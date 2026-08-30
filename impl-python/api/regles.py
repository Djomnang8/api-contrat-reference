"""
regles.py — Les règles métier R-01 à R-09, implémentation Python.

Traduction fidèle de impl-node/src/regles.js. Les deux fichiers sont volontairement
proches ligne à ligne : c'est ce qui permet de vérifier d'un coup d'œil qu'aucune
règle n'a divergé. La preuve, elle, est apportée par la suite de conformance, qui
exécute les mêmes cas contre les deux implémentations.

Énoncés complets : docs/regles-metier.md
"""

from datetime import datetime, timezone

# ------------------------------------------------------------------ R-03 ----

TRANSITIONS = {
    "brouillon": ["planifiee", "annulee"],
    "planifiee": ["en_cours", "annulee"],
    "en_cours": ["terminee", "annulee"],
    "terminee": [],
    "annulee": [],
}

STATUTS_CLOS = ["terminee", "annulee"]

# ------------------------------------------------------------------ R-06 ----

# Délai maximal de traitement, en heures, par priorité.
DELAIS_HEURES = {"P1": 4, "P2": 24, "P3": 72}

# -------------------------------------------------------------- Utilitaires --


def ms(iso):
    """Convertit une date ISO 8601 en millisecondes epoch."""
    if not iso:
        return None
    texte = iso.replace("Z", "+00:00")
    try:
        d = datetime.fromisoformat(texte)
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return int(d.timestamp() * 1000)


def se_chevauchent(debut1, fin1, debut2, fin2):
    """
    R-02 — Deux créneaux se chevauchent-ils ?

    Bornes semi-ouvertes : une intervention qui finit à 10h00 et une qui commence
    à 10h00 ne se chevauchent pas. Sans cette nuance, on interdit des plannings
    parfaitement valides et les planificateurs contournent l'outil.
    """
    if not (debut1 and fin1 and debut2 and fin2):
        return False
    d1, f1, d2, f2 = ms(debut1), ms(fin1), ms(debut2), ms(fin2)
    if None in (d1, f1, d2, f2):
        return False
    return d1 < f2 and d2 < f1


def verifier_creneau(debut, fin):
    """R-08 — Un créneau est-il cohérent ? Renvoie None ou {code, detail}."""
    if not debut and not fin:
        return None
    if not debut or not fin:
        return {"code": "creneau_invalide",
                "detail": "le début et la fin doivent être fournis ensemble"}
    d, f = ms(debut), ms(fin)
    if d is None or f is None:
        return {"code": "creneau_invalide", "detail": "date-heure non analysable"}
    if f <= d:
        return {"code": "creneau_invalide",
                "detail": "la fin doit être strictement postérieure au début"}
    if (f - d) > 12 * 3600 * 1000:
        return {"code": "creneau_invalide", "detail": "la durée ne peut excéder 12 heures"}
    return None


# --------------------------------------------------- Éligibilité technicien --


def obstacle_assignation(intervention, technicien, interventions_du_technicien):
    """
    Applique R-07, R-01 et R-02 dans cet ordre, et renvoie le premier obstacle.

    L'ordre n'est pas anodin : on signale d'abord la mauvaise zone, qui est une
    erreur de saisie, avant les compétences, qui demandent une décision.
    """
    if not technicien["actif"]:
        return {"regle": "R-07", "code": "technicien_inactif",
                "detail": f"le technicien {technicien['id']} n'est pas actif"}

    # R-07 — cohérence de zone, sauf pour un itinérant
    if not technicien["itinerant"] and technicien["zone_code"] != intervention["zone_code"]:
        return {"regle": "R-07", "code": "zone_incompatible",
                "detail": (f"le technicien est rattaché à {technicien['zone_code']}, "
                           f"l'intervention est en {intervention['zone_code']}")}

    # R-01 — TOUTES les compétences requises, pas au moins une
    possedees = set(technicien["competences"])
    manquantes = [c for c in intervention["competences_requises"] if c not in possedees]
    if manquantes:
        return {"regle": "R-01", "code": "competences_insuffisantes",
                "detail": "compétences manquantes : " + ", ".join(manquantes),
                "extra": {"competences_manquantes": manquantes}}

    # R-02 — pas de chevauchement de créneau
    if intervention["creneau_debut"] and intervention["creneau_fin"]:
        for autre in interventions_du_technicien:
            if autre["id"] == intervention["id"]:
                continue
            if autre["statut"] in STATUTS_CLOS:
                continue  # une intervention close ne bloque plus
            if se_chevauchent(intervention["creneau_debut"], intervention["creneau_fin"],
                              autre["creneau_debut"], autre["creneau_fin"]):
                return {"regle": "R-02", "code": "chevauchement_creneau",
                        "detail": f"chevauche l'intervention {autre['reference']}",
                        "extra": {"intervention_en_conflit": autre["id"]}}

    return None


# -------------------------------------------------------- Changement d'état --


def obstacle_transition(intervention, cible, acteur, motif):
    """Applique R-05, R-03, R-04 et R-09."""
    # R-05 — immuabilité après clôture, vérifiée en premier : c'est la règle la
    # plus forte, et elle rend toutes les autres sans objet.
    if intervention["statut"] in STATUTS_CLOS:
        return {"regle": "R-05", "code": "intervention_close",
                "detail": (f"l'intervention est {intervention['statut']} "
                           "et ne peut plus être modifiée")}

    # R-03 — transition autorisée ?
    permises = TRANSITIONS.get(intervention["statut"], [])
    if cible not in permises:
        return {"regle": "R-03", "code": "transition_invalide",
                "detail": f"transition {intervention['statut']} → {cible} non autorisée",
                "extra": {"statut_actuel": intervention["statut"],
                          "transitions_possibles": permises}}

    # R-09 — un technicien agit sur ses interventions, et n'annule jamais
    if acteur["role"] == "technicien":
        if intervention["technicien_id"] != acteur.get("technicien_id"):
            return {"regle": "R-09", "code": "droits_insuffisants",
                    "detail": "cette intervention n'est pas assignée à ce technicien"}
        if cible == "annulee":
            return {"regle": "R-09", "code": "droits_insuffisants",
                    "detail": "l'annulation est une décision de planification"}

    # R-04 — passer à « planifiee » exige un technicien ET un créneau complet
    if cible == "planifiee":
        manque = []
        if not intervention["technicien_id"]:
            manque.append("technicien_id")
        if not intervention["creneau_debut"]:
            manque.append("creneau_debut")
        if not intervention["creneau_fin"]:
            manque.append("creneau_fin")
        if manque:
            return {"regle": "R-04", "code": "planification_incomplete",
                    "detail": "éléments manquants : " + ", ".join(manque),
                    "extra": {"manquants": manque}}

    # Une annulation sans motif est une annulation qu'on ne saura pas expliquer
    # trois mois plus tard.
    if cible == "annulee" and not (motif or "").strip():
        return {"regle": "R-03", "code": "motif_requis",
                "detail": "un motif est obligatoire pour annuler une intervention"}

    return None


# ------------------------------------------------------------------ R-06 ----


def sla_respecte(priorite, cree_le, close_le):
    """Le délai a-t-il été respecté ? Calculé une seule fois, à la clôture."""
    limite = DELAIS_HEURES.get(priorite)
    if limite is None:
        return False
    return (ms(close_le) - ms(cree_le)) <= limite * 3600 * 1000


# ---------------------------------------------------------------- Droits -----

# Matrice de droits — voir docs/regles-metier.md, section 3.
DROITS = {
    "admin": ["lire", "creer", "assigner", "transitionner", "gerer_techniciens"],
    "planificateur": ["lire", "creer", "assigner", "transitionner"],
    "technicien": ["lire", "transitionner"],
    "lecture": ["lire"],
}


def a_le_droit(role, action):
    return action in DROITS.get(role, [])
