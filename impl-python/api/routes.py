"""
routes.py — Les gestionnaires de l'API, implémentation Python.

Miroir de impl-node/src/routes.js. Toute décision métier est déléguée à
api/regles.py : aucune condition métier ne doit apparaître ici.
"""

from . import regles as R
from . import socle as S

VERSION = "1.0.0"
DUREE_JETON_S = 3600

STATUTS = ["brouillon", "planifiee", "en_cours", "terminee", "annulee"]
PRIORITES = ["P1", "P2", "P3"]

TRIS = {
    "cree_le": "cree_le ASC", "-cree_le": "cree_le DESC",
    "priorite": "priorite ASC", "-priorite": "priorite DESC",
    "reference": "reference ASC", "-reference": "reference DESC",
}


def _premier(params, nom):
    v = params.get(nom)
    return v[0] if v else None


# ------------------------------------------------------------- Exploitation --


def sante(ctx):
    try:
        ctx["db"].execute("SELECT 1").fetchone()
        base = "accessible"
    except Exception:
        base = "inaccessible"
    return S.json_ok(200 if base == "accessible" else 503, {
        "statut": "ok" if base == "accessible" else "degrade",
        "implementation": "python",
        "version": VERSION,
        "base_de_donnees": base,
    })


# ---------------------------------------------------------- Authentification --


def obtenir_jeton(ctx):
    corps, db = ctx["corps"], ctx["db"]
    erreurs = S.valider(corps, {
        "identifiant": {"requis": True, "type": "string"},
        "mot_de_passe": {"requis": True, "type": "string"},
    })
    if erreurs:
        return S.probleme(422, "validation", "corps invalide", {"erreurs": erreurs})

    compte = db.execute("SELECT * FROM compte WHERE identifiant = ?",
                        (corps["identifiant"],)).fetchone()

    # Même réponse que le compte existe ou non : sinon on offre un moyen
    # d'énumérer les identifiants valides.
    attendue = compte["empreinte"] if compte else "x" * 64
    fournie = S.empreinte(compte["sel"] if compte else "sel-inexistant", corps["mot_de_passe"])
    import hmac as _hmac
    if not compte or not _hmac.compare_digest(fournie, attendue):
        return S.probleme(401, "identifiants_invalides", "identifiant ou mot de passe incorrect")

    jeton = S.emettre_jeton(
        {"sub": compte["identifiant"], "role": compte["role"],
         "technicien_id": compte["technicien_id"]},
        ctx["secret"], DUREE_JETON_S)
    return S.json_ok(200, {"jeton": jeton, "type": "Bearer",
                           "expire_dans": DUREE_JETON_S, "role": compte["role"]})


# -------------------------------------------------------------- Référentiel --


def lister_zones(ctx):
    lignes = ctx["db"].execute("SELECT code, libelle FROM zone ORDER BY code").fetchall()
    return S.json_ok(200, {"donnees": [dict(l) for l in lignes]})


def lister_competences(ctx):
    lignes = ctx["db"].execute("SELECT code, libelle FROM competence ORDER BY code").fetchall()
    return S.json_ok(200, {"donnees": [dict(l) for l in lignes]})


# -------------------------------------------------------------- Techniciens --


def lister_techniciens(ctx):
    db, params = ctx["db"], ctx["requete"]
    page, taille, decalage = S.pagination(params)
    conditions, valeurs = [], []

    if _premier(params, "zone"):
        conditions.append("t.zone_code = ?")
        valeurs.append(_premier(params, "zone"))
    if _premier(params, "actif") is not None:
        conditions.append("t.actif = ?")
        valeurs.append(1 if _premier(params, "actif") == "true" else 0)
    if _premier(params, "competence"):
        conditions.append("EXISTS (SELECT 1 FROM technicien_competence tc "
                          "WHERE tc.technicien_id = t.id AND tc.competence_code = ?)")
        valeurs.append(_premier(params, "competence"))

    ou = (" WHERE " + " AND ".join(conditions)) if conditions else ""
    total = db.execute(f"SELECT COUNT(*) n FROM technicien t{ou}", valeurs).fetchone()["n"]
    lignes = db.execute(f"SELECT t.* FROM technicien t{ou} ORDER BY t.nom LIMIT ? OFFSET ?",
                        valeurs + [taille, decalage]).fetchall()

    return S.json_ok(200, {
        "donnees": [S.technicien_depuis_ligne(db, l) for l in lignes],
        "pagination": S.enveloppe_pagination(page, taille, total),
    })


def lire_technicien(ctx):
    t = S.lire_technicien(ctx["db"], ctx["params"]["id"])
    if not t:
        return S.probleme(404, "technicien_introuvable", f"aucun technicien {ctx['params']['id']}")
    return S.json_ok(200, t)


