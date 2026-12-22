// Onglet « Infos » : la fiche d'identité de chaque voiture.
// Les valeurs sont saisies dans l'app, jamais écrites dans le code.

// Types : "texte", "date", "km", "tel" ou "notes".
// `code` : lettres et chiffres, mis en majuscules. `copier` : bouton pour copier.
const RUBRIQUES_INFOS = [
  { titre: "Identité", champs: [
    { id: "immatriculation", nom: "Immatriculation", type: "texte", code: true, copier: true, exemple: "AA-123-AA" },
    { id: "vin", nom: "VIN", type: "texte", code: true, copier: true, exemple: "17 caractères" },
    { id: "miseEnCirculation", nom: "1re circulation", type: "date" },
    { id: "puissanceFiscale", nom: "Puissance fiscale", type: "texte", exemple: "en CV" },
  ], aide: "Sur la carte grise : immatriculation en A, VIN en E, première mise en circulation en B, puissance fiscale en P.6." },
  { titre: "Pour l'atelier", champs: [
    { id: "codeMoteur", nom: "Code moteur", type: "texte", code: true },
    { id: "huile", nom: "Huile moteur", type: "texte", exemple: "norme, litres" },
    { id: "pneus", nom: "Pneus", type: "texte", exemple: "dimensions" },
    { id: "pression", nom: "Pression", type: "texte", exemple: "avant / arrière" },
    { id: "peinture", nom: "Code peinture", type: "texte", code: true },
  ], aide: "Recopie ces valeurs depuis le carnet du constructeur ou les étiquettes de la voiture." },
  { titre: "Assurance", champs: [
    { id: "assureur", nom: "Assureur", type: "texte" },
    { id: "contrat", nom: "N° de contrat", type: "texte", copier: true },
    { id: "assistance", nom: "Assistance", type: "tel", exemple: "téléphone" },
  ] },
  { titre: "Achat", champs: [
    { id: "dateAchat", nom: "Date d'achat", type: "date" },
    { id: "kmAchat", nom: "Km à l'achat", type: "km" },
  ] },
  { titre: "Notes", champs: [{ id: "notes", nom: "Notes", type: "notes" }] },
];

const CHAMPS_INFOS = RUBRIQUES_INFOS.flatMap((r) => r.champs);
const TEXTE_INFO_MAX = 100;
const NOTES_MAX = 2000;

// --- Lecture et écriture ---
// Rangées avec les réglages : { id: "infos-gta", immatriculation, vin, … }
// Seuls les champs remplis sont présents.

const idInfos = (voitureId) => "infos-" + voitureId;

const lireInfos = async (voitureId) =>
  (await operation("readonly", (m) => m("reglages").get(idInfos(voitureId)))) ?? {};

const enregistrerInfos = (voitureId, infos) =>
  ecrire((m) => {
    const id = idInfos(voitureId);
    if (Object.keys(infos).length) m("reglages").put({ ...infos, id });
    else m("reglages").delete(id);
  });

// Pour vérifier une sauvegarde avant de l'importer.
function infosValides(infos) {
  return VOITURES.some((v) => idInfos(v.id) === infos.id) &&
    Object.entries(infos).every(([id, valeur]) => {
      if (id === "id") return true;
      const champ = CHAMPS_INFOS.find((c) => c.id === id);
      if (!champ) return false;
      if (champ.type === "km") return kmValide(valeur);
      if (champ.type === "date") return dateValide(valeur);
      return typeof valeur === "string" && valeur !== "" &&
        valeur.length <= (champ.type === "notes" ? NOTES_MAX : TEXTE_INFO_MAX);
    });
}

// --- Mise en forme ---

// « ab 123 cd » devient « AB-123-CD ». Les anciennes plaques (123 ABC 75)
// gardent leur forme.
function mettreEnFormePlaque(texte) {
  const siv = texte.match(/^([A-Z]{2})[\s-]*(\d{3})[\s-]*([A-Z]{2})$/);
  return siv ? siv.slice(1).join("-") : texte;
}

// Texte tel qu'il sera enregistré.
function nettoyerInfo(champ, texte) {
  let t = texte.trim();
  if (champ.code) t = t.toUpperCase();
  if (champ.id === "vin") t = t.replace(/[\s-]/g, "");
  if (champ.id === "immatriculation") t = mettreEnFormePlaque(t);
  return t;
}

// 17 caractères, sans I, O ni Q, exclus car confondus avec 1 et 0.
const vinValide = (vin) => /^[A-HJ-NPR-Z0-9]{17}$/.test(vin);

const afficherInfo = (champ, valeur) =>
  champ.type === "date" ? afficherDate(valeur) : champ.type === "km" ? afficherKm(valeur) : valeur;

// --- Onglet ---

