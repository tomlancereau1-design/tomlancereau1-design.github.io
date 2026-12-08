// Aucun secret ici : la sécurité est assurée par les règles Supabase (admin.sql).
if (window.top !== window.self) { document.body.textContent = ""; throw new Error("Affichage en cadre refusé"); }

// persistSession: false => rien n'est gardé dans le navigateur (les jeux partagent le même localStorage)
const db = supabase.createClient("https://pzaxgimbvztmhnecbzkp.supabase.co", "sb_publishable_4Ityn4soX0fCHmu4Je9E4A_Mx60OO93",
    { auth: { persistSession: false } });
const $ = id => document.getElementById(id);
const dire = texte => $("etat").textContent = texte;
const ok = ({ data, error }) => { if (error) throw error; return data; };
const el = (nom, texte) => Object.assign(document.createElement(nom), { textContent: texte ?? "" });
let facteur;

$("connexion").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target;
    try {
        dire("Connexion…");
        ok(await db.auth.signInWithPassword({ email: f.email.value, password: f.mdp.value }));
        f.reset();
        const facteurs = ok(await db.auth.mfa.listFactors());
        facteur = facteurs.totp[0]?.id;
        if (!facteur) {
            for (const x of facteurs.all.filter(x => x.status === "unverified"))
                ok(await db.auth.mfa.unenroll({ factorId: x.id }));
            const nouveau = ok(await db.auth.mfa.enroll({ factorType: "totp" }));
            facteur = nouveau.id;
            $("qr").src = nouveau.totp.qr_code;
            $("secret").textContent = nouveau.totp.secret;
            $("inscription").hidden = false;
        }
        f.hidden = true;
        $("double").hidden = false;
        dire("");
    } catch (err) { dire("Connexion refusée : " + err.message); }
});

$("double").addEventListener("submit", async e => {
    e.preventDefault();
    try {
        ok(await db.auth.mfa.challengeAndVerify({ factorId: facteur, code: e.target.code.value }));
        e.target.reset();
        e.target.hidden = true;
        $("qr").removeAttribute("src");
        $("secret").textContent = "";
        $("espace").hidden = false;
        await charger();
    } catch (err) { dire("Code refusé : " + err.message); }
});

async function charger() {
    try {
        dire("Chargement…");
        const retours = ok(await db.from("neon_retours").select("*").order("cree_le"));
        $("liste").replaceChildren(...retours.map(carte));
        dire(retours.length ? retours.length + " demande(s) à traiter" : "Rien à traiter.");
        await menage(retours);
    } catch (err) { dire("Erreur : " + err.message); }
}

// Les textes des visiteurs passent uniquement par textContent : aucun code ne peut s'exécuter
function carte(r) {
    const a = el("article");
    const type = { idee: "Idée de jeu", retour: "Retour", bug: "Bug" }[r.type];
    a.append(el("strong", type + " de " + (r.pseudo || "Anonyme")), el("br"),
        el("small", new Date(r.cree_le).toLocaleString("fr-FR") + (r.abonnement ? "" : " (ne peut pas être prévenu)")),
        el("p", r.message));
    if (r.image) {
        const img = el("img");
        img.alt = "Capture jointe";
        a.append(img);
        db.storage.from("neon-captures").download(r.image)
            .then(({ data }) => data ? img.src = URL.createObjectURL(data) : img.alt = "Capture introuvable");
    }
    for (const [texte, accepte] of [["Appliqué", true], ["Refusé", false]]) {
        const case_ = Object.assign(el("input"), { type: "checkbox" });
        const label = el("label");
        label.append(case_, " " + texte);
        case_.addEventListener("change", () => repondre(r, accepte, case_, a));
        a.append(label);
    }
    return a;
}

async function repondre(r, accepte, case_, a) {
    if (!confirm(`Marquer comme « ${accepte ? "appliqué" : "refusé"} » et supprimer ce message ?`)) {
        case_.checked = false;
        return;
    }
    try {
        const prevenu = ok(await db.rpc("neon_repondre", { p_id: r.id, p_accepte: accepte }));
        a.remove();
        if (r.image) ok(await db.storage.from("neon-captures").remove([r.image]));
        dire(prevenu ? "Réponse envoyée." : "Supprimé (cette personne n’avait pas activé les notifications).");
    } catch (err) { case_.checked = false; dire("Erreur : " + err.message); }
}

// supprime les captures de plus d'une heure qui ne sont liées à aucun message
async function menage(retours) {
    const fichiers = ok(await db.storage.from("neon-captures").list("", { limit: 1000 }));
    const utiles = new Set(retours.map(r => r.image));
    const orphelins = fichiers.filter(f => !utiles.has(f.name) && Date.now() - new Date(f.created_at) > 3600e3);
    if (orphelins.length) await db.storage.from("neon-captures").remove(orphelins.map(f => f.name));
}

for (const onglet of document.querySelectorAll("[data-onglet]"))
    onglet.addEventListener("click", () => {
        for (const o of document.querySelectorAll("[data-onglet]")) {
            o.setAttribute("aria-pressed", o === onglet);
            $(o.dataset.onglet).hidden = o !== onglet;
        }
        dire("");
    });

$("annonce").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, bouton = f.querySelector("button");
    const titre = f.titre.value.trim(), texte = f.texte.value.trim();
    if (!confirm(`Envoyer à TOUS les abonnés ?\n\n${titre}\n${texte}`)) return;
    bouton.disabled = true; // évite un double envoi
    try {
        ok(await db.rpc("neon_annoncer", { p_titre: titre, p_texte: texte }));
        f.reset();
        dire("Annonce envoyée à OneSignal.");
    } catch (err) { dire("Erreur : " + err.message); }
    bouton.disabled = false;
});

const sortir = () => location.reload();
$("sortir").addEventListener("click", sortir);
$("actualiser").addEventListener("click", charger);
// déconnexion après 15 minutes d'inactivité
let minuteur;
for (const ev of ["pointerdown", "keydown", "load"])
    addEventListener(ev, () => { clearTimeout(minuteur); minuteur = setTimeout(sortir, 15 * 60e3); });