# ------------------------------------------------------------ Interventions --


def lister_interventions(ctx):
    db, params = ctx["db"], ctx["requete"]
    page, taille, decalage = S.pagination(params)
    conditions, valeurs = [], []

    for nom, colonne, valides in (
        ("statut", "statut", STATUTS),
        ("priorite", "priorite", PRIORITES),
        ("zone", "zone_code", None),
        ("technicien", "technicien_id", None),
    ):
        v = _premier(params, nom)
        if v is None:
            continue
        if valides and v not in valides:
            return S.probleme(422, "filtre_invalide", f"valeur « {v} » invalide pour {nom}",
                              {"erreurs": [{"champ": nom,
                                            "message": "valeur attendue parmi : " + ", ".join(valides)}]})
        conditions.append(f"{colonne} = ?")
        valeurs.append(v)

    tri = _premier(params, "tri") or "-cree_le"
    if tri not in TRIS:
        return S.probleme(422, "tri_invalide", f"tri « {tri} » inconnu",
                          {"erreurs": [{"champ": "tri",
                                        "message": "valeur attendue parmi : " + ", ".join(TRIS)}]})

    ou = (" WHERE " + " AND ".join(conditions)) if conditions else ""
    total = db.execute(f"SELECT COUNT(*) n FROM intervention{ou}", valeurs).fetchone()["n"]
    # TRIS est une table blanche : aucune valeur utilisateur n'atteint le SQL.
    lignes = db.execute(
        f"SELECT * FROM intervention{ou} ORDER BY {TRIS[tri]} LIMIT ? OFFSET ?",
        valeurs + [taille, decalage]).fetchall()

    return S.json_ok(200, {
        "donnees": [S.intervention_depuis_ligne(db, l) for l in lignes],
        "pagination": S.enveloppe_pagination(page, taille, total),
    })


def lire_intervention(ctx):
    i = S.lire_intervention(ctx["db"], ctx["params"]["id"])
    if not i:
        return S.probleme(404, "intervention_introuvable",
                          f"aucune intervention {ctx['params']['id']}")
    return S.json_ok(200, i)


def creer_intervention(ctx):
    db, corps, acteur = ctx["db"], ctx["corps"], ctx["acteur"]
    if not R.a_le_droit(acteur["role"], "creer"):
        return S.probleme(403, "droits_insuffisants",
                          f"le rôle {acteur['role']} ne peut pas créer d'intervention")

    erreurs = S.valider(corps, {
        "titre": {"requis": True, "type": "string", "min": 3, "max": 200},
        "description": {"type": "string", "max": 2000},
        "client_id": {"requis": True, "type": "string"},
        "zone_code": {"requis": True, "type": "string"},
        "priorite": {"requis": True, "type": "string", "parmi": PRIORITES},
        "competences_requises": {"requis": True, "type": "array", "minItems": 1},
        "creneau_debut": {"dateHeure": True},
        "creneau_fin": {"dateHeure": True},
    })
    if erreurs:
        return S.probleme(422, "validation", "corps invalide", {"erreurs": erreurs})

    if not db.execute("SELECT 1 FROM client WHERE id = ?", (corps["client_id"],)).fetchone():
        return S.probleme(422, "validation", "client inconnu", {"erreurs": [
            {"champ": "client_id", "message": f"aucun client {corps['client_id']}"}]})
    if not db.execute("SELECT 1 FROM zone WHERE code = ?", (corps["zone_code"],)).fetchone():
        return S.probleme(422, "validation", "zone inconnue", {"erreurs": [
            {"champ": "zone_code", "message": f"aucune zone {corps['zone_code']}"}]})
    inconnues = [c for c in corps["competences_requises"]
                 if not db.execute("SELECT 1 FROM competence WHERE code = ?", (c,)).fetchone()]
    if inconnues:
        return S.probleme(422, "validation", "compétence inconnue", {"erreurs": [
            {"champ": "competences_requises", "message": f"compétence {c} inconnue"}
            for c in inconnues]})

    pb = R.verifier_creneau(corps.get("creneau_debut"), corps.get("creneau_fin"))
    if pb:
        return S.probleme(422, pb["code"], pb["detail"], {"regle": "R-08"})

    ident = S.nouvel_identifiant()
    reference = S.prochaine_reference(db)
    db.execute(
        "INSERT INTO intervention (id, reference, titre, description, client_id, zone_code, "
        "priorite, statut, technicien_id, creneau_debut, creneau_fin, motif_annulation, "
        "cree_le, close_le, sla_respecte) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, 'brouillon', NULL, ?, ?, NULL, ?, NULL, NULL)",
        (ident, reference, corps["titre"], corps.get("description"), corps["client_id"],
         corps["zone_code"], corps["priorite"], corps.get("creneau_debut"),
         corps.get("creneau_fin"), S.maintenant_iso()))
    for c in corps["competences_requises"]:
        db.execute("INSERT INTO intervention_competence VALUES (?, ?)", (ident, c))
    db.commit()
    S.journaliser(db, ident, acteur["sub"], "creation", f"priorité {corps['priorite']}")

    return S.json_ok(201, S.lire_intervention(db, ident),
                     {"Location": f"/v1/interventions/{ident}"})


