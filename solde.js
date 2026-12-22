// Frais partagés : solde, remboursements et récap à envoyer.

// --- Calcul ---

// Chacun doit la moitié du total, donc la dette vaut la moitié de l'écart entre
// ce que chacun a payé. Un remboursement compte, lui, en entier.
// Positif : l'autre me doit de l'argent. Négatif : c'est moi qui lui en dois.
function calculerSolde(interventions, remboursements) {
  const paye = { moi: 0, autre: 0 };
  for (const i of interventions) {
    const montants = montantsPayes(i);
    paye.moi += montants.moi;
    paye.autre += montants.autre;
  }
  const rembourse = { moi: 0, autre: 0 };
  for (const r of remboursements) rembourse[r.de] += r.centimes;

  // Un demi-centime éventuel est toujours arrondi en faveur de l'autre.
  const dette = Math.floor((paye.moi - paye.autre) / 2) + rembourse.moi - rembourse.autre;
  return {
    paye,
    centimes: Math.abs(dette),
    debiteur: dette > 0 ? "autre" : dette < 0 ? "moi" : null,
  };
}

const autrePersonne = (qui) => (qui === "moi" ? "autre" : "moi");

function titreSolde(solde, prenoms) {
  if (!solde.debiteur) return `Solde avec ${prenoms.autre}`;
  return solde.debiteur === "autre" ? `${prenoms.autre} te doit` : `Tu dois à ${prenoms.autre}`;
}

// --- Bloc affiché en haut de la fiche ---

async function blocSolde(voiture) {
  const prenoms = await lirePrenoms();
  const solde = calculerSolde(await lireInterventions(voiture.id), await lireRemboursements(voiture.id));
  return groupe(
    el("div", { className: "solde" },
      el("span", { className: "detail" }, titreSolde(solde, prenoms)),
      el("strong", {}, solde.debiteur ? afficherMontant(solde.centimes) : "Vous êtes quittes")),
    el("div", { className: "actions" },
      el("a", { className: "lien", href: `#${voiture.id}/rembourser` }, picto("remboursement", 19), "Rembourser"),
      el("a", { className: "lien", href: `#${voiture.id}/recap` }, picto("partager", 19), "Récap GTA")));
}

// --- Remboursements ---

const sensRemboursement = (r, prenoms) => `de ${prenoms[r.de]} à ${prenoms[autrePersonne(r.de)]}`;

const ligneRemboursement = (voiture, r, prenoms) => ligne({
  gauche: tuile("remboursement"),
  titre: "Remboursement",
  detail: `${afficherDate(r.date).slice(0, 5)} · ${sensRemboursement(r, prenoms)}`,
  droite: el("span", { className: "montant discret" }, afficherMontant(r.centimes)),
  href: `#${voiture.id}/remboursement/${r.id}`,
});

async function ecranDetailRemboursement(voiture, id) {
  const r = await lireRemboursement(id);
  if (!r) return ecranVoiture(voiture);
  const prenoms = await lirePrenoms();
  return ecranDetail({
    voiture,
    retour: "#" + voiture.id,
    titre: "Remboursement",
    lignes: [
      ["Montant", afficherMontant(r.centimes)],
      ["Date", afficherDate(r.date)],
      ["De", prenoms[r.de]],
      ["À", prenoms[autrePersonne(r.de)]],
    ],
    question: `Supprimer le remboursement de ${afficherMontant(r.centimes)} ?`,
    supprimer: () => supprimerRemboursement(r.id),
  });
}

