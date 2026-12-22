// Interventions : liste, détail, saisie et photos de factures.

// Compromis entre la lisibilité des petites lignes et le poids des sauvegardes.
const COTE_PHOTO_MAX = 3200; // pixels
const COTE_PHOTO_VOITURE = 1200;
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

const PICTO_CATEGORIE = {
  "Entretien": "entretien", "Réparation": "reparation", "Pneus": "pneus",
  "Assurance": "assurance", "Consommables": "consommables", "Autre": "autre",
};

const titreIntervention = (i) => i.libelle || i.categorie;

// --- Photos ---

// Réduit la photo : l'originale d'un iPhone pèse plusieurs Mo.
async function compresserPhoto(fichier, coteMax = COTE_PHOTO_MAX) {
  const adresse = URL.createObjectURL(fichier);
  try {
    const image = new Image();
    image.src = adresse;
    await image.decode();
    const echelle = Math.min(1, coteMax / Math.max(image.naturalWidth, image.naturalHeight));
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

// Attend que l'image soit chargée et fixe ses proportions. Sinon la page
// s'allonge après son affichage, et l'iPhone peut refuser de défiler jusqu'en bas.
async function imagePrete(photo, description) {
  const image = imagePhoto(photo, description);
  await new Promise((fini) => {
    image.addEventListener("load", fini);
    image.addEventListener("error", fini);
  });
  image.width = image.naturalWidth;
  image.height = image.naturalHeight;
  return image;
}

// --- Onglet « Dépenses » : interventions et remboursements, par année ---

function ligneIntervention(voiture, i, prenoms) {
  const details = [afficherDate(i.date).slice(0, 5)];
  if (voiture.partagee) details.push(i.payeur === "deux" ? "à deux" : prenoms[i.payeur]);
  if (i.km !== null) details.push(afficherKm(i.km));
  if (i.photos.length) details.push(compter(i.photos.length, "photo"));
  return ligne({
    gauche: tuile(PICTO_CATEGORIE[i.categorie]),
    titre: titreIntervention(i),
    detail: details.join(" · "),
    droite: el("span", { className: "montant" }, afficherMontant(i.centimes)),
    href: `#${voiture.id}/voir/${i.id}`,
  });
}

async function ongletDepenses(voiture) {
  const prenoms = await lirePrenoms();
  const elements = [
    ...(await lireInterventions(voiture.id)).map((i) => [i, ligneIntervention]),
    ...(await lireRemboursements(voiture.id)).map((r) => [r, ligneRemboursement]),
  ].sort(([a], [b]) => parDate(a, b));
  if (!elements.length) return [el("p", { className: "vide" }, "Aucune dépense pour l'instant.")];

  const annees = [...new Set(elements.map(([x]) => x.date.slice(0, 4)))];
  return annees.flatMap((annee) => [
    titreGroupe(annee),
    groupe(...elements.filter(([x]) => x.date.startsWith(annee))
      .map(([x, enLigne]) => enLigne(voiture, x, prenoms))),
  ]);
}

// --- Détail ---

async function ecranIntervention(voiture, id) {
  const i = await lireIntervention(id);
  if (!i) return ecranVoiture(voiture);
  const [photos, prenoms] = [await lirePhotos(i.photos), await lirePrenoms()];
  const images = await Promise.all(photos.map((p, n) => imagePrete(p, `Photo ${n + 1} de la facture`)));
  for (const image of images) image.className = "facture";

  const lignes = [
    ["Montant", afficherMontant(i.centimes)],
    ["Date", afficherDate(i.date)],
    ["Kilométrage", i.km === null ? "Non renseigné" : afficherKm(i.km)],
    ["Catégorie", i.categorie],
  ];
  if (voiture.partagee) lignes.push(["Payé par", textePayeur(i, prenoms)]);

  return ecranDetail({
    voiture,
    retour: "#" + voiture.id,
    titre: titreIntervention(i),
    lignes,
    suite: images.length ? [titreGroupe("Facture"), ...images] : [],
    modifier: `#${voiture.id}/modifier/${i.id}`,
    question: `Supprimer « ${titreIntervention(i)} » et ses photos ?`,
    supprimer: () => supprimerIntervention(i),
  });
}

// --- Saisie ---

async function ecranSaisieIntervention(voiture, id) {
  const ancienne = id ? await lireIntervention(id) : null;
  if (id && !ancienne) return ecranVoiture(voiture);
  const prenoms = await lirePrenoms();
  let photos = ancienne ? await lirePhotos(ancienne.photos) : [];

  const enEuros = (centimes) => (centimes / 100).toFixed(2).replace(".", ",");
  const montant = el("input", { id: "montant", inputMode: "decimal", autocomplete: "off", placeholder: "0,00", value: ancienne ? enEuros(ancienne.centimes) : "" });
  const libelle = el("input", { id: "libelle", maxLength: 100, autocomplete: "off", placeholder: "facultatif", value: ancienne?.libelle ?? "" });
  const date = el("input", { id: "date", type: "date", max: aujourdhui(), value: ancienne?.date ?? aujourdhui() });
  const km = el("input", { id: "km", inputMode: "numeric", autocomplete: "off", placeholder: "facultatif", value: ancienne?.km ?? "" });

  const categories = CATEGORIES.map((c) =>
    el("input", { type: "radio", name: "categorie", value: c, checked: c === (ancienne?.categorie ?? CATEGORIES[0]) }));
  const grille = el("div", { className: "categories" }, ...categories.map((c) =>
    el("label", {}, c, el("span", {}, picto(PICTO_CATEGORIE[c.value], 24), c.value))));
  grille.setAttribute("role", "radiogroup");
  grille.setAttribute("aria-label", "Catégorie");

  // Facture payée à deux : on saisit ma part, celle de l'autre s'en déduit.
  const maPart = el("input", { id: "ma-part", inputMode: "decimal", autocomplete: "off", placeholder: "0,00", value: ancienne?.payeur === "deux" ? enEuros(ancienne.centimesMoi) : "" });
  const resteAutre = remarque("");
  resteAutre.setAttribute("role", "status");
  const blocDeux = el("div", { className: "a-deux" }, groupe(ligneChamp(`Payé par ${prenoms.moi}, en €`, maPart)), resteAutre);

  const partValide = (part, total) => part !== null && total !== null && part > 0 && part < total;
  function afficherParts() {
    blocDeux.hidden = payeur.valeur() !== "deux";
    const total = lireMontant(montant.value);
    const part = lireMontant(maPart.value);
    resteAutre.textContent = partValide(part, total)
      ? `${prenoms.autre} a payé le reste : ${afficherMontant(total - part)}.`
      : `Le reste sera compté comme payé par ${prenoms.autre}.`;
  }
  // Aucun payeur choisi d'avance : une erreur ici fausserait le solde.
  const payeur = segments("payeur",
    [["moi", prenoms.moi], ["autre", prenoms.autre], ["deux", "Les deux"]], ancienne?.payeur, afficherParts);
  payeur.bloc.setAttribute("aria-label", "Payé par");
  montant.oninput = maPart.oninput = afficherParts;
  afficherParts();

  // Photos
  const apercus = el("div", { className: "apercus" });
  function afficherApercus() {
    apercus.hidden = !photos.length;
    apercus.replaceChildren(...photos.map((p, n) => {
      const retirer = el("button", { type: "button", className: "lien danger" }, "Retirer");
      retirer.setAttribute("aria-label", `Retirer la photo ${n + 1}`);
      retirer.onclick = () => { photos = photos.filter((x) => x !== p); afficherApercus(); };
      return el("div", {}, imagePhoto(p, `Photo ${n + 1} de la facture`), retirer);
    }));
  }
  afficherApercus();

  const choixPhotos = el("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
  const texteAjout = el("span", {}, "Ajouter une photo de facture");
  const ajouterPhotos = ligneAction("photo", texteAjout, () => choixPhotos.click());
  choixPhotos.onchange = async () => {
    const fichiers = [...choixPhotos.files];
    choixPhotos.value = "";
    if (!fichiers.length) return;
    saisie.erreur.textContent = "";
    saisie.bouton.disabled = ajouterPhotos.disabled = true;
    texteAjout.textContent = "Préparation de la photo…";
    let echecs = 0;
    for (const fichier of fichiers) {
      try {
        photos.push(await compresserPhoto(fichier));
      } catch (e) {
        console.error(e);
        echecs++;
      }
    }
    if (echecs) saisie.erreur.textContent = `${compter(echecs, "photo")} illisible${echecs > 1 ? "s" : ""}. Essaie avec une capture d'écran.`;
    afficherApercus();
    texteAjout.textContent = "Ajouter une photo de facture";
    saisie.bouton.disabled = ajouterPhotos.disabled = false;
  };

  const kilometres = () => (km.value.trim() === "" ? null : lireKm(km.value));

  const saisie = ecranSaisie({
    voiture,
    titre: ancienne ? "Modifier" : "Dépense",
    retour: ancienne ? `#${voiture.id}/voir/${id}` : "#" + voiture.id,
    contenu: [
      el("label", { className: "grand-montant" },
        el("span", { className: "detail" }, "Montant"), el("span", {}, montant, "€")),
      grille,
      ...(voiture.partagee ? [
        titreGroupe("Payé par"), payeur.bloc, blocDeux,
        remarque("Partagé à 50/50, sauf l'essence : ne la note pas ici."),
      ] : []),
      titreGroupe("Détails"),
      groupe(ligneChamp("Description", libelle), ligneChamp("Date", date), ligneChamp("Kilométrage", km)),
      titreGroupe("Facture"),
      apercus,
      groupe(ajouterPhotos),
      choixPhotos,
    ],
    verifier() {
      const centimes = lireMontant(montant.value);
      if (centimes === null) return "Entre un montant en euros, par exemple 149,90.";
      if (voiture.partagee && !payeur.valeur()) return "Choisis qui a payé.";
      if (voiture.partagee && payeur.valeur() === "deux" && !partValide(lireMontant(maPart.value), centimes)) {
        return `Le montant payé par ${prenoms.moi} doit être entre 0 et le total de la facture.`;
      }
      if (!date.value || date.value > aujourdhui()) return "Choisis une date qui n'est pas dans le futur.";
      if (km.value.trim() !== "" && kilometres() === null) return "Entre un nombre entier de kilomètres, par exemple 185000.";
      return "";
    },
    async enregistrer() {
      if (kilometres() !== null) {
        const autres = (await lireKilometrages(voiture.id)).filter((x) => x.id !== id);
        if (!confirmerKm(autres, date.value, kilometres())) return false;
      }
      const qui = voiture.partagee ? payeur.valeur() : "moi";
      const intervention = {
        id: id ?? crypto.randomUUID(),
        voitureId: voiture.id,
        date: date.value,
        km: kilometres(),
        categorie: categories.find((c) => c.checked).value,
        libelle: libelle.value.trim(),
        centimes: lireMontant(montant.value),
        payeur: qui,
        ...(qui === "deux" ? { centimesMoi: lireMontant(maPart.value) } : {}),
        photos: photos.map((p) => p.id),
      };
      const anciennes = ancienne?.photos ?? [];
      await enregistrerIntervention(
        intervention,
        photos.filter((p) => !anciennes.includes(p.id)),
        anciennes.filter((p) => !intervention.photos.includes(p))
      );
    },
  });
  return saisie.ecran;
}

// --- Réglages d'une voiture : photo, et prénoms si elle est partagée ---

async function ecranReglages(voiture) {
  let photo = await lirePhotoVoiture(voiture.id);
  const actuels = await operation("readonly", (m) => m("reglages").get("prenoms"));
  const prenom = (id) => el("input", { id, maxLength: 30, autocomplete: "off", placeholder: "Prénom", value: actuels?.[id] ?? "" });
  const [moi, autre] = [prenom("moi"), prenom("autre")];

  const apercu = el("div", { className: "groupe apercu-voiture" });
  const texteChoix = el("span", {});
  const choix = el("input", { type: "file", accept: "image/*", hidden: true });
  const choisir = ligneAction("photo", texteChoix, () => choix.click());
  const retirer = ligneAction("corbeille", "Retirer la photo", () => { photo = null; afficherApercu(); }, true);
  function afficherApercu() {
    apercu.replaceChildren(vignette(voiture, photo));
    texteChoix.textContent = photo ? "Changer de photo" : "Choisir une photo";
    retirer.hidden = !photo;
  }
  afficherApercu();
  choix.onchange = async () => {
    const [fichier] = choix.files;
    choix.value = "";
    if (!fichier) return;
    saisie.erreur.textContent = "";
    saisie.bouton.disabled = choisir.disabled = true;
    try {
      photo = await compresserPhoto(fichier, COTE_PHOTO_VOITURE);
    } catch (e) {
      console.error(e);
      saisie.erreur.textContent = "Photo illisible. Essaie avec une capture d'écran.";
    }
    afficherApercu();
    saisie.bouton.disabled = choisir.disabled = false;
  };

  const saisie = ecranSaisie({
    voiture,
    titre: "Réglages",
    retour: "#" + voiture.id,
    contenu: [
      titreGroupe("Photo de la voiture"),
      apercu,
      groupe(choisir, retirer),
      choix,
      remarque("Elle reste sur ce téléphone et dans tes sauvegardes. Elle n'est pas publiée avec l'app."),
      ...(voiture.partagee ? [
        titreGroupe("Propriétaires"),
        groupe(ligneChamp("Toi", moi), ligneChamp("L'autre", autre)),
        remarque("Ces prénoms indiquent qui a payé. Eux aussi restent sur ce téléphone et dans tes sauvegardes."),
      ] : []),
    ],
    verifier: () => "",
    enregistrer: () => enregistrerReglages(voiture.id, photo?.octets ?? null,
      voiture.partagee ? { moi: moi.value.trim(), autre: autre.value.trim() } : null),
  });
  return saisie.ecran;
}
