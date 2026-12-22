// Lecture et écriture des données sur l'appareil (IndexedDB).
// Rien n'est envoyé sur Internet.

const VOITURES = [
  { id: "gta", nom: "Alfa 147 GTA", pastille: "GTA", partagee: true },
  { id: "golf", nom: "Golf 7", pastille: "Golf", partagee: false },
];

const CATEGORIES = ["Entretien", "Réparation", "Pneus", "Assurance", "Consommables", "Autre"];

const KM_MAX = 1999999;
const CENTIMES_MAX = 9999999; // 99 999,99 €

// Un « magasin » par type de données. Les photos sont à part pour que
// l'affichage des listes n'ait pas à les charger.
const MAGASINS = ["releves", "interventions", "photos", "reglages", "remboursements", "echeances"];

let baseOuverte = null;

function ouvrirBase() {
  if (!baseOuverte) {
    baseOuverte = new Promise((ok, echec) => {
      // À augmenter à chaque nouveau magasin.
      const demande = indexedDB.open("carnet-entretien", 4);
      demande.onupgradeneeded = () => {
        // N'ajoute que ce qui manque : les données existantes restent en place.
        for (const nom of MAGASINS) {
          if (!demande.result.objectStoreNames.contains(nom)) {
            demande.result.createObjectStore(nom, { keyPath: "id" });
          }
        }
      };
      demande.onsuccess = () => {
        const base = demande.result;
        // Laisse une version plus récente de l'app mettre la base à jour.
        base.onversionchange = () => { base.close(); baseOuverte = null; };
        ok(base);
      };
      demande.onerror = () => { baseOuverte = null; echec(demande.error); };
    });
  }
  return baseOuverte;
}

// Tout ce que fait `action` réussit ensemble, ou rien n'est modifié.
async function operation(mode, action) {
  const base = await ouvrirBase();
  return new Promise((ok, echec) => {
    const transaction = base.transaction(MAGASINS, mode);
    let demande;
    // On attend la fin de la transaction : c'est là que l'écriture est acquise.
    transaction.oncomplete = () => ok(demande?.result);
    transaction.onabort = () => echec(transaction.error);
    try {
      demande = action((nom) => transaction.objectStore(nom));
    } catch (erreur) {
      transaction.abort();
      echec(erreur);
    }
  });
}

const lireTout = (nom) => operation("readonly", (m) => m(nom).getAll());

// Écrit, puis retient que le carnet a changé depuis le dernier export.
async function ecrire(action) {
  await operation("readwrite", action);
  localStorage.setItem(CLE_MODIFIE, "oui");
}

const parDate = (a, b) => b.date.localeCompare(a.date) || (b.km ?? 0) - (a.km ?? 0);

// --- Relevés de kilométrage ---

// Relevés d'une voiture, du plus récent au plus ancien.
async function lireReleves(voitureId) {
  return (await lireTout("releves")).filter((r) => r.voitureId === voitureId).sort(parDate);
}

const ajouterReleve = (voitureId, date, km) =>
  ecrire((m) => m("releves").add({ id: crypto.randomUUID(), voitureId, date, km }));

const lireReleve = (id) => operation("readonly", (m) => m("releves").get(id));

const supprimerReleve = (id) => ecrire((m) => m("releves").delete(id));

// Tous les kilométrages connus : relevés, et interventions qui en ont un.
async function lireKilometrages(voitureId) {
  const interventions = await lireInterventions(voitureId);
  return [...await lireReleves(voitureId), ...interventions.filter((i) => i.km !== null)]
    .sort(parDate);
}

// --- Interventions ---
// { id, voitureId, date, km ou null, categorie, libelle, centimes,
//   payeur: "moi", "autre" ou "deux", photos: [identifiants] }
// Si payeur vaut "deux", centimesMoi contient ce que j'ai payé ; l'autre a payé
// le reste.
// Les montants sont en centimes entiers pour éviter les erreurs d'arrondi.

async function lireInterventions(voitureId) {
  return (await lireTout("interventions")).filter((i) => i.voitureId === voitureId).sort(parDate);
}

const lireIntervention = (id) => operation("readonly", (m) => m("interventions").get(id));

async function lirePhotos(ids) {
  return Promise.all(ids.map((id) => operation("readonly", (m) => m("photos").get(id))));
}

// Enregistre l'intervention, ses nouvelles photos et retire les anciennes.
function enregistrerIntervention(intervention, nouvellesPhotos, idsPhotosRetirees) {
  return ecrire((m) => {
    m("interventions").put(intervention);
    for (const photo of nouvellesPhotos) m("photos").put(photo);
    for (const id of idsPhotosRetirees) m("photos").delete(id);
  });
}

function supprimerIntervention(intervention) {
  return ecrire((m) => {
    m("interventions").delete(intervention.id);
    for (const id of intervention.photos) m("photos").delete(id);
  });
}

// --- Photo de chaque voiture ---
// Rangée avec les photos de factures, sous un identifiant fixe.

const idPhotoVoiture = (voitureId) => "voiture-" + voitureId;

const lirePhotoVoiture = (voitureId) =>
  operation("readonly", (m) => m("photos").get(idPhotoVoiture(voitureId)));

// --- Remboursements entre copropriétaires ---
// { id, voitureId, date, centimes, de: "moi" ou "autre" }

async function lireRemboursements(voitureId) {
  return (await lireTout("remboursements")).filter((r) => r.voitureId === voitureId).sort(parDate);
}

const lireRemboursement = (id) => operation("readonly", (m) => m("remboursements").get(id));

const ajouterRemboursement = (remboursement) =>
  ecrire((m) => m("remboursements").add({ id: crypto.randomUUID(), ...remboursement }));

const supprimerRemboursement = (id) => ecrire((m) => m("remboursements").delete(id));

// --- Échéances ---
// { id, voitureId, libelle, date ou null, km ou null,
//   repeterMois ou null, repeterKm ou null }

const lireEcheances = async (voitureId) =>
  (await lireTout("echeances")).filter((e) => e.voitureId === voitureId);

const lireEcheance = (id) => operation("readonly", (m) => m("echeances").get(id));

const enregistrerEcheance = (echeance) => ecrire((m) => m("echeances").put(echeance));

const supprimerEcheance = (id) => ecrire((m) => m("echeances").delete(id));

// --- Prénoms (saisis dans l'app, jamais écrits dans le code) ---

async function lirePrenoms() {
  const p = await operation("readonly", (m) => m("reglages").get("prenoms"));
  return {
    moi: p?.moi || "Moi",
    autre: p?.autre || "L'autre propriétaire",
    complets: Boolean(p?.moi && p?.autre),
  };
}

// Réglages d'une voiture. `octets` vaut null sans photo ; `prenoms` vaut null
// si la voiture n'est pas partagée.
const enregistrerReglages = (voitureId, octets, prenoms) =>
  ecrire((m) => {
    const id = idPhotoVoiture(voitureId);
    if (octets) m("photos").put({ id, octets });
    else m("photos").delete(id);
    if (prenoms) m("reglages").put({ id: "prenoms", ...prenoms });
  });
