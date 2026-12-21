// Échéances : par date, par kilométrage, ou au premier des deux atteint.

// À partir de quand une échéance est signalée comme proche.
const JOURS_AVANT = 30;
const KM_AVANT = 1000;
// Au-delà, le dernier kilométrage connu est jugé trop ancien pour s'y fier.
const JOURS_KM_ANCIEN = 30;

const MOIS_MAX = 240;

// --- Calculs ---

// Nombre de jours de `debut` à `fin`, sans effet du changement d'heure.
const joursEntre = (debut, fin) => Math.round((Date.parse(fin) - Date.parse(debut)) / 86400000);

// Le 31 janvier plus un mois donne le dernier jour de février.
function ajouterMois(date, mois) {
  const [a, m, j] = date.split("-").map(Number);
  const dernierJour = new Date(Date.UTC(a, m + mois, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + mois, Math.min(j, dernierJour))).toISOString().slice(0, 10);
}

// `kmActuel` vaut null si aucun kilométrage n'est connu.
// Renvoie le niveau ("depassee", "proche" ou "ok") et le détail à afficher.
function etatEcheance(e, kmActuel, jour) {
  const niveaux = [];
  const details = [];
  if (e.date !== null) {
    const reste = joursEntre(jour, e.date);
    niveaux.push(reste < 0 ? "depassee" : reste <= JOURS_AVANT ? "proche" : "ok");
    details.push(
      reste < 0 ? `dépassée de ${compter(-reste, "jour")}`
      : reste === 0 ? "aujourd'hui"
      : `dans ${compter(reste, "jour")}`);
  }
  if (e.km !== null) {
    if (kmActuel === null) {
      niveaux.push("ok");
      details.push("kilométrage de la voiture inconnu");
    } else {
      const reste = e.km - kmActuel;
      niveaux.push(reste <= 0 ? "depassee" : reste <= KM_AVANT ? "proche" : "ok");
      details.push(
        reste < 0 ? `dépassée de ${afficherKm(-reste)}`
        : reste === 0 ? "kilométrage atteint"
        : `dans ${afficherKm(reste)}`);
    }
  }
  const niveau = ["depassee", "proche"].find((n) => niveaux.includes(n)) ?? "ok";
  return { niveau, detail: details.join(" ou ") };
}

// Échéance suivante, comptée à partir du jour et du kilométrage où c'est fait.
const echeanceSuivante = (e, date, km) => ({
  ...e,
  date: e.repeterMois === null ? null : ajouterMois(date, e.repeterMois),
  km: e.repeterKm === null ? null : km + e.repeterKm,
});

const seRepete = (e) => e.repeterMois !== null || e.repeterKm !== null;

const NIVEAUX = ["depassee", "proche", "ok"];

