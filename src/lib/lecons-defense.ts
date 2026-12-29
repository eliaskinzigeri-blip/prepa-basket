// Leçons de défense : tu es un défenseur (« D2 »), tu lis l'attaque et tu vas à la bonne place. L'attaque punit ensuite ton choix.
import { PANIER } from "./sim";
import { A, entre, sur, vers, type Lecon } from "./lecon-outils";

const place = (ou: string) => ({ type: "place" as const, ou });

export const DEFENSE: Lecon[] = [
  {
    id: "d-devant", camp: "defense", famille: "Sur le ballon", titre: "Rester devant", resume: "Suivre le premier pas", question: "Il part de quel côté ?", toi: "D2",
    att: [["2", [50, 62]], ["1", [8, 38]], ["3", [92, 38]]], def: [["D2", [50, 53]], ["D1", [18, 33]], ["D3", [82, 33]]], porteur: "2", systeme: "individuelle",
    prep: [], moment: 0.75, attends: () => [50, 53],
    places: [{ id: "g", ou: (j) => (A(j, "2")[0] < 48 ? sur(j, "2", 7) : [38, 44]) }, { id: "d", ou: (j) => (A(j, "2")[0] > 52 ? sur(j, "2", 7) : [62, 44]) }],
    lectures: [
      { id: "g", indice: "Il démarre vers la gauche.", donc: "Glisse à gauche, devant lui.", pourquoi: "En arrivant avant lui, tu l'obliges à prendre un tir difficile.", regarde: "2", bon: place("g"), prep: [{ t: 0.35, court: ["2", [[44, 59], [38, 50], [40, 34], [47, 17]]] }], def: (j) => ({ D1: sur(j, "1"), D3: sur(j, "3") }), engage: 1.2 },
      { id: "d", indice: "Il démarre vers la droite.", donc: "Glisse à droite, devant lui.", pourquoi: "En arrivant avant lui, tu l'obliges à prendre un tir difficile.", regarde: "2", bon: place("d"), prep: [{ t: 0.35, court: ["2", [[56, 59], [62, 50], [60, 34], [53, 17]]] }], def: (j) => ({ D1: sur(j, "1"), D3: sur(j, "3") }), engage: 1.2 },
    ],
  },
  {
    id: "d-sortie", camp: "defense", famille: "Sur le ballon", titre: "Sortir sur un tireur", resume: "Courir vers lui ou lui couper la route", question: "Il va tirer, ou il part déjà ?", toi: "D2",
    att: [["1", [54, 61]], ["2", [14, 43]], ["3", [90, 38]]], def: [["D1", [53, 52]], ["D2", [38, 30]], ["D3", [78, 32]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0.1, passe: "2" }], moment: 1.05, attends: () => [36, 31],
    places: [{ id: "monter", ou: () => [20.5, 38.5] }, { id: "route", ou: (j) => (A(j, "2")[0] > 29 ? sur(j, "2", 7) : [36, 27]) }],
    lectures: [
      { id: "tir", indice: "Il s'arrête, prêt à tirer.", donc: "Monte vite sur lui.", pourquoi: "Chaque mètre que tu lui laisses est un tir facile à 3 points.", regarde: "2", bon: place("monter"), def: (j) => ({ D1: sur(j, "1"), D3: sur(j, "3") }), engage: 1.2 },
      { id: "drive", indice: "Il part tout de suite en dribble.", donc: "Coupe-lui la route du panier.", pourquoi: "Si tu cours sur lui, il te passe à côté. Attends-le sur son chemin.", regarde: "2", bon: place("route"), prep: [{ t: 0.7, court: ["2", [[20, 44], [30, 34], [44, 18]]] }], def: (j) => ({ D1: sur(j, "1"), D3: sur(j, "3") }), engage: 1.3 },
    ],
  },
  {
    id: "d-aide", camp: "defense", famille: "Aider", titre: "L'aide côté faible", resume: "Aider seulement quand il faut", question: "Ton coéquipier est battu, ou il tient ?", toi: "D2",
    att: [["1", [22, 52]], ["2", [92, 24]], ["3", [58, 62]]], def: [["D1", [26, 45]], ["D2", [72, 24]], ["D3", [56, 52]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["1", [[26, 44], [32, 36]]] }], moment: 0.85, attends: () => [71, 23],
    places: [{ id: "raquette", ou: (j) => sur(j, "1", 7.5) }, { id: "joueur", ou: (j) => vers(A(j, "2"), PANIER, 8) }],
    lectures: [
      { id: "battu", indice: "Ton coéquipier est battu, il est derrière.", donc: "Viens fermer la raquette.", pourquoi: "Un tir sous le panier est le pire à donner : on arrête d'abord le ballon.", regarde: "D1", bon: place("raquette"), suite: [{ t: 0, court: ["1", [[38, 28], [46, 17]]] }], def: (j) => ({ D1: vers(A(j, "1"), [18, 50], 10), D3: sur(j, "3") }), engage: 1.5 },
      { id: "tient", indice: "Ton coéquipier est toujours devant lui.", donc: "Reste près de ton joueur.", pourquoi: "Il n'a pas besoin de toi. Si tu pars, ton joueur est seul à 3 points.", regarde: "D1", bon: place("joueur"), def: (j) => ({ D1: sur(j, "1"), D3: sur(j, "3") }), engage: 1.5 },
    ],
  },
  {
    id: "d-rotation", camp: "defense", famille: "Aider", titre: "Aider celui qui aide", resume: "La deuxième rotation", question: "Le grand a quitté son joueur, ou pas ?", toi: "D2",
    att: [["1", [80, 48]], ["5", [32, 17]], ["2", [6, 40]]], def: [["D1", [75, 42]], ["D5", [40, 18]], ["D2", [20, 32]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["1", [[74, 42], [66, 32]]] }], moment: 0.95, attends: () => [20, 31],
    places: [{ id: "grand", ou: (j) => vers(A(j, "5"), [52, 22], 5.5) }, { id: "joueur", ou: (j) => sur(j, "2", 8) }],
    lectures: [
      { id: "parti", indice: "Le grand est parti aider sur le drive.", donc: "Descends prendre son joueur.", pourquoi: "Le 5 est seul sous le panier : c'est plus dangereux que ton joueur loin du ballon.", regarde: "D5", bon: place("grand"), suite: [{ t: 0, court: ["1", [[62, 25]]] }], def: (j) => ({ D5: sur(j, "1", 7), D1: vers(A(j, "1"), [84, 44], 8) }), engage: 1.4 },
      { id: "reste", indice: "Le grand est resté sur le 5.", donc: "Reste près de ton joueur.", pourquoi: "Tout le monde est pris. Si tu descends, tu offres un tir à 3 points.", regarde: "D5", bon: place("joueur"), def: (j) => ({ D5: vers(A(j, "5"), [54, 20], 6), D1: sur(j, "1") }), engage: 1.4 },
    ],
  },
  {
    id: "d-deux-un", camp: "defense", famille: "Repli", titre: "Seul contre deux", resume: "Choisir le bon joueur", question: "Le porteur fonce, ou il ralentit ?", toi: "D2",
    att: [["1", [36, 74]], ["2", [68, 74]]], def: [["D2", [50, 28]]], porteur: "1", systeme: "inferiorite",
    prep: [], moment: 1.1, attends: () => [50, 27],
    places: [{ id: "ballon", ou: (j) => sur(j, "1", 7) }, { id: "autre", ou: (j) => vers(A(j, "2"), PANIER, 5) }],
    lectures: [
      { id: "fonce", indice: "Il fonce, l'autre est loin derrière.", donc: "Arrête le ballon.", pourquoi: "Son coéquipier n'est pas encore dangereux. Le seul panier possible, c'est lui.", regarde: "1", bon: place("ballon"), prep: [{ t: 0, court: ["1", [[38, 58], [41, 42]]] }, { t: 0.3, court: ["2", [[70, 68]]] }], suite: [{ t: 0, court: ["1", [[46, 17]]] }], def: () => ({}), engage: 2 },
      { id: "donne", indice: "Il ralentit et l'autre court au panier.", donc: "Prends celui qui court.", pourquoi: "Loin du panier, le porteur a un tir difficile. L'autre aurait un panier facile.", regarde: "2", bon: place("autre"), prep: [{ t: 0, court: ["1", [[36, 71]]] }, { t: 0, court: ["2", [[68, 54], [66, 38]]] }], suite: [{ t: 0, court: ["2", [[58, 18]]] }], def: () => ({}), engage: 2 },
    ],
  },
  {
    id: "d-repli", camp: "defense", famille: "Repli", titre: "À deux contre trois", resume: "Le dernier défenseur", question: "La passe part de quel côté ?", toi: "D2",
    att: [["1", [50, 74]], ["2", [18, 66]], ["3", [82, 66]]], def: [["D1", [50, 46]], ["D2", [50, 24]]], porteur: "1", systeme: "inferiorite",
    prep: [{ t: 0, court: ["1", [[50, 67]]] }, { t: 0, court: ["2", [[18, 48], [25, 34]]] }, { t: 0, court: ["3", [[82, 48], [75, 34]]] }], moment: 1.12, attends: () => [50, 23],
    places: [{ id: "g", ou: (j) => (j.porteur === "3" ? [36, 22] : sur(j, "2", 7)) }, { id: "d", ou: (j) => (j.porteur === "2" ? [64, 22] : sur(j, "3", 7)) }],
    lectures: [
      { id: "g", indice: "La passe part à gauche.", donc: "Va sur le receveur à gauche.", pourquoi: "Ton coéquipier redescend dans la raquette pendant que tu arrêtes le ballon.", regarde: "2", bon: place("g"), prep: [{ t: 0.85, passe: "2" }], suite: [{ t: 0.05, court: ["2", [[42, 19]]] }], def: () => ({ D1: [54, 26] }), engage: 1.5 },
      { id: "d", indice: "La passe part à droite.", donc: "Va sur le receveur à droite.", pourquoi: "Ton coéquipier redescend dans la raquette pendant que tu arrêtes le ballon.", regarde: "3", bon: place("d"), prep: [{ t: 0.85, passe: "3" }], suite: [{ t: 0.05, court: ["3", [[58, 19]]] }], def: () => ({ D1: [46, 26] }), engage: 1.5 },
    ],
  },
  {
    id: "d-ligne", camp: "defense", famille: "Loin du ballon", titre: "Couper la passe", resume: "Se mettre sur la ligne", question: "Ton joueur vient vers le ballon, ou il part au panier ?", toi: "D2",
    att: [["1", [56, 62]], ["2", [14, 40]], ["3", [92, 36]]], def: [["D1", [55, 53]], ["D2", [26, 38]], ["D3", [80, 31]]], porteur: "1", systeme: "individuelle",
    prep: [], moment: 0.85, attends: () => [26, 38],
    places: [{ id: "ligne", ou: (j) => (A(j, "2")[1] > 38 ? vers(A(j, "2"), A(j, "1"), 6.8) : [30, 48]) }, { id: "panier", ou: (j) => (A(j, "2")[1] < 34 ? vers(A(j, "2"), entre(PANIER, A(j, "1"), 0.5), 5.5) : [38, 25]) }],
    lectures: [
      { id: "vient", indice: "Il vient chercher le ballon.", donc: "Mets-toi sur la ligne de passe.", pourquoi: "Ta main entre lui et le ballon : la passe est volée ou n'arrive jamais.", regarde: "2", bon: place("ligne"), prep: [{ t: 0.3, court: ["2", [[16, 46], [22, 50]]] }], def: (j) => ({ D1: sur(j, "1"), D3: sur(j, "3") }), engage: 1.8 },
      { id: "dos", indice: "Il coupe dans ton dos.", donc: "Recule entre lui et le panier.", pourquoi: "S'il te bat dans le dos, c'est un panier facile. Protège d'abord le cercle.", regarde: "2", bon: place("panier"), prep: [{ t: 0.4, court: ["2", [[17, 34], [26, 26]]] }], suite: [{ t: 0, court: ["2", [[34, 21], [43, 17]]] }], def: (j) => ({ D1: sur(j, "1"), D3: sur(j, "3") }), engage: 1.8 },
    ],
  },
  {
    id: "d-apres-passe", camp: "defense", famille: "Loin du ballon", titre: "Quand ton joueur a passé", resume: "Passe et va, côté défense", question: "Il coupe, ou il s'écarte ?", toi: "D2",
    att: [["2", [48, 61]], ["3", [86, 42]], ["1", [10, 40]]], def: [["D2", [49, 52]], ["D3", [77, 37]], ["D1", [24, 33]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0.1, passe: "3" }], moment: 0.95, attends: () => [52, 50],
    places: [{ id: "couloir", ou: (j) => (A(j, "2")[1] < 50 ? vers(A(j, "2"), entre(PANIER, A(j, "3"), 0.35), 6) : [53, 28]) }, { id: "exterieur", ou: (j) => (A(j, "2")[1] > 50 ? sur(j, "2", 7.5) : [40, 50]) }],
    lectures: [
      { id: "coupe", indice: "Il coupe vers le panier.", donc: "Reste entre lui et le ballon.", pourquoi: "La passe du 3 doit passer par toi : elle est coupée.", regarde: "2", bon: place("couloir"), prep: [{ t: 0.5, court: ["2", [[46, 50], [46, 42]]] }], suite: [{ t: 0, court: ["2", [[46, 30], [48, 17]]] }], def: (j) => ({ D3: sur(j, "3"), D1: sur(j, "1", 9) }), engage: 1.6 },
      { id: "ecarte", indice: "Il s'écarte sur le côté.", donc: "Suis-le dehors.", pourquoi: "Il cherche un tir à 3 points. Si tu restes dans la raquette, il est seul.", regarde: "2", bon: place("exterieur"), prep: [{ t: 0.5, court: ["2", [[40, 62], [32, 59]]] }], def: (j) => ({ D3: sur(j, "3"), D1: sur(j, "1", 9) }), engage: 1.6 },
    ],
  },
  {
    id: "d-ecran", camp: "defense", famille: "Écrans", titre: "Écran sur toi", resume: "Passer devant ou derrière", question: "L'écran est près de la ligne, ou loin ?", toi: "D2",
    att: [["2", [46, 62]], ["5", [70, 46]], ["3", [8, 38]]], def: [["D2", [47, 53]], ["D5", [66, 38]], ["D3", [20, 33]]], porteur: "2", systeme: "individuelle",
    prep: [], moment: 1.15, attends: (j) => sur(j, "2", 7),
    places: [{ id: "devant", ou: (j) => (A(j, "2")[0] < 55 ? vers(A(j, "2"), [A(j, "2")[0] + 8, A(j, "2")[1] - 1], 6.7) : vers(A(j, "2"), [A(j, "2")[0], 40], 6.7)) }, { id: "derriere", ou: () => [62, 40] }],
    lectures: [
      { id: "pres", indice: "L'écran est sur la ligne à 3 points.", donc: "Passe devant l'écran, collé à lui.", pourquoi: "Si tu passes derrière, il s'arrête et tire à 3 points sans personne.", regarde: "5", bon: place("devant"), prep: [{ t: 0, court: ["5", [[56, 48]]] }], suite: [{ t: 0.05, court: ["2", [[54, 61], [63, 57]]] }], def: (j) => ({ D5: [57, 34], D3: sur(j, "3") }), engage: 1.8 },
      { id: "loin", indice: "L'écran est très loin du panier.", donc: "Passe derrière l'écran.", pourquoi: "À cette distance il ne peut pas tirer. Attends-le sur la route du panier.", regarde: "5", bon: place("derriere"), prep: [{ t: 0, court: ["2", [[46, 74]]] }, { t: 0, court: ["5", [[54, 66]]] }], suite: [{ t: 0.05, court: ["2", [[56, 75], [65, 66], [62, 40], [54, 18]]] }], def: (j) => ({ D5: [42, 50], D3: sur(j, "3") }), engage: 1.8 },
    ],
  },
  {
    id: "d-grand", camp: "defense", famille: "Écrans", titre: "Ton joueur pose l'écran", resume: "Sortir ou rester", question: "Ton coéquipier est bloqué, ou il passe ?", toi: "D2",
    att: [["1", [44, 63]], ["2", [66, 46]], ["3", [8, 38]]], def: [["D1", [45, 54]], ["D2", [62, 38]], ["D3", [20, 33]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["2", [[53, 55]]] }, { t: 0.55, court: ["1", [[52, 64], [62, 60], [66, 54]]] }, { t: 1.0, court: ["2", [[52, 44]]] }], moment: 1.5, attends: () => [58, 38],
    places: [{ id: "ballon", ou: (j) => sur(j, "1", 7) }, { id: "joueur", ou: (j) => vers(A(j, "2"), entre(A(j, "1"), PANIER, 0.7), 6) }],
    lectures: [
      { id: "bloque", indice: "Ton coéquipier est bloqué par l'écran.", donc: "Sors sur le ballon.", pourquoi: "Personne n'est devant le porteur : sans toi, c'est un tir seul ou un panier.", regarde: "D1", bon: place("ballon"), suite: [{ t: 0, court: ["2", [[50, 36]]] }], def: (j) => ({ D1: j.auto!.decide ? vers(A(j, "2"), entre(A(j, "1"), PANIER, 0.6), 6.5) : [47, 52], D3: sur(j, "3", 9) }), engage: 1.6 },
      { id: "passe", indice: "Ton coéquipier est passé, il est sur le ballon.", donc: "Reste avec ton joueur qui roule.", pourquoi: "Le ballon est déjà pris. Si tu sors aussi, ton joueur est seul au panier.", regarde: "D1", bon: place("joueur"), suite: [{ t: 0, court: ["2", [[50, 28], [50, 18]]] }], def: (j) => ({ D1: j.t < 0.3 ? [48, 51] : j.t < 0.7 ? [55, 45] : j.t < 1 ? [64, 47] : vers(A(j, "1"), [72, 36], 6.7), D3: sur(j, "3", 9) }), engage: 1.6 },
    ],
  },
  {
    id: "d-switch", camp: "defense", famille: "Écrans", titre: "Switch ou pas", resume: "Lire ton coéquipier", question: "Le grand saute sur le ballon, ou il recule ?", toi: "D2",
    att: [["2", [46, 62]], ["5", [70, 46]], ["3", [8, 38]]], def: [["D2", [47, 53]], ["D5", [66, 38]], ["D3", [20, 33]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0, court: ["5", [[54, 54]]] }, { t: 0.6, court: ["2", [[54, 63], [64, 59], [68, 53]]] }, { t: 1.05, court: ["5", [[53, 44]]] }], moment: 1.45, attends: (j) => (j.t < 0.8 ? [47, 54] : [49, 51]),
    places: [{ id: "cinq", ou: (j) => vers(A(j, "5"), entre(A(j, "2"), PANIER, 0.65), 6.2) }, { id: "ballon", ou: (j) => vers(A(j, "2"), [A(j, "2")[0] - 14, A(j, "2")[1] + 1], 6.7) }],
    lectures: [
      { id: "saute", indice: "Le grand saute sur le ballon.", donc: "Switch : prends le 5.", pourquoi: "Il a pris ton joueur, donc tu prends le sien. Sinon vous êtes deux sur le ballon.", regarde: "D5", bon: place("cinq"), suite: [{ t: 0, court: ["5", [[51, 30], [50, 18]]] }], def: (j) => ({ D5: j.t < 0.7 ? [62, 42] : sur(j, "2", 7), D3: sur(j, "3", 9) }), engage: 1.7 },
      { id: "recule", indice: "Le grand recule avec le 5.", donc: "Reviens vite sur le ballon.", pourquoi: "Il garde son joueur. Le tien est seul à 3 points tant que tu n'es pas revenu.", regarde: "D5", bon: place("ballon"), def: (j) => ({ D5: sur(j, "5", 7), D3: sur(j, "3", 9) }), engage: 1.7 },
    ],
  },
  {
    id: "d-ecran-loin", camp: "defense", famille: "Écrans", titre: "Ton joueur utilise un écran", resume: "Le suivre ou couper au plus court", question: "Il tourne vers le panier, ou il s'écarte ?", toi: "D2",
    att: [["2", [10, 20]], ["5", [28, 34]], ["1", [60, 61]]], def: [["D2", [18, 20]], ["D5", [36, 28]], ["D1", [58, 52]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["2", [[12, 32], [20, 42]]] }], moment: 1.15, attends: (j) => (j.t < 0.5 ? [18, 22] : [27, 24]),
    places: [{ id: "panier", ou: (j) => (A(j, "2")[0] > 30 ? sur(j, "2", 6.5) : [39, 27]) }, { id: "dehors", ou: (j) => (A(j, "2")[1] > 41 && A(j, "2")[0] < 27 ? sur(j, "2", 7) : [21, 38]) }],
    lectures: [
      { id: "tourne", indice: "Il tourne autour de l'écran vers le panier.", donc: "Coupe au plus court, côté panier.", pourquoi: "Tu l'attends de l'autre côté de l'écran : il tombe sur toi.", regarde: "2", bon: place("panier"), prep: [{ t: 0.85, court: ["2", [[20, 41], [28, 42], [34, 38]]] }], suite: [{ t: 0, court: ["2", [[36, 34], [44, 19]]] }], def: (j) => ({ D5: [20, 33], D1: sur(j, "1") }), engage: 1.7 },
      { id: "ecarte", indice: "Il s'écarte derrière la ligne à 3 points.", donc: "Sors avec lui.", pourquoi: "Il veut un tir. Si tu restes dans la raquette, l'écran a fait son travail.", regarde: "2", bon: place("dehors"), prep: [{ t: 0.85, court: ["2", [[17, 45], [14, 47]]] }], def: (j) => ({ D5: [36, 29], D1: sur(j, "1") }), engage: 1.7 },
    ],
  },
  {
    id: "d-poste", camp: "defense", famille: "Près du panier", titre: "Défendre au poste", resume: "Du côté du ballon", question: "Le ballon est où ?", toi: "D2",
    att: [["1", [48, 68]], ["2", [37, 19]], ["3", [9, 49]]], def: [["D1", [48, 59]], ["D2", [42, 22]], ["D3", [16, 43]]], porteur: "1", systeme: "individuelle",
    prep: [], moment: 0.95, attends: () => [43, 21],
    places: [{ id: "aile", ou: (j) => vers(A(j, "2"), [6, 36], 6.6) }, { id: "haut", ou: (j) => vers(A(j, "2"), [58, 44], 9) }],
    lectures: [
      { id: "aile", indice: "Le ballon est sur l'aile.", donc: "Passe devant lui, côté aile.", pourquoi: "S'il reçoit si près du panier, c'est trop tard. Empêche la passe.", regarde: "3", bon: place("aile"), prep: [{ t: 0.2, passe: "3" }], def: (j) => ({ D3: sur(j, "3"), D1: sur(j, "1") }), engage: 3.5 },
      { id: "haut", indice: "Le ballon reste en haut.", donc: "Mets-toi au-dessus de lui.", pourquoi: "La passe viendrait d'en haut : c'est de ce côté qu'il faut la couper.", regarde: "1", bon: place("haut"), def: (j) => ({ D3: sur(j, "3"), D1: sur(j, "1") }), engage: 3.5 },
    ],
  },
  {
    id: "d-zone-haut", camp: "defense", famille: "En zone 2-3", titre: "Zone : tu es en haut", resume: "Le milieu ou l'aile", question: "La passe va sur l'aile, ou quelqu'un vient au milieu ?", toi: "D2",
    att: [["1", [46, 63]], ["3", [86, 45]], ["4", [68, 24]]], def: [["D1", [42, 51]], ["D2", [60, 44]], ["D3", [30, 20]], ["D5", [50, 17]], ["D4", [72, 20]]], porteur: "1", systeme: "zone_2_3",
    prep: [], moment: 0.95, attends: () => [61, 45],
    places: [{ id: "milieu", ou: (j) => (A(j, "4")[0] < 62 ? vers(A(j, "4"), A(j, "1"), 6) : [54, 38]) }, { id: "aile", ou: (j) => sur(j, "3", 7) }],
    lectures: [
      { id: "milieu", indice: "Le 4 monte au milieu de la zone.", donc: "Ferme le milieu.", pourquoi: "Un joueur au milieu casse toute la zone : il peut tirer ou passer partout.", regarde: "4", bon: place("milieu"), prep: [{ t: 0.2, court: ["4", [[58, 28], [52, 32]]] }], def: () => ({ D1: [42, 53], D3: [30, 20], D5: [50, 14], D4: [76, 34] }), engage: 2 },
      { id: "aile", indice: "La passe part sur l'aile.", donc: "Sors sur l'aile.", pourquoi: "C'est ta zone. Si tu n'y vas pas, il a un tir seul à 3 points.", regarde: "3", bon: place("aile"), prep: [{ t: 0.45, passe: "3" }], def: () => ({ D1: [50, 46], D3: [32, 20], D5: [54, 17], D4: [74, 19] }), engage: 2 },
    ],
  },
  {
    id: "d-zone-bas", camp: "defense", famille: "En zone 2-3", titre: "Zone : tu es en bas", resume: "Le coin ou la raquette", question: "Le ballon va dans le coin, ou à l'intérieur ?", toi: "D2",
    att: [["3", [88, 53]], ["4", [95, 14]], ["5", [66, 28]]], def: [["D3", [78, 40]], ["D2", [76, 20]], ["D5", [52, 17]], ["D1", [48, 40]]], porteur: "3", systeme: "zone_2_3",
    prep: [], moment: 0.75, attends: () => [77, 21],
    places: [{ id: "coin", ou: (j) => sur(j, "4", 7) }, { id: "interieur", ou: (j) => vers(A(j, "5"), PANIER, 6.2) }],
    lectures: [
      { id: "coin", indice: "La passe part dans le coin.", donc: "Sors dans le coin.", pourquoi: "En zone 2-3, le coin est à toi. Le grand du milieu surveille le 5.", regarde: "4", bon: place("coin"), prep: [{ t: 0.4, passe: "4" }], def: (j) => ({ D3: [80, 38], D5: vers(A(j, "5"), PANIER, 6.5), D1: [54, 36] }), engage: 2 },
      { id: "interieur", indice: "La passe va au 5, dans la raquette.", donc: "Referme sur le 5.", pourquoi: "Le ballon est devant le panier : c'est le plus dangereux, le coin peut attendre.", regarde: "5", bon: place("interieur"), prep: [{ t: 0.4, passe: "5" }], def: () => ({ D3: [87, 21], D5: [46, 16], D1: [46, 40] }), engage: 2 },
    ],
  },
];
