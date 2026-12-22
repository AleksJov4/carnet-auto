// Garde une copie des fichiers de l'app pour l'ouvrir sans réseau.
// Avec du réseau, on prend toujours la version en ligne la plus récente.

const CACHE = "carnet-entretien-fichiers";
const FICHIERS = [
  "./", "index.html", "style.css", "donnees.js", "pictos.js", "interface.js",
  "sauvegarde.js", "interventions.js", "solde.js", "echeances.js", "infos.js", "app.js",
  "manifest.webmanifest", "icone-180.png", "icone-192.png", "icone-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "no-cache" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(repondre(e.request));
});

async function repondre(requete) {
  const cache = await caches.open(CACHE);
  try {
    // Au-delà de 4 secondes, on considère le réseau comme absent.
    const reponse = await fetch(requete.url, {
      cache: "no-cache",
      signal: AbortSignal.timeout(4000),
    });
    if (reponse.ok) await cache.put(requete.url, reponse.clone());
    return reponse;
  } catch (erreur) {
    const copie = await cache.match(requete.url, { ignoreSearch: true });
    if (copie) return copie;
    throw erreur;
  }
}
