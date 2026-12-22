// Export et import du carnet.

const CLE_EXPORT = "carnet-entretien-dernier-export";
const CLE_MODIFIE = "carnet-entretien-modifie";

// Format 1 : relevés seuls. Format 2 : + interventions, photos et prénoms.
// Format 3 : + remboursements. Format 4 : + échéances.
// Format 5 : + photo de chaque voiture, parmi les photos.
// Format 6 : + infos de chaque voiture, parmi les réglages.
// À augmenter quand le contenu du fichier change, en gardant la lecture
// des anciens formats.
const FORMAT_SAUVEGARDE = 6;

// --- Création du fichier ---

function enBase64(octets) {
  return new Promise((ok, echec) => {
    const lecteur = new FileReader();
    lecteur.onload = () => ok(lecteur.result.split(",")[1] ?? "");
    lecteur.onerror = () => echec(lecteur.error);
    lecteur.readAsDataURL(new Blob([octets]));
  });
}

function depuisBase64(texte) {
  const binaire = atob(texte);
  const octets = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);
  return octets.buffer;
}

async function creerFichierSauvegarde() {
  const donnees = {};
  await operation("readonly", (m) => {
    for (const nom of MAGASINS) {
      m(nom).getAll().onsuccess = (e) => { donnees[nom] = e.target.result; };
    }
  });

  // Assemblé par morceaux pour ne pas créer un seul texte énorme.
  const entete = JSON.stringify({
    application: "carnet-entretien",
    format: FORMAT_SAUVEGARDE,
    exporteLe: new Date().toISOString(),
    releves: donnees.releves,
    interventions: donnees.interventions,
    reglages: donnees.reglages,
    remboursements: donnees.remboursements,
    echeances: donnees.echeances,
  });
  const morceaux = [entete.slice(0, -1), ',"photos":['];
  for (const [rang, photo] of donnees.photos.entries()) {
    morceaux.push(rang ? "," : "", JSON.stringify({ id: photo.id, jpeg: await enBase64(photo.octets) }));
  }
  morceaux.push("]}");

  return {
    fichier: new File(morceaux, `carnet-auto-${aujourdhui()}.json`, { type: "application/json" }),
    contenu: donnees,
  };
}

// --- Vérification d'un fichier ---

const estObjet = (x) => x !== null && typeof x === "object";
const idValide = (x) => typeof x === "string" && x !== "";
const kmValide = (x) => Number.isInteger(x) && x >= 0 && x <= KM_MAX;
const sansDoublon = (liste) => new Set(liste).size === liste.length;

function dateValide(texte) {
  if (typeof texte !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texte)) return false;
  const d = new Date(texte + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().startsWith(texte);
}

const releveValide = (r) =>
  estObjet(r) && idValide(r.id) && VOITURES.some((v) => v.id === r.voitureId) &&
  dateValide(r.date) && kmValide(r.km);

const interventionValide = (i) =>
  estObjet(i) && idValide(i.id) && VOITURES.some((v) => v.id === i.voitureId) &&
  dateValide(i.date) && (i.km === null || kmValide(i.km)) &&
  CATEGORIES.includes(i.categorie) && typeof i.libelle === "string" &&
  Number.isInteger(i.centimes) && i.centimes >= 0 && i.centimes <= CENTIMES_MAX &&
  (["moi", "autre"].includes(i.payeur) || (
    i.payeur === "deux" && VOITURES.some((v) => v.id === i.voitureId && v.partagee) &&
    Number.isInteger(i.centimesMoi) && i.centimesMoi > 0 && i.centimesMoi < i.centimes)) &&
  Array.isArray(i.photos) && i.photos.every(idValide);

const remboursementValide = (r) =>
  estObjet(r) && idValide(r.id) && VOITURES.some((v) => v.id === r.voitureId && v.partagee) &&
  dateValide(r.date) && Number.isInteger(r.centimes) && r.centimes > 0 &&
  r.centimes <= CENTIMES_MAX && ["moi", "autre"].includes(r.de);