def modifier_intervention(ctx):
    db, corps, acteur, ident = ctx["db"], ctx["corps"], ctx["acteur"], ctx["params"]["id"]
    if not R.a_le_droit(acteur["role"], "creer"):
        return S.probleme(403, "droits_insuffisants",
                          f"le rôle {acteur['role']} ne peut pas modifier une intervention")
    i = S.lire_intervention(db, ident)
    if not i:
        return S.probleme(404, "intervention_introuvable", f"aucune intervention {ident}")

    if i["statut"] in R.STATUTS_CLOS:
        return S.probleme(409, "intervention_close",
                          f"l'intervention est {i['statut']} et ne peut plus être modifiée",
                          {"regle": "R-05"})

    erreurs = S.valider(corps, {
        "titre": {"type": "string", "min": 3, "max": 200},
        "description": {"type": "string", "max": 2000},
        "priorite": {"type": "string", "parmi": PRIORITES},
        "competences_requises": {"type": "array", "minItems": 1},
        "creneau_debut": {"dateHeure": True},
        "creneau_fin": {"dateHeure": True},
    })
    if erreurs:
        return S.probleme(422, "validation", "corps invalide", {"erreurs": erreurs})
    if not corps:
        return S.probleme(422, "validation", "aucun champ à modifier")

    debut = corps["creneau_debut"] if "creneau_debut" in corps else i["creneau_debut"]
    fin = corps["creneau_fin"] if "creneau_fin" in corps else i["creneau_fin"]
    pb = R.verifier_creneau(debut, fin)
    if pb:
        return S.probleme(422, pb["code"], pb["detail"], {"regle": "R-08"})

    champs, valeurs = [], []
    for c in ("titre", "description", "priorite", "creneau_debut", "creneau_fin"):
        if c in corps:
            champs.append(f"{c} = ?")
            valeurs.append(corps[c])
    if champs:
        db.execute(f"UPDATE intervention SET {', '.join(champs)} WHERE id = ?",
                   valeurs + [ident])
    if corps.get("competences_requises"):
        db.execute("DELETE FROM intervention_competence WHERE intervention_id = ?", (ident,))
        for c in corps["competences_requises"]:
            db.execute("INSERT INTO intervention_competence VALUES (?, ?)", (ident, c))
    db.commit()
    S.journaliser(db, ident, acteur["sub"], "modification", ", ".join(corps.keys()))
    return S.json_ok(200, S.lire_intervention(db, ident))


def _interventions_de(db, technicien_id):
    """Interventions non closes d'un technicien — sert à R-02."""
    return [S.intervention_depuis_ligne(db, l) for l in db.execute(
        "SELECT * FROM intervention WHERE technicien_id = ? "
        "AND statut NOT IN ('terminee','annulee')", (technicien_id,)).fetchall()]


def assigner(ctx):
    db, corps, acteur, ident = ctx["db"], ctx["corps"], ctx["acteur"], ctx["params"]["id"]
    if not R.a_le_droit(acteur["role"], "assigner"):
        return S.probleme(403, "droits_insuffisants",
                          f"le rôle {acteur['role']} ne peut pas assigner")
    i = S.lire_intervention(db, ident)
    if not i:
        return S.probleme(404, "intervention_introuvable", f"aucune intervention {ident}")
    if i["statut"] in R.STATUTS_CLOS:
        return S.probleme(409, "intervention_close", f"l'intervention est {i['statut']}",
                          {"regle": "R-05"})

    erreurs = S.valider(corps, {"technicien_id": {"requis": True, "type": "string"}})
    if erreurs:
        return S.probleme(422, "validation", "corps invalide", {"erreurs": erreurs})

    t = S.lire_technicien(db, corps["technicien_id"])
    if not t:
        return S.probleme(404, "technicien_introuvable",
                          f"aucun technicien {corps['technicien_id']}")

    obstacle = R.obstacle_assignation(i, t, _interventions_de(db, t["id"]))
    if obstacle:
        extra = {"regle": obstacle["regle"], **obstacle.get("extra", {})}
        return S.probleme(409, obstacle["code"], obstacle["detail"], extra)

    db.execute("UPDATE intervention SET technicien_id = ? WHERE id = ?", (t["id"], ident))
    db.commit()
    S.journaliser(db, ident, acteur["sub"], "assignation", f"technicien {t['id']}")
    return S.json_ok(200, S.lire_intervention(db, ident))


