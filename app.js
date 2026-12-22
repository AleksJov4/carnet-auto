// Navigation, accueil, fiche d'une voiture et relevés de kilométrage.

const VERSION = "Étape 10";
const ecran = document.getElementById("ecran");
const feuille = document.getElementById("feuille");

const estInstallee = () =>
  navigator.standalone === true ||
  matchMedia("(display-mode: standalone)").matches;

// --- Navigation ---
// L'adresse indique l'écran : #gta, #gta/echeances, #gta/voir/…, #sauvegarde

const ONGLETS = [
  { id: "", nom: "Dépenses", contenu: ongletDepenses, ajouter: "ajouter", ajout: "Ajouter une dépense" },
  { id: "echeances", nom: "Échéances", contenu: ongletEcheances, ajouter: "echeance", ajout: "Ajouter une échéance" },
  { id: "km", nom: "Km", contenu: ongletKm, ajouter: "releve", ajout: "Ajouter un relevé" },
  { id: "infos", nom: "Infos", contenu: ongletInfos, ajouter: "modifier-infos", ajout: "Modifier les infos", bouton: ["modifier", "Modifier"] },
];

function choisirEcran() {
  const [debut, action, id] = location.hash.slice(1).split("/");
  if (debut === "sauvegarde") return ecranSauvegarde();
  const voiture = VOITURES.find((v) => v.id === debut);
  if (!voiture) return ecranAccueil();
  switch (action) {
    case "ajouter": return ecranSaisieIntervention(voiture);
    case "modifier": return ecranSaisieIntervention(voiture, id);
    case "voir": return ecranIntervention(voiture, id);
    case "echeance": return ecranSaisieEcheance(voiture, id);
    case "fait": return ecranFait(voiture, id);
    case "modifier-infos": return ecranSaisieInfos(voiture);
    case "reglages": return ecranReglages(voiture);
    case "releve": return id ? ecranDetailReleve(voiture, id) : ecranReleve(voiture);
  }
  if (voiture.partagee) {
    switch (action) {
      case "recap": return ecranRecap(voiture);
      case "rembourser": return ecranRemboursement(voiture);
      case "remboursement": return ecranDetailRemboursement(voiture, id);
    }
  }
  return ecranVoiture(voiture, ONGLETS.find((o) => o.id === action));
}

let dernierAffichage = 0;

async function afficher() {
  const numero = ++dernierAffichage;
  let contenu;
  try {
    contenu = await choisirEcran();
  } catch (erreur) {
    console.error(erreur);
    contenu = [el("p", { className: "vide" },
      "Impossible de lire les données sur cet appareil. Ferme l'app puis rouvre-la.")];
  }
  // Si on a changé d'écran entre-temps, celui-ci n'est plus le bon.
  if (numero === dernierAffichage) ecran.replaceChildren(...contenu);
}

const boutonAjouter = (options, [nom, texte] = ["plus", "Ajouter"]) => {
  const bouton = el(options.href ? "a" : "button", { className: "ajouter", ...options }, picto(nom, 22), texte);
  if (options.description) bouton.setAttribute("aria-label", options.description);
  return bouton;
};

// --- Accueil ---

async function ecranAccueil() {
  const voitures = [];
  for (const voiture of VOITURES) {
    const [dernier] = await lireKilometrages(voiture.id);
    voitures.push(ligne({
      gauche: vignette(voiture, await lirePhotoVoiture(voiture.id)),
      titre: voiture.nom,
      detail: dernier ? `${afficherKm(dernier.km)} au ${afficherDate(dernier.date)}` : "Aucun kilométrage",
      droite: chevron(),
      href: "#" + voiture.id,
    }));
  }
  const aPrevoir = await lignesAPrevoir();

  return [
    el("h1", { className: "accueil" }, "Mes voitures"),
    ...(estInstallee() ? [] : [
      el("p", { className: "avis" },
        "Tu es dans le navigateur. Ajoute l'app à l'écran d'accueil et saisis tes données uniquement depuis son icône : les deux ne partagent pas leurs données."),
    ]),
    titreGroupe("À prévoir"),
    groupe(...(aPrevoir.length ? aPrevoir : [ligne({ gauche: tuile("coche"), titre: "Rien d'urgent" })])),
    titreGroupe("Garage"),
    groupe(...voitures),
    titreGroupe("Données"),
    groupe(ligne({
      gauche: tuile("sauvegarde"), titre: "Sauvegarde", detail: texteDernierExport(),
      droite: chevron(), href: "#sauvegarde",
    })),
    el("p", { className: "version" }, VERSION),
    boutonAjouter({ type: "button", onclick: ouvrirFeuille }),
  ];
}