const echeanceValide = (e) =>
  estObjet(e) && idValide(e.id) && VOITURES.some((v) => v.id === e.voitureId) &&
  typeof e.libelle === "string" && e.libelle !== "" &&
  (e.date === null || dateValide(e.date)) && (e.km === null || kmValide(e.km)) &&
  (e.date !== null || e.km !== null) &&
  (e.repeterMois === null || (e.date !== null && Number.isInteger(e.repeterMois) &&
    e.repeterMois >= 1 && e.repeterMois <= MOIS_MAX)) &&
  (e.repeterKm === null || (e.km !== null && kmValide(e.repeterKm) && e.repeterKm > 0));

const reglageValide = (r) =>
  estObjet(r) && (r.id === "prenoms"
    ? typeof r.moi === "string" && typeof r.autre === "string"
    : infosValides(r));

function lirePhotoSauvegardee(p) {
  if (!estObjet(p) || !idValide(p.id) || typeof p.jpeg !== "string") return null;
  try {
    const octets = depuisBase64(p.jpeg);
    const debut = new Uint8Array(octets, 0, Math.min(2, octets.byteLength));
    return debut[0] === 0xff && debut[1] === 0xd8 ? { id: p.id, octets } : null;
  } catch {
    return null;
  }
}

// Vérifie tout le fichier avant de toucher aux données.
// Lève une erreur dont le message peut être montré tel quel.
function lireSauvegarde(texte) {
  let brut;
  try {
    brut = JSON.parse(texte);
  } catch {
    throw new Error("Ce fichier est abîmé ou n'est pas une sauvegarde du carnet.");
  }
  if (brut?.application !== "carnet-entretien") {
    throw new Error("Ce fichier n'est pas une sauvegarde du carnet.");
  }
  if (brut.format > FORMAT_SAUVEGARDE) {
    throw new Error("Cette sauvegarde vient d'une version plus récente de l'app. Mets l'app à jour d'abord.");
  }

  const incorrecte = new Error("Cette sauvegarde contient des données incorrectes.");
  if (!Number.isInteger(brut.format) || brut.format < 1 || isNaN(new Date(brut.exporteLe))) throw incorrecte;
  if (brut.format === 1) Object.assign(brut, { interventions: [], photos: [], reglages: [] });
  if (brut.format < 3) brut.remboursements = [];
  if (brut.format < 4) brut.echeances = [];

  const { exporteLe, releves, interventions, reglages, remboursements, echeances } = brut;
  if (![releves, interventions, reglages, remboursements, echeances, brut.photos].every(Array.isArray)) throw incorrecte;
  const photos = brut.photos.map(lirePhotoSauvegardee);
  if (
    !releves.every(releveValide) || !interventions.every(interventionValide) ||
    !reglages.every(reglageValide) || !remboursements.every(remboursementValide) ||
    !echeances.every(echeanceValide) || photos.includes(null)
  ) throw incorrecte;

  // Chaque photo de facture appartient à une seule intervention, et aucune ne
  // manque. Les photos des voitures sont facultatives.
  const attendues = interventions.flatMap((i) => i.photos);
  const presentes = new Set(photos.map((p) => p.id));
  const photosVoitures = VOITURES.filter((v) => presentes.has(idPhotoVoiture(v.id))).length;
  if (
    ![releves, interventions, reglages, remboursements, echeances, photos].every((l) => sansDoublon(l.map((x) => x.id))) ||
    !sansDoublon(attendues) || attendues.length + photosVoitures !== photos.length ||
    !attendues.every((id) => presentes.has(id))
  ) throw incorrecte;

  return { exporteLe, releves, interventions, photos, reglages, remboursements, echeances };
}

// Remplace tout en une seule opération : si elle échoue, rien ne change.
async function remplacerDonnees(sauvegarde) {
  await operation("readwrite", (m) => {
    for (const nom of MAGASINS) {
      m(nom).clear();
      for (const element of sauvegarde[nom]) m(nom).add(element);
    }
  });
  localStorage.removeItem(CLE_MODIFIE); // le carnet est identique au fichier
}

// --- Écran ---

