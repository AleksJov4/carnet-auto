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

function phraseSolde(solde, prenoms) {
  if (!solde.debiteur) return "Vous êtes quittes";
  const montant = afficherMontant(solde.centimes);
  return solde.debiteur === "autre"
    ? `${prenoms.autre} te doit ${montant}`
    : `Tu dois ${montant} à ${prenoms.autre}`;
}

// --- Bloc affiché sur la page de la voiture ---

async function blocSolde(voiture, interventions, prenoms) {
  const remboursements = await lireRemboursements(voiture.id);
  const solde = calculerSolde(interventions, remboursements);
  return [
    el("div", { className: "carte" },
      el("span", { className: "note" }, "Solde des frais partagés"),
      el("span", { className: "solde" }, phraseSolde(solde, prenoms))),
    el("a", { className: "bouton large", href: `#${voiture.id}/recap` }, "Récap GTA"),
    el("a", { className: "bouton large secondaire", href: `#${voiture.id}/rembourser` }, "Noter un remboursement"),
    ...(remboursements.length ? [
      el("h2", {}, "Remboursements"),
      el("ul", { className: "liste" }, ...remboursements.map((r) => ligneRemboursement(r, prenoms))),
    ] : []),
  ];
}

const autrePersonne = (qui) => (qui === "moi" ? "autre" : "moi");

function ligneRemboursement(r, prenoms) {
  const supprimer = el("button", { type: "button", className: "supprimer" }, "Supprimer");
  supprimer.setAttribute("aria-label", "Supprimer le remboursement du " + afficherDate(r.date));
  supprimer.onclick = async () => {
    if (!confirm(`Supprimer le remboursement de ${afficherMontant(r.centimes)} ?`)) return;
    try {
      await supprimerRemboursement(r.id);
    } catch (erreur) {
      console.error(erreur);
      alert("La suppression a échoué. Réessaie.");
    }
    afficher();
  };
  return el("li", {},
    el("div", {},
      el("strong", {}, afficherMontant(r.centimes)),
      el("span", { className: "note" },
        `${afficherDate(r.date)} · de ${prenoms[r.de]} à ${prenoms[autrePersonne(r.de)]}`)),
    supprimer);
}

// --- Saisie d'un remboursement ---

async function ecranRemboursement(voiture) {
  const prenoms = await lirePrenoms();
  const solde = calculerSolde(await lireInterventions(voiture.id), await lireRemboursements(voiture.id));
  const retour = "#" + voiture.id;

  const qui = ["moi", "autre"].map((p) =>
    el("input", { type: "radio", name: "de", value: p, checked: solde.debiteur === p }));
  const montant = el("input", {
    inputMode: "decimal", autocomplete: "off", placeholder: "ex. 200",
    value: solde.debiteur ? (solde.centimes / 100).toFixed(2).replace(".", ",") : "",
  });
  const date = el("input", { type: "date", max: aujourdhui(), value: aujourdhui() });
  const erreur = el("p", { className: "erreur" });
  erreur.setAttribute("role", "alert");
  const enregistrer = el("button", { type: "submit" }, "Enregistrer");

  const formulaire = el("form", { noValidate: true },
    el("fieldset", {}, el("legend", {}, "Qui a donné l'argent ?"),
      ...qui.map((p) => el("label", { className: "choix" }, p, prenoms[p.value]))),
    champ("Montant en euros", montant),
    champ("Date", date),
    erreur,
    el("div", { className: "boutons" },
      el("a", { className: "bouton secondaire", href: retour }, "Annuler"), enregistrer));

  formulaire.onsubmit = async (evenement) => {
    evenement.preventDefault();
    if (enregistrer.disabled) return; // évite un doublon si on touche deux fois
    const de = qui.find((p) => p.checked)?.value;
    const centimes = lireMontant(montant.value);
    const probleme =
      !de ? "Choisis qui a donné l'argent."
      : !centimes ? "Entre un montant en euros, par exemple 200."
      : !date.value || date.value > aujourdhui() ? "Choisis une date qui n'est pas dans le futur."
      : "";
    erreur.textContent = probleme;
    if (probleme) return;

    enregistrer.disabled = true;
    try {
      await ajouterRemboursement({ voitureId: voiture.id, date: date.value, centimes, de });
      location.replace(retour);
    } catch (e) {
      console.error(e);
      erreur.textContent = "L'enregistrement a échoué. Réessaie.";
      enregistrer.disabled = false;
    }
  };

  return [
    el("a", { className: "retour", href: retour }, "‹ Annuler"),
    el("h1", {}, "Remboursement"),
    el("p", {}, `L'argent que l'un de vous a donné à l'autre pour rembourser sa part, par virement ou en espèces. Ce n'est pas une nouvelle dépense : ça fait seulement baisser la dette.`),
    el("p", { className: "note" }, "En ce moment : " + phraseSolde(solde, prenoms) + "."),
    formulaire,
  ];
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

  const copier = el("button", { type: "button", className: "large secondaire" }, "Copier le texte");
  copier.onclick = async () => {
    try {
      await navigator.clipboard.writeText(texte);
      message.textContent = "Texte copié.";
    } catch (erreur) {
      console.error(erreur);
      message.textContent = "La copie a échoué. Sélectionne le texte à la main.";
    }
  };

  const partager = el("button", { type: "button", className: "large" }, "Partager");
  partager.hidden = !navigator.share;
  partager.onclick = async () => {
    try {
      await navigator.share({ text: texte });
    } catch (erreur) {
      if (erreur.name === "AbortError") return; // partage annulé
      console.error(erreur);
      message.textContent = "Le partage a échoué. Copie le texte à la place.";
    }
  };

  return [
    el("a", { className: "retour", href: "#" + voiture.id }, "‹ " + voiture.nom),
    el("h1", {}, "Récap GTA"),
    ...(prenoms.complets ? [] : [
      el("a", { className: "avis bloc", href: `#${voiture.id}/prenoms` },
        "Il manque un prénom : touche ici pour le saisir, sinon le récap sera difficile à comprendre."),
    ]),
    el("pre", { className: "recap" }, texte),
    partager, copier, message,
  ];
}