// Feuille « Ajouter » : d'abord quelle voiture, puis quoi. Aucune voiture
// n'est choisie d'avance, pour ne pas noter une dépense sur la mauvaise.
async function ouvrirFeuille() {
  const voitures = [];
  for (const voiture of VOITURES) {
    const [dernier] = await lireKilometrages(voiture.id);
    voitures.push({ voiture, dernier, photo: await lirePhotoVoiture(voiture.id) });
  }

  function montrer(titre, contenu, retour) {
    const fermer = el("button", { type: "button", className: "fermer", onclick: () => feuille.close() }, picto("fermer", 22));
    fermer.setAttribute("aria-label", "Fermer");
    const entete = el("h2", { id: "titre-feuille", tabIndex: -1 }, titre);
    const tete = el("div", { className: "tete" }, entete, fermer);
    if (retour) {
      const bouton = el("button", { type: "button", className: "retour", onclick: retour }, picto("gauche", 22));
      bouton.setAttribute("aria-label", "Changer de voiture");
      tete.prepend(bouton);
    }
    feuille.replaceChildren(tete, contenu);
    if (!feuille.open) feuille.showModal();
    entete.focus(); // le lecteur d'écran annonce la nouvelle étape
  }

  const choisirVoiture = () => montrer("Quelle voiture ?", groupe(...voitures.map((v) => ligne({
    gauche: vignette(v.voiture, v.photo),
    titre: v.voiture.nom,
    droite: chevron(),
    onclick: () => choisirAjout(v),
  }))));

  function choisirAjout({ voiture, dernier }) {
    const lien = (nom, titre, detail, action) =>
      ligne({ gauche: tuile(nom), titre, detail, droite: chevron(), href: `#${voiture.id}/${action}` });
    montrer(voiture.nom, groupe(
      lien("depense", "Dépense", "Entretien, pneus, assurance…", "ajouter"),
      lien("kilometrage", "Kilométrage", dernier ? "Dernier : " + afficherKm(dernier.km) : "Aucun relevé", "releve"),
      lien("echeance", "Échéance", "Par date ou par km", "echeance"),
      ...(voiture.partagee ? [lien("remboursement", "Remboursement", "Entre copropriétaires", "rembourser")] : [])),
      choisirVoiture);
  }

  choisirVoiture();
}

// Toucher à côté de la feuille la ferme.
feuille.onclick = (evenement) => { if (evenement.target === feuille) feuille.close(); };

// --- Fiche d'une voiture ---