function texteDernierExport() {
  const date = localStorage.getItem(CLE_EXPORT);
  if (!date) return "Aucun export";
  return localStorage.getItem(CLE_MODIFIE)
    ? "Modifié depuis l'export du " + afficherDate(date)
    : "Dernier export : " + afficherDate(date);
}

const resumer = (d) =>
  [compter(d.releves.length, "relevé"), compter(d.interventions.length, "intervention"),
    compter(d.remboursements.length, "remboursement"), compter(d.echeances.length, "échéance"),
    compter(d.photos.length, "photo"),
    compter(d.reglages.filter((r) => r.id !== "prenoms").length, "fiche") + " d'infos"].join(", ");

async function ecranSauvegarde() {
  // Le fichier est préparé d'avance : l'iPhone n'ouvre la feuille de partage
  // que si elle est demandée juste après le toucher.
  const { fichier, contenu } = await creerFichierSauvegarde();
  const taille = (fichier.size / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 });

  const message = el("p", { className: "message" });
  message.setAttribute("role", "status");
  const dernierExport = el("span", {}, texteDernierExport());

  const exporter = async () => {
    try {
      if (navigator.canShare?.({ files: [fichier] })) {
        await navigator.share({ files: [fichier] });
      } else {
        telecharger(fichier);
      }
    } catch (erreur) {
      if (erreur.name === "AbortError") {
        message.textContent = "Export annulé.";
      } else {
        console.error(erreur);
        message.textContent = "L'export a échoué. Réessaie.";
      }
      return;
    }
    localStorage.setItem(CLE_EXPORT, aujourdhui());
    localStorage.removeItem(CLE_MODIFIE);
    dernierExport.textContent = texteDernierExport();
    message.textContent = "Vérifie que le fichier est bien là où tu l'as envoyé.";
  };

  const choix = el("input", { type: "file", accept: ".json,application/json", hidden: true });
  choix.onchange = async () => {
    const choisi = choix.files[0];
    if (!choisi) return;

    let nouvelle;
    try {
      nouvelle = lireSauvegarde(await choisi.text());
    } catch (erreur) {
      message.textContent = erreur.message + " Rien n'a été modifié.";
      return;
    } finally {
      choix.value = ""; // permet de reprendre le même fichier ensuite
    }

    const du = new Date(nouvelle.exporteLe).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    if (!confirm(
      `Sauvegarde du ${du} : ${resumer(nouvelle)}.\n` +
      `Elle remplacera TOUT le carnet actuel (${resumer(contenu)}). Continuer ?`
    )) {
      message.textContent = "Import annulé. Rien n'a été modifié.";
      return;
    }

    try {
      await remplacerDonnees(nouvelle);
    } catch (erreur) {
      console.error(erreur);
      message.textContent = "L'import a échoué. Rien n'a été modifié.";
      return;
    }
    await afficher();
    const confirmation = ecran.querySelector(".message");
    if (confirmation) confirmation.textContent = `Import terminé : ${resumer(nouvelle)}.`;
  };

  return [
    barre("#", "Voitures"),
    el("h1", {}, "Sauvegarde"),
    titreGroupe("Exporter"),
    groupe(
      ligne({ gauche: tuile("sauvegarde"), titre: dernierExport, detail: `Fichier de ${taille} Mo` }),
      ligneAction("partager", "Exporter mes données", exporter)),
    remarque(`Le carnet contient ${resumer(contenu)}, uniquement sur ce téléphone. Exporte-le après chaque saisie importante et range le fichier ailleurs, par exemple dans iCloud Drive.`),
    titreGroupe("Restaurer"),
    groupe(ligneAction("restaurer", "Importer une sauvegarde", () => choix.click())),
    remarque("L'import remplace tout le carnet. En cas de doute, exporte d'abord les données actuelles."),
    choix,
    message,
  ];
}

function telecharger(fichier) {
  const adresse = URL.createObjectURL(fichier);
  el("a", { href: adresse, download: fichier.name }).click();
  setTimeout(() => URL.revokeObjectURL(adresse), 60000);
}