function boutonCopier(champ, valeur) {
  const bouton = el("button", { type: "button", className: "copier" }, picto("copier", 19));
  bouton.setAttribute("aria-label", `Copier : ${champ.nom}`);
  bouton.onclick = async () => {
    let reussi = true;
    try {
      await navigator.clipboard.writeText(valeur);
    } catch (e) {
      console.error(e);
      reussi = false;
    }
    bouton.replaceChildren(picto(reussi ? "coche" : "fermer", 19));
    bouton.setAttribute("aria-label", reussi ? "Copié" : "La copie a échoué");
    setTimeout(() => {
      bouton.replaceChildren(picto("copier", 19));
      bouton.setAttribute("aria-label", `Copier : ${champ.nom}`);
    }, 1500);
  };
  return bouton;
}

function ligneInfo(champ, valeur) {
  if (champ.type === "notes") return el("p", { className: "notes" }, valeur);
  const texte = afficherInfo(champ, valeur);
  const contenu = champ.type === "tel"
    ? el("a", { className: "telephone", href: "tel:" + valeur.replace(/[^\d+]/g, "") }, texte)
    : texte;
  return el("div", { className: "ligne" + (champ.copier ? " a-copier" : "") },
    el("span", {}, champ.nom),
    el("span", { className: "valeur" }, contenu),
    ...(champ.copier ? [boutonCopier(champ, valeur)] : []));
}

async function ongletInfos(voiture) {
  const infos = await lireInfos(voiture.id);
  const contenu = RUBRIQUES_INFOS.flatMap(({ titre, champs }) => {
    const remplis = champs.filter((c) => infos[c.id] !== undefined);
    return remplis.length ? [titreGroupe(titre), groupe(...remplis.map((c) => ligneInfo(c, infos[c.id])))] : [];
  });
  return contenu.length ? contenu : [el("p", { className: "vide" },
    "Aucune info pour l'instant. Prends la carte grise et touche « Modifier ».")];
}

// --- Saisie ---

function controleInfo(champ, valeur) {
  const commun = { id: champ.id, value: valeur ?? "", autocomplete: "off" };
  if (champ.type === "notes") {
    const zone = el("textarea", { ...commun, rows: 5, maxLength: NOTES_MAX, placeholder: "Code autoradio, clé antivol…" });
    zone.setAttribute("aria-label", champ.nom);
    return zone;
  }
  if (champ.type === "date") return el("input", { ...commun, type: "date", max: aujourdhui() });
  return el("input", {
    ...commun,
    maxLength: TEXTE_INFO_MAX,
    placeholder: champ.exemple ?? "",
    ...(champ.type === "km" ? { inputMode: "numeric" } : {}),
    ...(champ.type === "tel" ? { type: "tel" } : {}),
    ...(champ.code ? { autocapitalize: "characters", spellcheck: false } : {}),
  });
}

async function ecranSaisieInfos(voiture) {
  const infos = await lireInfos(voiture.id);
  const controles = Object.fromEntries(CHAMPS_INFOS.map((c) => [c.id, controleInfo(c, infos[c.id])]));
  const lire = (champ) => nettoyerInfo(champ, controles[champ.id].value);

  return ecranSaisie({
    voiture,
    titre: "Infos",
    retour: `#${voiture.id}/infos`,
    contenu: [
      remarque("Tout est facultatif. Ces infos restent sur ce téléphone et dans tes sauvegardes."),
      ...RUBRIQUES_INFOS.flatMap(({ titre, champs, aide }) => [
        titreGroupe(titre),
        groupe(...champs.map((c) => (c.type === "notes" ? controles[c.id] : ligneChamp(c.nom, controles[c.id])))),
        ...(aide ? [remarque(aide)] : []),
      ]),
    ],
    verifier() {
      const vin = lire(CHAMPS_INFOS.find((c) => c.id === "vin"));
      const [circulation, achat] = [controles.miseEnCirculation.value, controles.dateAchat.value];
      return vin && vin.length !== 17 ? `Le VIN doit avoir 17 caractères, il en a ${vin.length}.`
        : vin && !vinValide(vin) ? "Le VIN ne contient que des chiffres et des lettres, jamais I, O ni Q. Vérifie les 1 et les 0."
        : circulation > aujourdhui() || achat > aujourdhui() ? "Choisis des dates qui ne sont pas dans le futur."
        : circulation && achat && achat < circulation ? "La date d'achat est avant la première mise en circulation."
        : controles.assistance.value.trim() && !/\d/.test(controles.assistance.value) ? "Entre un numéro de téléphone pour l'assistance."
        : controles.kmAchat.value.trim() && lireKm(controles.kmAchat.value) === null ? "Entre un nombre entier de kilomètres à l'achat, par exemple 85000."
        : "";
    },
    enregistrer() {
      const nouvelles = {};
      for (const champ of CHAMPS_INFOS) {
        const valeur = lire(champ);
        if (valeur) nouvelles[champ.id] = champ.type === "km" ? lireKm(valeur) : valeur;
      }
      return enregistrerInfos(voiture.id, nouvelles);
    },
  }).ecran;
}
