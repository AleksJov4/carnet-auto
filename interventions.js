// Interventions : liste, détail, saisie et photos de factures.

// Compromis entre la lisibilité des petites lignes et le poids des sauvegardes.
const COTE_PHOTO_MAX = 3200; // pixels
const QUALITE_PHOTO = 0.85;

const afficherMontant = (centimes) =>
  (centimes / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

// Accepte « 400 », « 1 234,56 » et « 89.9 ». Renvoie des centimes, ou null.
function lireMontant(texte) {
  const t = texte.replace(/[\s€]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const centimes = Math.round(Number(t) * 100);
  return centimes <= CENTIMES_MAX ? centimes : null;
}

// Ce que chacun a avancé, en centimes.
function montantsPayes(i) {
  const moi = i.payeur === "deux" ? i.centimesMoi : i.payeur === "moi" ? i.centimes : 0;
  return { moi, autre: i.centimes - moi };
}

function textePayeur(i, prenoms) {
  if (i.payeur !== "deux") return prenoms[i.payeur];
  const paye = montantsPayes(i);
  return `${prenoms.moi} (${afficherMontant(paye.moi)}) et ${prenoms.autre} (${afficherMontant(paye.autre)})`;
}

const titreIntervention = (i) => i.libelle || i.categorie;

// --- Photos ---

// Réduit la photo : l'originale d'un iPhone pèse plusieurs Mo.
async function compresserPhoto(fichier) {
  const adresse = URL.createObjectURL(fichier);
  try {
    const image = new Image();
    image.src = adresse;
    await image.decode();
    const echelle = Math.min(1, COTE_PHOTO_MAX / Math.max(image.naturalWidth, image.naturalHeight));
    const toile = document.createElement("canvas");
    toile.width = Math.max(1, Math.round(image.naturalWidth * echelle));
    toile.height = Math.max(1, Math.round(image.naturalHeight * echelle));
    const dessin = toile.getContext("2d");
    dessin.imageSmoothingQuality = "high";
    dessin.fillStyle = "#fff";
    dessin.fillRect(0, 0, toile.width, toile.height);
    dessin.drawImage(image, 0, 0, toile.width, toile.height);
    const jpeg = await new Promise((ok) => toile.toBlob(ok, "image/jpeg", QUALITE_PHOTO));
    if (!jpeg) throw new Error("Compression impossible");
    return { id: crypto.randomUUID(), octets: await jpeg.arrayBuffer() };
  } finally {
    URL.revokeObjectURL(adresse);
  }
}

function imagePhoto(photo, description) {
  const adresse = URL.createObjectURL(new Blob([photo.octets], { type: "image/jpeg" }));
  const image = el("img", { src: adresse, alt: description });
  image.onload = image.onerror = () => URL.revokeObjectURL(adresse);
  return image;
}

// --- Liste (dans l'écran d'une voiture) ---

function listeInterventions(voiture, interventions, prenoms) {
  if (!interventions.length) return el("p", { className: "note" }, "Aucune intervention pour l'instant.");
  return el("ul", { className: "liste" }, ...interventions.map((i) => {
    const details = [afficherDate(i.date)];
    if (i.km !== null) details.push(afficherKm(i.km));
    if (voiture.partagee) details.push("payé par " + textePayeur(i, prenoms));
    if (i.photos.length) details.push(compter(i.photos.length, "photo"));
    return el("li", {},
      el("a", { className: "intervention", href: `#${voiture.id}/voir/${i.id}` },
        el("strong", {}, titreIntervention(i)),
        el("strong", { className: "montant" }, afficherMontant(i.centimes)),
        el("span", { className: "note" }, details.join(" · "))));
  }));
}

// --- Détail ---

async function ecranIntervention(voiture, id) {
  const i = await lireIntervention(id);
  if (!i) return ecranVoiture(voiture);
  const [photos, prenoms] = [await lirePhotos(i.photos), await lirePrenoms()];

  const lignes = [
    ["Montant", afficherMontant(i.centimes)],
    ["Date", afficherDate(i.date)],
    ["Kilométrage", i.km === null ? "Non renseigné" : afficherKm(i.km)],
    ["Catégorie", i.categorie],
  ];
  if (voiture.partagee) lignes.push(["Payé par", textePayeur(i, prenoms)]);

  const supprimer = el("button", { type: "button", className: "large secondaire danger" }, "Supprimer");
  supprimer.onclick = async () => {
    if (!confirm(`Supprimer « ${titreIntervention(i)} » et ses photos ?`)) return;
    try {
      await supprimerIntervention(i);
      location.replace("#" + voiture.id);
    } catch (erreur) {
      console.error(erreur);
      alert("La suppression a échoué. Réessaie.");
    }
  };

  return [
    el("a", { className: "retour", href: "#" + voiture.id }, "‹ " + voiture.nom),
    el("h1", {}, titreIntervention(i)),
    el("dl", { className: "liste" }, ...lignes.map(([nom, valeur]) =>
      el("div", {}, el("dt", {}, nom), el("dd", {}, valeur)))),
    ...(photos.length ? [el("h2", {}, "Facture")] : []),
    ...photos.map((p, n) => {
      const image = imagePhoto(p, `Photo ${n + 1} de la facture`);
      image.className = "facture";
      return image;
    }),
    el("div", { className: "boutons espace" },
      supprimer,
      el("a", { className: "bouton", href: `#${voiture.id}/modifier/${i.id}` }, "Modifier")),
  ];
}

// --- Saisie ---

function champ(nom, controle, aide) {
  const etiquette = el("label", {}, nom, controle);
  if (aide) etiquette.append(el("span", { className: "note" }, aide));
  return etiquette;
}

async function ecranSaisieIntervention(voiture, id) {
  const ancienne = id ? await lireIntervention(id) : null;
  if (id && !ancienne) return ecranVoiture(voiture);
  const prenoms = await lirePrenoms();
  let photos = ancienne ? await lirePhotos(ancienne.photos) : [];
  const retour = ancienne ? `#${voiture.id}/voir/${id}` : "#" + voiture.id;

  const categorie = el("select", {}, ...CATEGORIES.map((c) => el("option", { value: c }, c)));
  const libelle = el("input", { maxLength: 100, autocomplete: "off", placeholder: "ex. Vidange et filtre à huile" });
  const montant = el("input", { inputMode: "decimal", autocomplete: "off", placeholder: "ex. 149,90" });
  const date = el("input", { type: "date", max: aujourdhui(), value: ancienne?.date ?? aujourdhui() });
  const km = el("input", { inputMode: "numeric", autocomplete: "off", placeholder: "ex. 185 000" });
  if (ancienne) {
    categorie.value = ancienne.categorie;
    libelle.value = ancienne.libelle;
    montant.value = (ancienne.centimes / 100).toFixed(2).replace(".", ",");
    km.value = ancienne.km ?? "";
  }

  // Aucun payeur choisi d'avance : une erreur ici fausserait le solde.
  const payeurs = ["moi", "autre", "deux"].map((p) =>
    el("input", { type: "radio", name: "payeur", value: p, checked: ancienne?.payeur === p }));
  const payeurChoisi = () => payeurs.find((p) => p.checked)?.value;

  // Facture payée à deux : on saisit ma part, celle de l'autre s'en déduit.
  const maPart = el("input", { inputMode: "decimal", autocomplete: "off", placeholder: "ex. 300" });
  if (ancienne?.payeur === "deux") {
    maPart.value = (ancienne.centimesMoi / 100).toFixed(2).replace(".", ",");
  }
  const resteAutre = el("p", { className: "note" });
  resteAutre.setAttribute("role", "status");
  const blocDeux = el("div", {}, champ(`Montant payé par ${prenoms.moi}`, maPart), resteAutre);

  const partValide = (part, total) => part !== null && total !== null && part > 0 && part < total;
  function afficherParts() {
    blocDeux.hidden = payeurChoisi() !== "deux";
    const total = lireMontant(montant.value);
    const part = lireMontant(maPart.value);
    resteAutre.textContent = partValide(part, total)
      ? `${prenoms.autre} a payé le reste : ${afficherMontant(total - part)}.`
      : `Le reste sera compté comme payé par ${prenoms.autre}.`;
  }
  for (const c of [...payeurs, montant, maPart]) c.addEventListener("input", afficherParts);
  afficherParts();

  const erreur = el("p", { className: "erreur" });
  erreur.setAttribute("role", "alert");
  const enregistrer = el("button", { type: "submit" }, "Enregistrer");

  // Photos
  const apercus = el("div", { className: "apercus" });
  function afficherApercus() {
    apercus.replaceChildren(...photos.map((p, n) => {
      const retirer = el("button", { type: "button", className: "supprimer" }, "Retirer");
      retirer.setAttribute("aria-label", `Retirer la photo ${n + 1}`);
      retirer.onclick = () => { photos = photos.filter((x) => x !== p); afficherApercus(); };
      return el("div", {}, imagePhoto(p, `Photo ${n + 1} de la facture`), retirer);
    }));
  }
  afficherApercus();

  const choixPhotos = el("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
  const ajouterPhotos = el("button", { type: "button", className: "large secondaire" }, "Ajouter une photo de facture");
  ajouterPhotos.onclick = () => choixPhotos.click();
  choixPhotos.onchange = async () => {
    const fichiers = [...choixPhotos.files];
    choixPhotos.value = "";
    if (!fichiers.length) return;
    erreur.textContent = "";
    enregistrer.disabled = ajouterPhotos.disabled = true;
    ajouterPhotos.textContent = "Préparation de la photo…";
    let echecs = 0;
    for (const fichier of fichiers) {
      try {
        photos.push(await compresserPhoto(fichier));
      } catch (e) {
        console.error(e);
        echecs++;
      }
    }
    if (echecs) erreur.textContent = `${compter(echecs, "photo")} illisible${echecs > 1 ? "s" : ""}. Essaie avec une capture d'écran.`;
    afficherApercus();
    ajouterPhotos.textContent = "Ajouter une photo de facture";
    enregistrer.disabled = ajouterPhotos.disabled = false;
  };

  const formulaire = el("form", { noValidate: true },
    champ("Catégorie", categorie),
    champ("Description (facultatif)", libelle),
    champ("Montant en euros", montant),
    ...(voiture.partagee ? [
      el("fieldset", {}, el("legend", {}, "Payé par"),
        ...payeurs.map((p) => el("label", { className: "choix" }, p, prenoms[p.value] ?? "Tous les deux"))),
      blocDeux,
      el("p", { className: "note" }, "Tout ce que tu notes ici est partagé à 50/50. N'y mets pas l'essence."),
    ] : []),
    champ("Date", date),
    champ("Kilométrage", km, "Laisse vide si ça n'a pas de sens, par exemple pour l'assurance."),
    el("h2", {}, "Facture"),
    apercus, ajouterPhotos, choixPhotos, erreur,
    el("div", { className: "boutons" },
      el("a", { className: "bouton secondaire", href: retour }, "Annuler"), enregistrer));

  formulaire.onsubmit = async (evenement) => {
    evenement.preventDefault();
    if (enregistrer.disabled) return; // évite un doublon si on touche deux fois

    const centimes = lireMontant(montant.value);
    const kilometres = km.value.trim() === "" ? null : lireKm(km.value);
    const payeur = voiture.partagee ? payeurChoisi() : "moi";
    const centimesMoi = payeur === "deux" ? lireMontant(maPart.value) : null;
    const probleme =
      centimes === null ? "Entre un montant en euros, par exemple 149,90."
      : !payeur ? "Choisis qui a payé."
      : payeur === "deux" && !partValide(centimesMoi, centimes)
        ? `Le montant payé par ${prenoms.moi} doit être entre 0 et le total de la facture.`
      : !date.value || date.value > aujourdhui() ? "Choisis une date qui n'est pas dans le futur."
      : km.value.trim() !== "" && kilometres === null ? "Entre un nombre entier de kilomètres, par exemple 185000."
      : "";
    erreur.textContent = probleme;
    if (probleme) return;

    enregistrer.disabled = true;
    try {
      if (kilometres !== null) {
        const autres = (await lireKilometrages(voiture.id)).filter((x) => x.id !== id);
        if (!confirmerKm(autres, date.value, kilometres)) return;
      }
      const intervention = {
        id: id ?? crypto.randomUUID(),
        voitureId: voiture.id,
        date: date.value,
        km: kilometres,
        categorie: categorie.value,
        libelle: libelle.value.trim(),
        centimes,
        payeur,
        ...(payeur === "deux" ? { centimesMoi } : {}),
        photos: photos.map((p) => p.id),
      };
      const anciennes = ancienne?.photos ?? [];
      await enregistrerIntervention(
        intervention,
        photos.filter((p) => !anciennes.includes(p.id)),
        anciennes.filter((p) => !intervention.photos.includes(p))
      );
      location.replace(retour);
    } catch (e) {
      console.error(e);
      erreur.textContent = e?.name === "QuotaExceededError"
        ? "Plus assez de place sur l'iPhone. Rien n'a été enregistré."
        : "L'enregistrement a échoué. Réessaie.";
    } finally {
      enregistrer.disabled = false;
    }
  };

  return [
    el("a", { className: "retour", href: retour }, "‹ Annuler"),
    el("h1", {}, ancienne ? "Modifier l'intervention" : "Nouvelle intervention"),
    formulaire,
  ];
}

// --- Prénoms ---

async function ecranPrenoms(voiture) {
  const actuels = await operation("readonly", (m) => m("reglages").get("prenoms"));
  const moi = el("input", { maxLength: 30, autocomplete: "off", value: actuels?.moi ?? "" });
  const autre = el("input", { maxLength: 30, autocomplete: "off", value: actuels?.autre ?? "" });
  const erreur = el("p", { className: "erreur" });
  const formulaire = el("form", { noValidate: true },
    champ("Ton prénom", moi),
    champ("Prénom de l'autre propriétaire", autre),
    erreur,
    el("button", { type: "submit", className: "large" }, "Enregistrer"));
  formulaire.onsubmit = async (evenement) => {
    evenement.preventDefault();
    try {
      await enregistrerPrenoms(moi.value.trim(), autre.value.trim());
      location.replace("#" + voiture.id);
    } catch (e) {
      console.error(e);
      erreur.textContent = "L'enregistrement a échoué. Réessaie.";
    }
  };
  return [
    el("a", { className: "retour", href: "#" + voiture.id }, "‹ " + voiture.nom),
    el("h1", {}, "Prénoms"),
    el("p", {}, "Ils servent à indiquer qui a payé. Ils restent sur ce téléphone et dans tes sauvegardes."),
    formulaire,
  ];
}
