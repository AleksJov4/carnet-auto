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