// Échéances d'une voiture avec leur état, les plus urgentes d'abord.
async function lireEcheancesTriees(voitureId) {
  const [dernier] = await lireKilometrages(voitureId);
  const echeances = (await lireEcheances(voitureId))
    .map((e) => ({ ...e, etat: etatEcheance(e, dernier?.km ?? null, aujourdhui()) }))
    .sort((a, b) =>
      NIVEAUX.indexOf(a.etat.niveau) - NIVEAUX.indexOf(b.etat.niveau) ||
      (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
      (a.km ?? Infinity) - (b.km ?? Infinity) || 0);
  return { echeances, dernier };
}

// --- Affichage ---

// Résumé pour l'accueil, ou null s'il n'y a rien à signaler.
async function alerteEcheances(voitureId) {
  const { echeances } = await lireEcheancesTriees(voitureId);
  const nombre = (niveau) => echeances.filter((e) => e.etat.niveau === niveau).length;
  const [depassees, proches] = [nombre("depassee"), nombre("proche")];
  const s = (n) => (n > 1 ? "s" : "");
  const textes = [];
  if (depassees) textes.push(`${depassees} échéance${s(depassees)} dépassée${s(depassees)}`);
  if (proches) textes.push(`${proches} échéance${s(proches)} proche${s(proches)}`);
  if (!textes.length) return null;
  return el("span", { className: "alerte " + (depassees ? "depassee" : "proche") }, textes.join(", "));
}

function limites(e) {
  const textes = [];
  if (e.date !== null) textes.push("le " + afficherDate(e.date));
  if (e.km !== null) textes.push("à " + afficherKm(e.km));
  return textes.join(" ou ");
}

async function blocEcheances(voiture) {
  const { echeances, dernier } = await lireEcheancesTriees(voiture.id);
  const contenu = [
    el("h2", {}, "Échéances"),
    el("a", { className: "bouton large secondaire", href: `#${voiture.id}/echeance` }, "Ajouter une échéance"),
  ];

  if (echeances.some((e) => e.km !== null)) {
    const age = dernier ? joursEntre(dernier.date, aujourdhui()) : null;
    if (age === null || age > JOURS_KM_ANCIEN) {
      contenu.push(el("p", { className: "avis" },
        (dernier ? `Dernier kilométrage connu il y a ${age} jours. ` : "Aucun kilométrage connu. ") +
        "Ajoute un relevé, sinon les échéances en km ne sont pas fiables."));
    }
  }

  contenu.push(echeances.length
    ? el("ul", { className: "liste" }, ...echeances.map((e) =>
      el("li", {},
        el("a", { className: "echeance", href: `#${voiture.id}/echeance/${e.id}` },
          el("strong", {}, e.libelle),
          el("span", { className: "note" }, limites(e)),
          el("span", { className: "alerte " + e.etat.niveau }, e.etat.detail)),
        el("a", { className: "fait", href: `#${voiture.id}/fait/${e.id}` }, "Fait"))))
    : el("p", { className: "note" }, "Aucune échéance pour l'instant."));
  return contenu;
}

// --- Saisie ---

// Lit un champ facultatif : null s'il est vide, undefined s'il est incorrect.
function lireFacultatif(champTexte, lire) {
  if (champTexte.value.trim() === "") return null;
  return lire(champTexte.value) ?? undefined;
}

function lireMois(texte) {
  const mois = /^\s*\d{1,3}\s*$/.test(texte) ? Number(texte) : 0;
  return mois >= 1 && mois <= MOIS_MAX ? mois : null;
}

async function ecranSaisieEcheance(voiture, id) {
  const ancienne = id ? await lireEcheance(id) : null;
  if (id && !ancienne) return ecranVoiture(voiture);
  const retour = "#" + voiture.id;

  const libelle = el("input", { maxLength: 60, autocomplete: "off", placeholder: "ex. Contrôle technique", value: ancienne?.libelle ?? "" });
  const date = el("input", { type: "date", value: ancienne?.date ?? "" });
  const km = el("input", { inputMode: "numeric", autocomplete: "off", placeholder: "ex. 200 000", value: ancienne?.km ?? "" });
  const mois = el("input", { inputMode: "numeric", autocomplete: "off", placeholder: "nombre de mois", value: ancienne?.repeterMois ?? "" });
  const kmRepetes = el("input", { inputMode: "numeric", autocomplete: "off", placeholder: "nombre de km", value: ancienne?.repeterKm ?? "" });
  const erreur = el("p", { className: "erreur" });
  erreur.setAttribute("role", "alert");
  const enregistrer = el("button", { type: "submit" }, "Enregistrer");

  const formulaire = el("form", { noValidate: true },
    champ("Quoi ?", libelle),
    el("h2", {}, "Prochaine fois"),
    el("p", { className: "note" }, "Remplis la date, le kilométrage, ou les deux. Avec les deux, c'est le premier atteint qui compte."),
    champ("Date limite", date),
    champ("Kilométrage limite", km),
    el("h2", {}, "Ensuite (facultatif)"),
    el("p", { className: "note" }, "Pour que l'app calcule la fois suivante quand tu touches « Fait ». Prends les intervalles dans le carnet du constructeur."),
    champ("Tous les… mois", mois),
    champ("Tous les… km", kmRepetes),
    erreur,
    el("div", { className: "boutons" },
      el("a", { className: "bouton secondaire", href: retour }, "Annuler"), enregistrer));

  formulaire.onsubmit = async (evenement) => {
    evenement.preventDefault();
    if (enregistrer.disabled) return; // évite un doublon si on touche deux fois
    const echeance = {
      id: id ?? crypto.randomUUID(),
      voitureId: voiture.id,
      libelle: libelle.value.trim(),
      date: date.value || null,
      km: lireFacultatif(km, lireKm),
      repeterMois: lireFacultatif(mois, lireMois),
      repeterKm: lireFacultatif(kmRepetes, lireKm),
    };
    const probleme =
      !echeance.libelle ? "Donne un nom à l'échéance."
      : echeance.km === undefined ? "Entre un kilométrage limite entier, par exemple 200000."
      : echeance.date === null && echeance.km === null ? "Remplis une date limite, un kilométrage limite, ou les deux."
      : echeance.repeterMois === undefined ? `Entre un nombre de mois entre 1 et ${MOIS_MAX}.`
      : echeance.repeterKm === undefined || echeance.repeterKm === 0 ? "Entre un nombre entier de kilomètres pour la répétition."
      : echeance.repeterMois !== null && echeance.date === null ? "Pour répéter en mois, remplis aussi la date limite."
      : echeance.repeterKm !== null && echeance.km === null ? "Pour répéter en km, remplis aussi le kilométrage limite."
      : "";
    erreur.textContent = probleme;
    if (probleme) return;

    enregistrer.disabled = true;
    try {
      await enregistrerEcheance(echeance);
      location.replace(retour);
    } catch (e) {
      console.error(e);
      erreur.textContent = "L'enregistrement a échoué. Réessaie.";
      enregistrer.disabled = false;
    }
  };

  const supprimer = el("button", { type: "button", className: "large secondaire danger espace" }, "Supprimer l'échéance");
  supprimer.onclick = async () => {
    if (!confirm(`Supprimer l'échéance « ${ancienne.libelle} » ?`)) return;
    try {
      await supprimerEcheance(id);
      location.replace(retour);
    } catch (e) {
      console.error(e);
      erreur.textContent = "La suppression a échoué. Réessaie.";
    }
  };

  return [
    el("a", { className: "retour", href: retour }, "‹ Annuler"),
    el("h1", {}, ancienne ? "Modifier l'échéance" : "Nouvelle échéance"),
    formulaire,
    ...(ancienne ? [supprimer] : []),
  ];
}

// --- Échéance faite ---

async function ecranFait(voiture, id) {
  const e = await lireEcheance(id);
  if (!e) return ecranVoiture(voiture);
  const [dernier] = await lireKilometrages(voiture.id);
  const retour = "#" + voiture.id;

  const date = el("input", { type: "date", max: aujourdhui(), value: aujourdhui() });
  const km = el("input", { inputMode: "numeric", autocomplete: "off", placeholder: "ex. 185 000", value: dernier?.km ?? "" });
  const suite = el("p", { className: "message" });
  suite.setAttribute("role", "status");
  const erreur = el("p", { className: "erreur" });
  erreur.setAttribute("role", "alert");
  const valider = el("button", { type: "submit" }, "C'est fait");

  // Renvoie l'échéance suivante, ou un texte d'erreur.
  function preparer() {
    const kmFait = lireKm(km.value);
    if (!date.value || date.value > aujourdhui()) return "Choisis une date qui n'est pas dans le futur.";
    if (e.repeterKm !== null && kmFait === null) return "Entre le kilométrage au moment où c'est fait, par exemple 185000.";
    const suivante = echeanceSuivante(e, date.value, kmFait);
    return suivante.km > KM_MAX ? "Ce kilométrage est trop élevé." : suivante;
  }
  function afficherSuite() {
    const suivante = seRepete(e) ? preparer() : null;
    suite.textContent =
      suivante === null ? "Cette échéance ne se répète pas : elle sera retirée de la liste."
      : typeof suivante === "string" ? ""
      : `Prochaine fois : ${limites(suivante)}.`;
  }
  date.oninput = km.oninput = afficherSuite;
  afficherSuite();

  const formulaire = el("form", { noValidate: true },
    champ("Fait le", date),
    ...(e.repeterKm !== null ? [champ("Kilométrage à ce moment-là", km)] : []),
    suite, erreur,
    el("div", { className: "boutons" },
      el("a", { className: "bouton secondaire", href: retour }, "Annuler"), valider));

  formulaire.onsubmit = async (evenement) => {
    evenement.preventDefault();
    if (valider.disabled) return; // évite un doublon si on touche deux fois
    const suivante = preparer();
    erreur.textContent = typeof suivante === "string" ? suivante : "";
    if (erreur.textContent) return;

    valider.disabled = true;
    try {
      await (seRepete(e) ? enregistrerEcheance(suivante) : supprimerEcheance(id));
      location.replace(retour);
    } catch (e2) {
      console.error(e2);
      erreur.textContent = "L'enregistrement a échoué. Réessaie.";
      valider.disabled = false;
    }
  };

  return [
    el("a", { className: "retour", href: retour }, "‹ Annuler"),
    el("h1", {}, e.libelle),
    el("p", {}, "Ceci met seulement l'échéance à jour. Si tu as payé quelque chose, ajoute aussi l'intervention avec sa facture."),
    formulaire,
  ];
}