def lister_candidats(ctx):
    db, ident = ctx["db"], ctx["params"]["id"]
    i = S.lire_intervention(db, ident)
    if not i:
        return S.probleme(404, "intervention_introuvable", f"aucune intervention {ident}")

    tous = [S.technicien_depuis_ligne(db, l) for l in
            db.execute("SELECT * FROM technicien ORDER BY nom").fetchall()]

    donnees, ecartes = [], []
    for t in tous:
        obstacle = R.obstacle_assignation(i, t, _interventions_de(db, t["id"]))
        if obstacle:
            ecartes.append({"technicien_id": t["id"], "regle": obstacle["regle"],
                            "motif": obstacle["detail"]})
        else:
            donnees.append(t)
    return S.json_ok(200, {"donnees": donnees, "ecartes": ecartes})


def changer_etat(ctx):
    db, corps, acteur, ident = ctx["db"], ctx["corps"], ctx["acteur"], ctx["params"]["id"]
    if not R.a_le_droit(acteur["role"], "transitionner"):
        return S.probleme(403, "droits_insuffisants",
                          f"le rôle {acteur['role']} ne peut pas changer d'état")
    i = S.lire_intervention(db, ident)
    if not i:
        return S.probleme(404, "intervention_introuvable", f"aucune intervention {ident}")

    erreurs = S.valider(corps, {
        "statut": {"requis": True, "type": "string", "parmi": STATUTS},
        "motif": {"type": "string", "max": 500},
    })
    if erreurs:
        return S.probleme(422, "validation", "corps invalide", {"erreurs": erreurs})

    obstacle = R.obstacle_transition(i, corps["statut"], acteur, corps.get("motif"))
    if obstacle:
        statut = 403 if obstacle["code"] == "droits_insuffisants" else 409
        extra = {"regle": obstacle["regle"], **obstacle.get("extra", {})}
        return S.probleme(statut, obstacle["code"], obstacle["detail"], extra)

    maintenant = S.maintenant_iso()
    if corps["statut"] == "terminee":
        # R-06 — le respect du délai est figé ici, une fois pour toutes.
        respecte = R.sla_respecte(i["priorite"], i["cree_le"], maintenant)
        db.execute("UPDATE intervention SET statut = ?, close_le = ?, sla_respecte = ? "
                   "WHERE id = ?", ("terminee", maintenant, 1 if respecte else 0, ident))
    elif corps["statut"] == "annulee":
        db.execute("UPDATE intervention SET statut = ?, close_le = ?, motif_annulation = ? "
                   "WHERE id = ?", ("annulee", maintenant, corps.get("motif"), ident))
    else:
        db.execute("UPDATE intervention SET statut = ? WHERE id = ?", (corps["statut"], ident))
    db.commit()

    detail = f"{i['statut']} → {corps['statut']}"
    if corps.get("motif"):
        detail += f" ({corps['motif']})"
    S.journaliser(db, ident, acteur["sub"], "transition", detail)
    return S.json_ok(200, S.lire_intervention(db, ident))


def lire_journal_intervention(ctx):
    db, ident = ctx["db"], ctx["params"]["id"]
    if not db.execute("SELECT 1 FROM intervention WHERE id = ?", (ident,)).fetchone():
        return S.probleme(404, "intervention_introuvable", f"aucune intervention {ident}")
    lignes = db.execute(
        "SELECT horodatage, acteur, action, detail FROM journal "
        "WHERE intervention_id = ? ORDER BY id", (ident,)).fetchall()
    return S.json_ok(200, {"donnees": [dict(l) for l in lignes]})


# -------------------------------------------------------------- Statistiques --


def statistiques_sla(ctx):
    db, params = ctx["db"], ctx["requete"]
    conditions, valeurs = ["statut = 'terminee'"], []
    if _premier(params, "depuis"):
        conditions.append("cree_le >= ?")
        valeurs.append(_premier(params, "depuis"))
    if _premier(params, "jusqu_a"):
        conditions.append("cree_le <= ?")
        valeurs.append(_premier(params, "jusqu_a") + "T23:59:59Z")

    lignes = db.execute(
        "SELECT priorite, sla_respecte FROM intervention WHERE " + " AND ".join(conditions),
        valeurs).fetchall()

    def agreger(ens):
        closes = len(ens)
        respectes = sum(1 for l in ens if l["sla_respecte"] == 1)
        return {"closes": closes, "respectes": respectes,
                "taux": round(respectes / closes * 100) if closes else None}

    par_priorite = {p: agreger([l for l in lignes if l["priorite"] == p]) for p in PRIORITES}
    return S.json_ok(200, {"global": agreger(lignes), "par_priorite": par_priorite})