async function ecranRemboursement(voiture) {
  const prenoms = await lirePrenoms();
  const solde = calculerSolde(await lireInterventions(voiture.id), await lireRemboursements(voiture.id));

  const montant = el("input", {
    id: "montant", inputMode: "decimal", autocomplete: "off", placeholder: "0,00",
    value: solde.debiteur ? (solde.centimes / 100).toFixed(2).replace(".", ",") : "",
  });
  const date = el("input", { id: "date", type: "date", max: aujourdhui(), value: aujourdhui() });
  const de = segments("de", [["moi", prenoms.moi], ["autre", prenoms.autre]], solde.debiteur);
  de.bloc.setAttribute("aria-label", "Qui a donné l'argent ?");

  return ecranSaisie({
    voiture,
    titre: "Remboursement",
    retour: "#" + voiture.id,
    contenu: [
      el("label", { className: "grand-montant" },
        el("span", { className: "detail" }, "Montant"), el("span", {}, montant, "€")),
      titreGroupe("Qui a donné l'argent ?"),
      de.bloc,
      titreGroupe("Détails"),
      groupe(ligneChamp("Date", date)),
      remarque("L'argent que l'un de vous a donné à l'autre pour rembourser sa part. Ce n'est pas une nouvelle dépense : ça fait seulement baisser la dette."),
    ],
    verifier: () =>
      !lireMontant(montant.value) ? "Entre un montant en euros, par exemple 200."
      : !de.valeur() ? "Choisis qui a donné l'argent."
      : !date.value || date.value > aujourdhui() ? "Choisis une date qui n'est pas dans le futur."
      : "",
    enregistrer: () => ajouterRemboursement({
      voitureId: voiture.id, date: date.value, centimes: lireMontant(montant.value), de: de.valeur(),
    }),
  }).ecran;
}

// --- Récap ---

function texteRecap(voiture, interventions, remboursements, prenoms) {
  const solde = calculerSolde(interventions, remboursements);
  const total = solde.paye.moi + solde.paye.autre;
  const ancienDAbord = (liste) => [...liste].reverse();
  const lignes = [`Récap ${voiture.nom} au ${afficherDate(aujourdhui())}`, "", "INTERVENTIONS"];

  if (!interventions.length) lignes.push("Aucune");
  for (const i of ancienDAbord(interventions)) {
    const km = i.km === null ? "" : ` (${afficherKm(i.km)})`;
    lignes.push(
      `• ${afficherDate(i.date)} : ${titreIntervention(i)}${km}`,
      `  ${afficherMontant(i.centimes)}, payé par ${textePayeur(i, prenoms)}`);
  }

  lignes.push("", "TOTAL",
    `Dépenses : ${afficherMontant(total)}`,
    `Payé par ${prenoms.moi} : ${afficherMontant(solde.paye.moi)}`,
    `Payé par ${prenoms.autre} : ${afficherMontant(solde.paye.autre)}`,
    `Part de chacun (50/50) : ${afficherMontant(total / 2)}`);

  if (remboursements.length) {
    lignes.push("", "REMBOURSEMENTS");
    for (const r of ancienDAbord(remboursements)) {
      lignes.push(`• ${afficherDate(r.date)} : ${afficherMontant(r.centimes)}, de ${prenoms[r.de]} à ${prenoms[autrePersonne(r.de)]}`);
    }
  }

  lignes.push("", "SOLDE", solde.debiteur
    ? `${prenoms[solde.debiteur]} doit ${afficherMontant(solde.centimes)} à ${prenoms[autrePersonne(solde.debiteur)]}`
    : `${prenoms.moi} et ${prenoms.autre} sont quittes`);
  return lignes.join("\n");
}

async function ecranRecap(voiture) {
  const prenoms = await lirePrenoms();
  const texte = texteRecap(
    voiture, await lireInterventions(voiture.id), await lireRemboursements(voiture.id), prenoms);

  const message = el("p", { className: "message" });
  message.setAttribute("role", "status");

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(texte);
      message.textContent = "Texte copié.";
    } catch (erreur) {
      console.error(erreur);
      message.textContent = "La copie a échoué. Sélectionne le texte à la main.";
    }
  };
  const partager = async () => {
    try {
      await navigator.share({ text: texte });
    } catch (erreur) {
      if (erreur.name === "AbortError") return; // partage annulé
      console.error(erreur);
      message.textContent = "Le partage a échoué. Copie le texte à la place.";
    }
  };

  return [
    barre("#" + voiture.id, voiture.nom),
    el("h1", {}, "Récap GTA"),
    ...(prenoms.complets ? [] : [groupe(ligneAction("personnes", "Saisir les prénoms pour un récap plus clair", `#${voiture.id}/reglages`))]),
    el("pre", { className: "groupe recap" }, texte),
    groupe(
      ...(navigator.share ? [ligneAction("partager", "Partager", partager)] : []),
      ligneAction("copier", "Copier le texte", copier)),
    message,
  ];
}
