// Éléments d'affichage communs à tous les écrans.

// Crée un élément HTML. Le texte est toujours inséré comme du texte simple.
function el(balise, options = {}, ...enfants) {
  const e = Object.assign(document.createElement(balise), options);
  e.append(...enfants);
  return e;
}

// --- Dates, nombres ---

function aujourdhui() {
  const d = new Date();
  const deux = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

function afficherDate(date) {
  const [a, m, j] = date.split("-");
  return `${j}/${m}/${a}`;
}

// Espace insécable : le nombre et « km » restent sur la même ligne.
const afficherKm = (km) => km.toLocaleString("fr-FR") + "\u00a0km";

const compter = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

// Accepte « 185000 », « 185 000 » et « 185.000 ». Renvoie null sinon.
function lireKm(texte) {
  const t = texte.trim();
  if (!/^(\d+|\d{1,3}([\s.]\d{3})+)$/.test(t)) return null;
  const km = Number(t.replace(/[\s.]/g, ""));
  return km <= KM_MAX ? km : null;
}

// --- Morceaux d'écran ---

// Les deux voitures sont noire et grise : le nom dans la pastille évite de
// les confondre, la couleur seule n'y suffirait pas.
// Sans photo, une pastille avec leur nom la remplace.
function vignette(voiture, photo) {
  if (!photo) return el("span", { className: "vignette " + voiture.id, ariaHidden: "true" }, voiture.pastille);
  const image = imagePhoto(photo, "");
  image.className = "vignette";
  return image;
}

const tuile = (nom) => el("span", { className: "tuile" }, picto(nom));

const titreGroupe = (texte) => el("h2", {}, texte);
const groupe = (...lignes) => el("div", { className: "groupe" }, ...lignes);
const remarque = (texte) => el("p", { className: "remarque" }, texte);

// Ligne d'une liste : pictogramme, titre, détail, et ce qui va à droite.
function ligne({ gauche, titre, detail = "", droite = "", href, onclick }) {
  const contenu = [
    ...(gauche ? [gauche] : []),
    el("span", { className: "milieu" },
      el("span", { className: "titre" }, titre),
      ...(detail ? [el("span", { className: "detail" }, detail)] : [])),
    droite,
  ];
  if (href) return el("a", { className: "ligne", href }, ...contenu);
  if (onclick) return el("button", { type: "button", className: "ligne", onclick }, ...contenu);
  return el("div", { className: "ligne" }, ...contenu);
}

const chevron = () => el("span", { className: "chevron" }, picto("droite", 18));

// Action écrite en bleu (ou en rouge si elle supprime), sur toute la ligne.
function ligneAction(nom, texte, action, danger = false) {
  const contenu = [picto(nom), texte];
  const className = "ligne action" + (danger ? " danger" : "");
  return typeof action === "string"
    ? el("a", { className, href: action }, ...contenu)
    : el("button", { type: "button", className, onclick: action }, ...contenu);
}

// Ligne de formulaire : nom à gauche, saisie à droite.
const ligneChamp = (nom, controle) => el("label", { className: "ligne champ" }, el("span", {}, nom), controle);

// Choix entre quelques options, sous forme de boutons côte à côte.
function segments(nom, options, choisi, onchange) {
  const controles = options.map(([value]) =>
    el("input", { type: "radio", name: nom, value, checked: value === choisi, onchange }));
  const bloc = el("div", { className: "segments" },
    ...options.map(([, texte], n) => el("label", {}, controles[n], el("span", {}, texte))));
  bloc.setAttribute("role", "radiogroup");
  return { bloc, valeur: () => controles.find((c) => c.checked)?.value };
}

// --- Écrans types ---

function barre(retour, texteRetour, droite = "") {
  return el("nav", { className: "barre" },
    el("a", { className: "lien", href: retour }, picto("gauche", 22), texteRetour), droite);
}

// Écran de saisie : « Annuler » et « Enregistrer » restent visibles en haut,
// ainsi que le message d'erreur. `verifier` renvoie un texte d'erreur ou "".
// `enregistrer` renvoie false pour rester sur l'écran.
function ecranSaisie({ voiture, titre, retour, contenu, verifier, enregistrer }) {
  const bouton = el("button", { type: "submit", className: "lien fort" }, "Enregistrer");
  bouton.setAttribute("form", "saisie");
  const erreur = el("p", { className: "erreur" });
  erreur.setAttribute("role", "alert");

  const formulaire = el("form", { id: "saisie", noValidate: true }, ...contenu);
  formulaire.onsubmit = async (evenement) => {
    evenement.preventDefault();
    if (bouton.disabled) return; // évite un doublon si on touche deux fois
    erreur.textContent = verifier();
    if (erreur.textContent) return;
    bouton.disabled = true;
    try {
      if (await enregistrer() !== false) location.replace(retour);
    } catch (e) {
      console.error(e);
      erreur.textContent = e?.name === "QuotaExceededError"
        ? "Plus assez de place sur l'iPhone. Rien n'a été enregistré."
        : "L'enregistrement a échoué. Réessaie.";
    } finally {
      bouton.disabled = false;
    }
  };

  return {
    bouton,
    erreur,
    ecran: [
      el("nav", { className: "barre saisie" },
        el("a", { className: "lien", href: retour }, "Annuler"),
        el("h1", {}, titre, el("span", { className: "detail" }, voiture.nom)),
        bouton,
        erreur),
      formulaire,
    ],
  };
}

// Écran de consultation d'un élément, avec sa suppression.
function ecranDetail({ voiture, retour, titre, lignes, suite = [], modifier, question, supprimer }) {
  const effacer = async () => {
    if (!confirm(question)) return;
    try {
      await supprimer();
      location.replace(retour);
    } catch (e) {
      console.error(e);
      alert("La suppression a échoué. Réessaie.");
    }
  };
  return [
    barre(retour, voiture.nom),
    el("h1", {}, titre),
    el("dl", { className: "groupe" }, ...lignes.map(([nom, valeur]) =>
      el("div", { className: "ligne" }, el("dt", {}, nom), el("dd", {}, valeur)))),
    // Avant les photos : toujours à portée, quelle que soit leur longueur.
    el("div", { className: "groupe a-part" },
      ...(modifier ? [ligneAction("modifier", "Modifier", modifier)] : []),
      ligneAction("corbeille", "Supprimer", effacer, true)),
    ...suite,
  ];
}
