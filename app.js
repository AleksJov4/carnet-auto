// Affichage et actions.

const VERSION = "Étape 1";
const ecran = document.getElementById("ecran");
const fenetre = document.getElementById("fenetre-km");
const champKm = document.getElementById("km");
const champDate = document.getElementById("date");
const erreurKm = document.getElementById("erreur-km");

// --- Petits outils ---

// Crée un élément HTML. Le texte est toujours inséré comme du texte simple.
function el(balise, options = {}, ...enfants) {
  const e = Object.assign(document.createElement(balise), options);
  e.append(...enfants);
  return e;
}

function aujourdhui() {
  const d = new Date();
  const deux = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

const afficherKm = (km) => km.toLocaleString("fr-FR") + " km";

function afficherDate(date) {
  const [a, m, j] = date.split("-");
  return `${j}/${m}/${a}`;
}

// Accepte « 185000 », « 185 000 » et « 185.000 ». Renvoie null sinon.
function lireKm(texte) {
  const t = texte.trim();
  if (!/^(\d+|\d{1,3}([\s.]\d{3})+)$/.test(t)) return null;
  const km = Number(t.replace(/[\s.]/g, ""));
  return km <= 1999999 ? km : null;
}

// Un compteur ne recule pas : cherche un relevé qui contredit la saisie.
function trouverContradiction(releves, date, km) {
  return releves.find(
    (r) => (r.date < date && r.km > km) || (r.date > date && r.km < km)
  );
}

const estInstallee = () =>
  navigator.standalone === true ||
  matchMedia("(display-mode: standalone)").matches;

// --- Écrans ---

function voitureCourante() {
  return VOITURES.find((v) => "#" + v.id === location.hash);
}

async function afficher() {
  const voiture = voitureCourante();
  try {
    const contenu = voiture ? await ecranVoiture(voiture) : await ecranAccueil();
    ecran.replaceChildren(...contenu);
  } catch (erreur) {
    console.error(erreur);
    ecran.replaceChildren(
      el("p", { className: "erreur" },
        "Impossible de lire les données sur cet appareil. Ferme l'app puis rouvre-la.")
    );
  }
}

async function ecranAccueil() {
  const contenu = [el("h1", {}, "Carnet auto")];

  if (!estInstallee()) {
    contenu.push(
      el("p", { className: "avis" },
        "Tu es dans le navigateur. Ajoute l'app à l'écran d'accueil et saisis tes données uniquement depuis son icône : les deux ne partagent pas leurs données.")
    );
  }

  for (const voiture of VOITURES) {
    const [dernier] = await lireReleves(voiture.id);
    contenu.push(
      el("a", { className: "carte", href: "#" + voiture.id },
        el("span", { className: "nom" }, voiture.nom),
        el("span", { className: "note" }, voiture.note),
        el("span", { className: "km" }, dernier ? afficherKm(dernier.km) : "Aucun relevé"),
        el("span", { className: "note" }, dernier ? "Relevé du " + afficherDate(dernier.date) : "")
      )
    );
  }

  contenu.push(
    el("p", { className: "pied" },
      VERSION + " · Version de test sans sauvegarde : n'y mets pas encore de vraies données.")
  );
  return contenu;
}

async function ecranVoiture(voiture) {
  const releves = await lireReleves(voiture.id);
  const liste = el("ul", { className: "liste" });

  for (const r of releves) {
    const supprimer = el("button", { className: "supprimer", type: "button" }, "Supprimer");
    supprimer.setAttribute("aria-label", "Supprimer le relevé du " + afficherDate(r.date));
    supprimer.onclick = async () => {
      if (!confirm(`Supprimer le relevé de ${afficherKm(r.km)} ?`)) return;
      try {
        await supprimerReleve(r.id);
      } catch (erreur) {
        console.error(erreur);
        alert("La suppression a échoué. Réessaie.");
      }
      afficher();
    };
    liste.append(
      el("li", {},
        el("div", {},
          el("strong", {}, afficherKm(r.km)),
          el("span", { className: "note" }, afficherDate(r.date))),
        supprimer)
    );
  }

  return [
    el("a", { className: "retour", href: "#" }, "‹ Mes voitures"),
    el("h1", {}, voiture.nom),
    el("button", { type: "button", className: "large", onclick: ouvrirFenetre }, "Ajouter un relevé"),
    el("h2", {}, "Kilométrage"),
    releves.length ? liste : el("p", { className: "note" }, "Aucun relevé pour l'instant."),
  ];
}

// --- Saisie d'un relevé ---

function ouvrirFenetre() {
  champKm.value = "";
  champDate.value = aujourdhui();
  champDate.max = aujourdhui();
  erreurKm.textContent = "";
  fenetre.showModal();
  champKm.focus();
}

document.getElementById("annuler-km").onclick = () => fenetre.close();

let enregistrementEnCours = false;

document.getElementById("form-km").onsubmit = async (evenement) => {
  evenement.preventDefault();
  if (enregistrementEnCours) return; // évite un doublon si on touche deux fois

  const km = lireKm(champKm.value);
  const date = champDate.value;
  if (km === null) {
    erreurKm.textContent = "Entre un nombre entier de kilomètres, par exemple 185000.";
    return;
  }
  if (!date || date > aujourdhui()) {
    erreurKm.textContent = "Choisis une date qui n'est pas dans le futur.";
    return;
  }

  enregistrementEnCours = true;
  try {
    const voiture = voitureCourante();
    const conflit = trouverContradiction(await lireReleves(voiture.id), date, km);
    if (conflit && !confirm(
      `Incohérent avec le relevé du ${afficherDate(conflit.date)} (${afficherKm(conflit.km)}). Enregistrer quand même ?`
    )) return;
    await ajouterReleve(voiture.id, date, km);
    fenetre.close();
    await afficher();
  } catch (erreur) {
    console.error(erreur);
    erreurKm.textContent = "L'enregistrement a échoué. Réessaie.";
  } finally {
    enregistrementEnCours = false;
  }
};

// --- Démarrage ---

addEventListener("hashchange", () => {
  if (fenetre.open) fenetre.close();
  scrollTo(0, 0);
  afficher();
});
afficher();

// Demande au téléphone de conserver les données (il peut refuser).
navigator.storage?.persist?.().catch(() => {});

// Permet d'ouvrir l'app sans réseau.
navigator.serviceWorker?.register("sw.js").catch(console.error);
