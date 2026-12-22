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
// Renvoie le niveau ("depassee", "proche" ou "ok"), le détail complet et sa
// partie la plus urgente.
function etatEcheance(e, kmActuel, jour) {
  const niveaux = [];
  const details = [];
  if (e.date !== null) {
    const reste = joursEntre(jour, e.date);
    niveaux.push(reste < 0 ? "depassee" : reste <= JOURS_AVANT ? "proche" : "ok");
    details.push(
      reste < 0 ? `${compter(-reste, "jour")} de retard`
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
        reste < 0 ? `${afficherKm(-reste)} de retard`
        : reste === 0 ? "kilométrage atteint"
        : `dans ${afficherKm(reste)}`);
    }
  }
  const niveau = ["depassee", "proche"].find((n) => niveaux.includes(n)) ?? "ok";
  return { niveau, detail: details.join(" ou "), urgent: details[niveaux.indexOf(niveau)] };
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

const texteEtat = (e, texte) => el("span", { className: "etat " + e.etat.niveau }, texte);

// Pour l'accueil : ce qui est dépassé ou proche, toutes voitures confondues.
async function lignesAPrevoir() {
  const urgentes = [];
  for (const voiture of VOITURES) {
    const { echeances } = await lireEcheancesTriees(voiture.id);
    urgentes.push(...echeances.filter((e) => e.etat.niveau !== "ok").map((e) => ({ e, voiture })));
  }
  return urgentes
    .sort((a, b) => NIVEAUX.indexOf(a.e.etat.niveau) - NIVEAUX.indexOf(b.e.etat.niveau))
    .map(({ e, voiture }) => ligne({
      gauche: tuile("calendrier"),
      titre: e.libelle,
      detail: voiture.nom,
      droite: texteEtat(e, e.etat.urgent),
      href: `#${voiture.id}/echeances`,
    }));
}

function limites(e) {
  const textes = [];
  if (e.date !== null) textes.push("le " + afficherDate(e.date));
  if (e.km !== null) textes.push("à " + afficherKm(e.km));
  return textes.join(" ou ");
}

async function ongletEcheances(voiture) {
  const { echeances, dernier } = await lireEcheancesTriees(voiture.id);
  if (!echeances.length) return [el("p", { className: "vide" }, "Aucune échéance pour l'instant.")];

  const contenu = [];
  if (echeances.some((e) => e.km !== null)) {
    const age = dernier ? joursEntre(dernier.date, aujourdhui()) : null;
    if (age === null || age > JOURS_KM_ANCIEN) {
      contenu.push(groupe(ligne({
        gauche: tuile("compteur"),
        titre: dernier ? `Kilométrage vieux de ${age} jours` : "Kilométrage inconnu",
        detail: "Ajoute un relevé, sinon les échéances en km ne sont pas fiables.",
        droite: chevron(),
        href: `#${voiture.id}/releve`,
      })));
    }
  }
  contenu.push(titreGroupe("À venir"), groupe(...echeances.map((e) =>
    el("div", { className: "ligne-double" },
      ligne({
        gauche: tuile("calendrier"),
        titre: e.libelle,
        detail: el("span", {}, limites(e), el("br"), texteEtat(e, e.etat.detail)),
        href: `#${voiture.id}/echeance/${e.id}`,
      }),
      el("a", { className: "pilule", href: `#${voiture.id}/fait/${e.id}` }, picto("coche", 17), "Fait")))));
  return contenu;
}

// --- Saisie ---

// Lit un champ facultatif : null s'il est vide, undefined s'il est incorrect.
function lireFacultatif(controle, lire) {
  if (controle.value.trim() === "") return null;
  return lire(controle.value) ?? undefined;
}

function lireMois(texte) {
  const mois = /^\s*\d{1,3}\s*$/.test(texte) ? Number(texte) : 0;
  return mois >= 1 && mois <= MOIS_MAX ? mois : null;
}

