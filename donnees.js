// Lecture et écriture des données sur l'appareil (IndexedDB).
// Rien n'est envoyé sur Internet.

const VOITURES = [
  { id: "gta", nom: "Alfa 147 GTA", note: "Frais partagés à 50/50" },
  { id: "golf", nom: "Golf 7", note: "" },
];

let baseOuverte = null;

function ouvrirBase() {
  if (!baseOuverte) {
    baseOuverte = new Promise((ok, echec) => {
      const demande = indexedDB.open("carnet-entretien", 1);
      demande.onupgradeneeded = () => {
        demande.result.createObjectStore("releves", { keyPath: "id" });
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

async function operation(mode, action) {
  const base = await ouvrirBase();
  return new Promise((ok, echec) => {
    const transaction = base.transaction("releves", mode);
    const demande = action(transaction.objectStore("releves"));
    // On attend la fin de la transaction : c'est là que l'écriture est acquise.
    transaction.oncomplete = () => ok(demande.result);
    transaction.onerror = () => echec(transaction.error);
    transaction.onabort = () => echec(transaction.error);
  });
}

// Relevés d'une voiture, du plus récent au plus ancien.
async function lireReleves(voitureId) {
  const tous = await operation("readonly", (t) => t.getAll());
  return tous
    .filter((r) => r.voitureId === voitureId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.km - a.km);
}

function ajouterReleve(voitureId, date, km) {
  const releve = { id: crypto.randomUUID(), voitureId, date, km };
  return operation("readwrite", (t) => t.add(releve));
}

function supprimerReleve(id) {
  return operation("readwrite", (t) => t.delete(id));
}

// --- Sauvegarde ---

// À augmenter quand le contenu du fichier change.
const FORMAT_SAUVEGARDE = 1;

async function creerSauvegarde() {
  return {
    application: "carnet-entretien",
    format: FORMAT_SAUVEGARDE,
    exporteLe: new Date().toISOString(),
    releves: await operation("readonly", (t) => t.getAll()),
  };
}

function dateValide(texte) {
  if (typeof texte !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texte)) return false;
  const d = new Date(texte + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().startsWith(texte);
}

function releveValide(r) {
  return r !== null && typeof r === "object" &&
    typeof r.id === "string" && r.id !== "" &&
    VOITURES.some((v) => v.id === r.voitureId) &&
    dateValide(r.date) &&
    Number.isInteger(r.km) && r.km >= 0 && r.km <= 1999999;
}

// Vérifie tout le fichier avant de toucher aux données.
// Lève une erreur dont le message peut être montré tel quel.
function lireSauvegarde(texte) {
  let contenu;
  try {
    contenu = JSON.parse(texte);
  } catch {
    throw new Error("Ce fichier est abîmé ou n'est pas une sauvegarde du carnet.");
  }
  if (contenu?.application !== "carnet-entretien") {
    throw new Error("Ce fichier n'est pas une sauvegarde du carnet.");
  }
  if (contenu.format > FORMAT_SAUVEGARDE) {
    throw new Error("Cette sauvegarde vient d'une version plus récente de l'app. Mets l'app à jour d'abord.");
  }
  const { releves } = contenu;
  if (
    !Number.isInteger(contenu.format) || contenu.format < 1 ||
    isNaN(new Date(contenu.exporteLe)) ||
    !Array.isArray(releves) || !releves.every(releveValide) ||
    new Set(releves.map((r) => r.id)).size !== releves.length
  ) {
    throw new Error("Cette sauvegarde contient des données incorrectes.");
  }
  return contenu;
}

// Remplace tout en une seule opération : si elle échoue, rien ne change.
function remplacerDonnees(sauvegarde) {
  return operation("readwrite", (t) => {
    const demande = t.clear();
    for (const { id, voitureId, date, km } of sauvegarde.releves) {
      t.add({ id, voitureId, date, km });
    }
    return demande;
  });
}