async function ecranVoiture(voiture, onglet = ONGLETS[0]) {
  const [dernier] = await lireKilometrages(voiture.id);

  const reglages = el("a", { className: "lien", href: `#${voiture.id}/reglages` }, picto("points", 24));
  reglages.setAttribute("aria-label", "Réglages de la voiture");

  const onglets = el("nav", { className: "segments" }, ...ONGLETS.map((o) => {
    const lien = el("a", { href: `#${voiture.id}${o.id && "/" + o.id}` }, el("span", {}, o.nom));
    if (o === onglet) lien.setAttribute("aria-current", "page");
    // Sans nouvelle étape dans l'historique : « retour » ramène à l'accueil.
    lien.onclick = (evenement) => { evenement.preventDefault(); location.replace(lien.href); };
    return lien;
  }));
  onglets.setAttribute("aria-label", "Rubriques");

  return [
    barre("#", "Voitures", reglages),
    el("header", { className: "voiture" },
      vignette(voiture, await lirePhotoVoiture(voiture.id)),
      el("div", {},
        el("h1", {}, voiture.nom),
        el("p", { className: "detail" },
          dernier ? `${afficherKm(dernier.km)} au ${afficherDate(dernier.date)}` : "Aucun kilométrage"))),
    ...(voiture.partagee ? [await blocSolde(voiture)] : []),
    onglets,
    ...await onglet.contenu(voiture),
    boutonAjouter({ href: `#${voiture.id}/${onglet.ajouter}`, description: onglet.ajout }, onglet.bouton),
  ];
}

// --- Relevés de kilométrage ---

async function ongletKm(voiture) {
  const releves = await lireReleves(voiture.id);
  if (!releves.length) return [el("p", { className: "vide" }, "Aucun relevé pour l'instant.")];
  return [titreGroupe("Relevés"), groupe(...releves.map((r) => ligne({
    gauche: tuile("kilometrage"),
    titre: afficherKm(r.km),
    detail: afficherDate(r.date),
    droite: chevron(),
    href: `#${voiture.id}/releve/${r.id}`,
  })))];
}

// Un compteur ne recule pas : demande confirmation si la saisie contredit
// un kilométrage déjà connu.
function confirmerKm(connus, date, km) {
  const conflit = connus.find(
    (r) => (r.date < date && r.km > km) || (r.date > date && r.km < km)
  );
  return !conflit || confirm(
    `Incohérent avec le relevé du ${afficherDate(conflit.date)} (${afficherKm(conflit.km)}). Enregistrer quand même ?`
  );
}

async function ecranReleve(voiture) {
  const connus = await lireKilometrages(voiture.id);
  const km = el("input", { id: "km", inputMode: "numeric", autocomplete: "off", placeholder: "0" });
  const date = el("input", { id: "date", type: "date", max: aujourdhui(), value: aujourdhui() });
  return ecranSaisie({
    voiture,
    titre: "Kilométrage",
    retour: `#${voiture.id}/km`,
    contenu: [
      el("label", { className: "grand-montant" },
        el("span", { className: "detail" }, "Au compteur"), el("span", {}, km, "km")),
      titreGroupe("Détails"),
      groupe(ligneChamp("Date", date)),
      ...(connus.length ? [remarque(`Dernier connu : ${afficherKm(connus[0].km)} au ${afficherDate(connus[0].date)}.`)] : []),
    ],
    verifier: () =>
      lireKm(km.value) === null ? "Entre un nombre entier de kilomètres, par exemple 185000."
      : !date.value || date.value > aujourdhui() ? "Choisis une date qui n'est pas dans le futur."
      : "",
    enregistrer: async () =>
      confirmerKm(connus, date.value, lireKm(km.value)) &&
      ajouterReleve(voiture.id, date.value, lireKm(km.value)),
  }).ecran;
}

async function ecranDetailReleve(voiture, id) {
  const r = await lireReleve(id);
  if (!r) return ecranVoiture(voiture);
  return ecranDetail({
    voiture,
    retour: `#${voiture.id}/km`,
    titre: "Relevé",
    lignes: [["Kilométrage", afficherKm(r.km)], ["Date", afficherDate(r.date)]],
    question: `Supprimer le relevé de ${afficherKm(r.km)} ?`,
    supprimer: () => supprimerReleve(r.id),
  });
}

// --- Démarrage ---

addEventListener("hashchange", async () => {
  if (feuille.open) feuille.close();
  await afficher();
  scrollTo(0, 0);
});
afficher();

// Demande au téléphone de conserver les données (il peut refuser).
navigator.storage?.persist?.().catch(() => {});

// Permet d'ouvrir l'app sans réseau.
navigator.serviceWorker?.register("sw.js").catch(console.error);