async function ecranSaisieEcheance(voiture, id) {
  const ancienne = id ? await lireEcheance(id) : null;
  if (id && !ancienne) return ecranVoiture(voiture);
  const retour = `#${voiture.id}/echeances`;

  const libelle = el("input", { id: "libelle", maxLength: 60, autocomplete: "off", placeholder: "ex. Contrôle technique", value: ancienne?.libelle ?? "" });
  const date = el("input", { id: "date", type: "date", value: ancienne?.date ?? "" });
  const km = el("input", { id: "km", inputMode: "numeric", autocomplete: "off", placeholder: "ex. 200 000", value: ancienne?.km ?? "" });
  const mois = el("input", { id: "mois", inputMode: "numeric", autocomplete: "off", placeholder: "jamais", value: ancienne?.repeterMois ?? "" });
  const kmRepetes = el("input", { id: "km-repetes", inputMode: "numeric", autocomplete: "off", placeholder: "jamais", value: ancienne?.repeterKm ?? "" });

  const lire = () => ({
    id: id ?? crypto.randomUUID(),
    voitureId: voiture.id,
    libelle: libelle.value.trim(),
    date: date.value || null,
    km: lireFacultatif(km, lireKm),
    repeterMois: lireFacultatif(mois, lireMois),
    repeterKm: lireFacultatif(kmRepetes, lireKm),
  });

  const supprimer = async () => {
    if (!confirm(`Supprimer l'échéance « ${ancienne.libelle} » ?`)) return;
    try {
      await supprimerEcheance(id);
      location.replace(retour);
    } catch (e) {
      console.error(e);
      saisie.erreur.textContent = "La suppression a échoué. Réessaie.";
    }
  };

  const saisie = ecranSaisie({
    voiture,
    titre: ancienne ? "Modifier" : "Échéance",
    retour,
    contenu: [
      titreGroupe("Quoi ?"),
      groupe(ligneChamp("Nom", libelle)),
      titreGroupe("Prochaine fois"),
      groupe(ligneChamp("Date limite", date), ligneChamp("Km limite", km)),
      remarque("Remplis l'un ou l'autre, ou les deux. Avec les deux, c'est le premier atteint qui compte."),
      titreGroupe("Répéter"),
      groupe(ligneChamp("Tous les… mois", mois), ligneChamp("Tous les… km", kmRepetes)),
      remarque("Facultatif. L'app calcule la fois suivante quand tu touches « Fait ». Prends les intervalles dans le carnet du constructeur."),
      ...(ancienne ? [el("div", { className: "groupe a-part" }, ligneAction("corbeille", "Supprimer l'échéance", supprimer, true))] : []),
    ],
    verifier() {
      const e = lire();
      return !e.libelle ? "Donne un nom à l'échéance."
        : e.km === undefined ? "Entre un kilométrage limite entier, par exemple 200000."
        : e.date === null && e.km === null ? "Remplis une date limite, un kilométrage limite, ou les deux."
        : e.repeterMois === undefined ? `Entre un nombre de mois entre 1 et ${MOIS_MAX}.`
        : e.repeterKm === undefined || e.repeterKm === 0 ? "Entre un nombre entier de kilomètres pour la répétition."
        : e.repeterMois !== null && e.date === null ? "Pour répéter en mois, remplis aussi la date limite."
        : e.repeterKm !== null && e.km === null ? "Pour répéter en km, remplis aussi le kilométrage limite."
        : "";
    },
    enregistrer: () => enregistrerEcheance(lire()),
  });
  return saisie.ecran;
}

// --- Échéance faite ---

async function ecranFait(voiture, id) {
  const e = await lireEcheance(id);
  if (!e) return ecranVoiture(voiture);
  const [dernier] = await lireKilometrages(voiture.id);

  const date = el("input", { id: "date", type: "date", max: aujourdhui(), value: aujourdhui() });
  const km = el("input", { id: "km", inputMode: "numeric", autocomplete: "off", placeholder: "ex. 185 000", value: dernier?.km ?? "" });
  const suite = el("p", { className: "message" });
  suite.setAttribute("role", "status");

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

  return ecranSaisie({
    voiture,
    titre: e.libelle,
    retour: `#${voiture.id}/echeances`,
    contenu: [
      titreGroupe("C'est fait"),
      groupe(ligneChamp("Date", date), ...(e.repeterKm !== null ? [ligneChamp("Kilométrage", km)] : [])),
      suite,
      remarque("Ceci met seulement l'échéance à jour. Si tu as payé quelque chose, ajoute aussi la dépense avec sa facture."),
    ],
    verifier() {
      const suivante = preparer();
      return typeof suivante === "string" ? suivante : "";
    },
    enregistrer: () => (seRepete(e) ? enregistrerEcheance(preparer()) : supprimerEcheance(id)),
  }).ecran;
}
