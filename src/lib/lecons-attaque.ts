// Leçons d'attaque : tu lis un défenseur, tu choisis.
import type { Pt } from "./scene";
import { PANIER } from "./sim";
import { A, RIEN, aide, coupe, entre, sur, vers, type Lecon } from "./lecon-outils";

export const ATTAQUE: Lecon[] = [
  {
    id: "deux-un", famille: "Contre-attaque", titre: "2 contre 1", resume: "Fixer le défenseur", question: "Le défenseur, il vient sur qui ?", toi: "2",
    att: [["2", [38, 74]], ["3", [70, 72]]], def: [["D2", [52, 26]]], porteur: "2", systeme: "inferiorite",
    prep: [{ t: 0, court: ["2", [[38, 60], [40, 46], [42, 34]]] }, { t: 0, court: ["3", [[71, 56], [72, 36], [67, 16]]] }], moment: 1.05,
    lectures: [
      { id: "vient", indice: "Le défenseur vient sur toi.", donc: "Passe à ton coéquipier.", pourquoi: "En venant sur toi, il a laissé ton coéquipier seul au panier.", regarde: "D2", bon: { type: "passe", a: "3" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7) }), engage: 0.5 },
      { id: "reste", indice: "Le défenseur reste sur ton coéquipier.", donc: "Va au panier.", pourquoi: "Personne ne t'arrête : continue jusqu'au bout au lieu de donner à un joueur marqué.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: entre(vers(A(j, "3"), PANIER, 4), A(j, "2"), 0.1) }), engage: 1.6 },
    ],
  },
  {
    id: "retard", famille: "Avec le ballon", titre: "Le défenseur en retard", resume: "Tirer ou driver à la réception", question: "Ton défenseur, il arrive comment ?", toi: "2",
    att: [["1", [52, 61]], ["2", [15, 42]], ["3", [86, 42]]], def: [["D1", [52, 51]], ["D2", [44, 27]], ["D3", [76, 36]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0.15, passe: "2" }], moment: 1.15,
    lectures: [
      { id: "loin", indice: "Il s'arrête loin de toi.", donc: "Tire.", pourquoi: "Il te laisse plus de 2 mètres : c'est un tir ouvert, prends-le tout de suite.", regarde: "D2", bon: { type: "tir" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 18), D1: vers(A(j, "1"), PANIER, 8), D3: vers(A(j, "3"), PANIER, 8) }), engage: 0.4 },
      { id: "sprint", indice: "Il te fonce dessus.", donc: "Drive à côté de lui.", pourquoi: "Lancé à fond, il ne peut plus s'arrêter : un dribble et il est derrière toi.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 5.5), D1: vers(A(j, "1"), PANIER, 7), D3: vers(A(j, "3"), PANIER, 7) }), engage: 1.1, lance: true },
    ],
  },
  {
    id: "aide", famille: "Avec le ballon", titre: "Drive et ressort", resume: "Trouver qui est venu aider", question: "Qui vient t'aider, ou personne ?", toi: "2",
    att: [["2", [20, 48]], ["1", [58, 61]], ["3", [94, 15]], ["4", [6, 15]]], def: [["D2", [20, 41]], ["D1", [55, 50]], ["D3", [78, 20]], ["D4", [20, 19]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0, court: ["2", [[28, 46], [36, 38], [42, 30]]] }], moment: 1.0,
    lectures: [
      { id: "droite", indice: "Le défenseur du coin opposé vient fermer.", donc: "Passe au 3 dans le coin.", pourquoi: "C'est son joueur qui devient libre : toujours passer à celui dont le défenseur t'a aidé.", regarde: "D3", bon: { type: "passe", a: "3" }, def: (j) => ({ D3: vers(A(j, "2"), PANIER, 9), D2: vers(A(j, "2"), [26, 50], 7), D1: [57, 52], D4: [13, 17] }), engage: 0.95 },
      { id: "gauche", indice: "Le défenseur du coin proche vient fermer.", donc: "Passe au 4 dans le coin.", pourquoi: "Il a quitté le 4 pour toi : le 4 est seul à 3 points.", regarde: "D4", bon: { type: "passe", a: "4" }, def: (j) => ({ D4: vers(A(j, "2"), PANIER, 8), D2: vers(A(j, "2"), [30, 54], 7), D1: [57, 52], D3: [87, 17] }), engage: 0.65 },
      { id: "personne", indice: "Personne ne vient t'aider.", donc: "Finis au panier.", pourquoi: "Les autres défenseurs sont restés sur leur joueur : la route est ouverte.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: vers(A(j, "2"), [20, 56], 9), D1: [57, 53], D3: [87, 17], D4: [13, 17] }), engage: 1.5 },
    ],
  },
  {
    id: "passe-va", famille: "Sans le ballon", titre: "Passe et va", resume: "Couper après ta passe", question: "Après ta passe, ton défenseur fait quoi ?", toi: "2",
    att: [["2", [46, 60]], ["3", [84, 42]], ["1", [12, 40]]], def: [["D2", [47, 50]], ["D3", [74, 35]], ["D1", [24, 32]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0.15, passe: "3" }], moment: 1.0,
    lectures: [
      { id: "regarde", indice: "Il se tourne vers le ballon et t'oublie.", donc: "Coupe au panier.", pourquoi: "Il ne te voit plus : passe dans son dos, le 3 te donne la balle sous le panier.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: [53, 55], D1: [16, 35], D3: vers(A(j, "3"), PANIER, 7) }), engage: 0.55 },
      { id: "recule", indice: "Il recule dans la raquette.", donc: "Reste dehors et redemande la balle.", pourquoi: "Couper dans un joueur qui t'attend ne sert à rien. En reculant, il te laisse un tir.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: [48, 20], D1: [16, 35], D3: vers(A(j, "3"), PANIER, 7) }), engage: 1.4 },
    ],
  },
  {
    id: "porte", famille: "Sans le ballon", titre: "La porte arrière", resume: "Punir celui qui te colle", question: "Ton défenseur est où par rapport à la passe ?", toi: "2",
    att: [["1", [54, 62]], ["2", [16, 44]], ["3", [90, 34]]], def: [["D1", [53, 53]], ["D2", [26, 36]], ["D3", [78, 30]]], porteur: "1", systeme: "individuelle",
    prep: [], moment: 0.9,
    lectures: [
      { id: "ligne", indice: "Il se met sur la ligne de passe.", donc: "Coupe dans son dos.", pourquoi: "Il te coupe la passe, donc plus personne entre toi et le panier.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: [25, 48], D1: vers(A(j, "1"), PANIER, 8), D3: [84, 29] }), engage: 0.5 },
      { id: "recul", indice: "Il recule et te laisse de la place.", donc: "Reste et demande la balle.", pourquoi: "La passe est facile et il est trop loin pour gêner ton tir.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: [33, 27], D1: vers(A(j, "1"), PANIER, 8), D3: [84, 29] }), engage: 0.2 },
    ],
  },
  {
    id: "ecran", famille: "Écrans", titre: "Pick and roll", resume: "Lire les deux défenseurs", question: "Après l'écran, qui est devant toi ?", toi: "2",
    att: [["2", [46, 62]], ["5", [62, 44]], ["1", [6, 16]], ["3", [94, 16]]], def: [["D2", [47, 53]], ["D5", [59, 35]], ["D1", [20, 20]], ["D3", [82, 20]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0, court: ["5", [[58, 50], [53.5, 53]]] }, { t: 0.75, court: ["2", [[54, 62], [62, 59], [67, 55]]] }, { t: 1.15, court: ["5", [[52, 44], [42, 21]]] }], moment: 1.75,
    lectures: [
      { id: "dessous", indice: "Ton défenseur passe derrière l'écran.", donc: "Tire.", pourquoi: "Le temps qu'il fasse le tour, tu es seul à 3 points.", regarde: "D2", bon: { type: "tir" }, def: (j) => (j.t < 0.7 ? RIEN : { D2: j.t < 1.2 ? [48, 42] : [53, 32], D5: [45, 26], D1: [16, 19], D3: [84, 19] }), engage: 0.3 },
      { id: "deux", indice: "Ils sont deux sur toi.", donc: "Passe au 5 qui roule.", pourquoi: "Deux sur toi, donc un joueur seul : le 5 file au panier.", regarde: "D5", bon: { type: "passe", a: "5" }, def: (j) => (j.t < 0.55 ? RIEN : { D5: vers(A(j, "2"), [72, 32], 7), D2: vers(A(j, "2"), [54, 64], 7), D1: [16, 19], D3: [87, 19] }), engage: 0.9 },
{ id: "colle", indice: "Ton défenseur te colle, le grand reste avec le 5.", donc: "Drive au panier.", pourquoi: "Il est trop près pour que tu tires, et le grand ne vient pas aider : dépasse-le.", regarde: "D5", bon: { type: "drive" }, def: (j) => (j.t < 0.7 ? RIEN : { D5: j.t < 1.2 ? [52, 37] : vers(A(j, "5"), A(j, "2"), 6.7), D2: j.t < 1.15 ? [50, 71] : vers(A(j, "2"), [56, 40], 5.5), D1: [14, 18], D3: [88, 18] }), engage: 0.6, lance: true },
    ],
  },
  {
    id: "trois-deux", famille: "Contre-attaque", titre: "3 contre 2", resume: "Passer du bon côté", question: "Le dernier défenseur part de quel côté ?", toi: "2",
    att: [["2", [50, 74]], ["1", [16, 68]], ["3", [84, 68]]], def: [["D2", [50, 40]], ["D1", [50, 22]]], porteur: "2", systeme: "inferiorite",
    prep: [{ t: 0, court: ["2", [[50, 62], [50, 50]]] }, { t: 0, court: ["1", [[17, 50], [23, 32], [31, 18]]] }, { t: 0, court: ["3", [[83, 50], [77, 32], [69, 18]]] }], moment: 1.05,
    lectures: [
      { id: "gauche", indice: "Le dernier défenseur part à gauche.", donc: "Passe à droite, au 3.", pourquoi: "Un défenseur sur toi, un à gauche : à droite il n'y a plus personne.", regarde: "D1", bon: { type: "passe", a: "3" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7), D1: vers(A(j, "1"), [46, 14], 7) }), engage: 0.6 },
      { id: "droite", indice: "Le dernier défenseur part à droite.", donc: "Passe à gauche, au 1.", pourquoi: "Un défenseur sur toi, un à droite : à gauche il n'y a plus personne.", regarde: "D1", bon: { type: "passe", a: "1" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7), D1: vers(A(j, "3"), [54, 14], 7) }), engage: 0.6 },
      { id: "ouvert", indice: "Ils s'écartent tous les deux.", donc: "Va au panier.", pourquoi: "Ils ont pris tes deux coéquipiers : le milieu est vide.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: vers(A(j, "1"), [48, 20], 7), D1: vers(A(j, "3"), [52, 20], 7) }), engage: 1.6 },
    ],
  },
  {
    id: "drive-ami", famille: "Sans le ballon", titre: "Un coéquipier drive", resume: "Te placer sans le ballon", question: "Ton défenseur aide sur le drive, ou il reste ?", toi: "2",
    att: [["2", [15, 43]], ["1", [56, 62]], ["3", [92, 34]]], def: [["D2", [27, 36]], ["D1", [55, 53]], ["D3", [80, 30]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["1", [[60, 54], [59, 46], [56, 39]]] }], moment: 0.95,
    lectures: [
      { id: "aide", indice: "Ton défenseur part aider dans la raquette.", donc: "Reste écarté et demande la balle.", pourquoi: "Il t'a laissé seul. Si tu coupes, tu ramènes ton défenseur sur le drive.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: [47, 28], D1: vers(A(j, "1"), [66, 48], 7), D3: [86, 30] }), engage: 0.8 },
      { id: "colle", indice: "Il se colle à toi et tourne le dos au panier.", donc: "Coupe au panier dans son dos.", pourquoi: "Rester ne sert à rien, il est sur toi. Dans son dos, la raquette est vide.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: j.auto!.decide ? [20, 47] : vers(A(j, "2"), [40, 56], 6.7), D1: vers(A(j, "1"), PANIER, 8), D3: [86, 30] }), engage: 0.7 },
    ],
  },
  {
    id: "ecran-loin", famille: "Écrans", titre: "Un écran pour toi", resume: "Sortir ou couper après l'écran", question: "Ton défenseur te suit, ou il coupe au plus court ?", toi: "2",
    att: [["2", [9, 22]], ["5", [30, 30]], ["1", [58, 60]], ["3", [92, 36]]], def: [["D2", [17, 21]], ["D5", [36, 24]], ["D1", [56, 51]], ["D3", [80, 31]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["5", [[26, 35]]] }, { t: 0.35, court: ["2", [[10, 32], [14, 42], [19, 48]]] }], moment: 1.35,
    lectures: [
      { id: "suit", indice: "Il te suit par derrière.", donc: "Tourne autour de l'écran et va au panier.", pourquoi: "Il est derrière toi : en tournant tu arrives au panier avant lui.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: j.t < 0.5 ? [16, 23] : vers(A(j, "2"), [9, 36], coupe(j) ? 13 : 7), D5: [19, 30], D1: vers(A(j, "1"), PANIER, 8), D3: [84, 32] }), engage: 1.7 },
      { id: "court", indice: "Il coupe au plus court, derrière l'écran.", donc: "Reste dehors et demande la balle.", pourquoi: "Il est de l'autre côté de l'écran : il ne peut pas arriver à temps sur ton tir.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: coupe(j) ? vers(A(j, "2"), PANIER, 7) : [37, 33], D5: [29, 25], D1: vers(A(j, "1"), PANIER, 8), D3: [84, 32] }), engage: 1.4 },
    ],
  },
  {
    id: "zone", famille: "Contre une zone", titre: "Contre une zone", resume: "Trouver le trou", question: "Les deux défenseurs du haut sont où ?", toi: "2",
    att: [["2", [50, 68]], ["1", [14, 44]], ["3", [86, 44]], ["4", [64, 24]]], def: [["D2", [40, 44]], ["D3", [60, 44]], ["D1", [30, 20]], ["D5", [50, 20]], ["D4", [70, 20]]], porteur: "2", systeme: "zone_2_3",
    prep: [{ t: 0.1, court: ["4", [[58, 28], [50, 31]]] }], moment: 1.0,
    lectures: [
      { id: "trou", indice: "Ils s'écartent : il y a un trou au milieu.", donc: "Passe au 4 au milieu.", pourquoi: "Au milieu d'une zone, le 4 est tout près du panier et personne n'est sur lui.", regarde: "D3", bon: { type: "passe", a: "4" }, def: () => ({ D2: [22, 44], D3: [78, 44], D1: [22, 21], D5: [50, 14], D4: [78, 21] }), engage: 0.7 },
      { id: "serre", indice: "Celui de droite vient fermer le milieu.", donc: "Passe au 3 sur l'aile.", pourquoi: "Il a quitté l'aile droite pour le milieu : le 3 est seul à 3 points.", regarde: "D3", bon: { type: "passe", a: "3" }, def: () => ({ D2: [23, 44], D3: [54, 45], D1: [23, 26], D5: [47, 22], D4: [64, 18] }), engage: 0.5 },
    ],
  },
  {
    id: "renverse", famille: "Avec le ballon", titre: "Renverser le jeu", resume: "La longue passe ou la courte", question: "Quelqu'un attend la longue passe ?", toi: "2",
    att: [["2", [10, 38]], ["1", [47, 58]], ["3", [94, 16]], ["4", [90, 46]]], def: [["D2", [18, 32]], ["D1", [42, 50]], ["D3", [66, 22]], ["D4", [66, 38]]], porteur: "2", systeme: "individuelle",
    prep: [], moment: 0.95,
    lectures: [
      { id: "longue", indice: "Le défenseur du 3 est parti dans la raquette.", donc: "Longue passe au 3 dans le coin.", pourquoi: "Il est trop loin de son joueur pour revenir : le 3 a le temps de tirer.", regarde: "D3", bon: { type: "passe", a: "3" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7), D1: [43, 51], ...(j.porteur === "3" ? {} : { D3: aide(j, [47, 17]) }), D4: [82, 42] }), engage: 2.4 },
      { id: "courte", indice: "Il attend sur la ligne de la longue passe.", donc: "Passe courte au 1.", pourquoi: "La longue passe serait volée. Le 1 est plus près et son défenseur a reculé.", regarde: "D3", bon: { type: "passe", a: "1" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7), ...(j.porteur === "1" ? {} : { D1: [42, 36] as Pt }), D3: aide(j, [72, 21]), D4: [82, 41] }), engage: 2.4 },
    ],
  },
  {
    id: "quatre-trois", famille: "Contre-attaque", titre: "4 contre 3", resume: "Trouver celui qui reste seul", question: "Ils sont trois : qui ont-ils oublié ?", toi: "2",
    att: [["2", [50, 72]], ["1", [14, 60]], ["3", [86, 60]], ["4", [70, 40]]], def: [["D2", [50, 44]], ["D1", [36, 26]], ["D3", [64, 26]]], porteur: "2", systeme: "inferiorite",
    prep: [{ t: 0, court: ["2", [[50, 64], [50, 54]]] }, { t: 0, court: ["1", [[13, 48], [16, 42]]] }, { t: 0, court: ["3", [[87, 48], [84, 42]]] }, { t: 0, court: ["4", [[70, 30], [60, 16]]] }], moment: 1.1,
    lectures: [
      { id: "g", indice: "Personne n'est sorti à gauche.", donc: "Passe au 1 sur l'aile.", pourquoi: "Un sur toi, un sur le 3, un sur le 4 : le 1 est seul à 3 points.", regarde: "D1", bon: { type: "passe", a: "1" }, def: (j) => ({ D2: sur(j, "2"), D1: sur(j, "4", 5), D3: sur(j, "3") }), engage: 0.8 },
      { id: "d", indice: "Personne n'est sorti à droite.", donc: "Passe au 3 sur l'aile.", pourquoi: "Un sur toi, un sur le 1, un sur le 4 : le 3 est seul à 3 points.", regarde: "D3", bon: { type: "passe", a: "3" }, def: (j) => ({ D2: sur(j, "2"), D1: sur(j, "1"), D3: sur(j, "4", 5) }), engage: 0.8 },
      { id: "sous", indice: "Ils sont sortis sur les deux ailes.", donc: "Passe au 4 sous le panier.", pourquoi: "Ils ont tous quitté la raquette : c'est le tir le plus facile du terrain.", regarde: "D3", bon: { type: "passe", a: "4" }, def: (j) => ({ D2: sur(j, "2"), D1: sur(j, "1"), D3: sur(j, "3", 6.7) }), engage: 0.8 },
    ],
  },
  {
    id: "passe-plus", famille: "Avec le ballon", titre: "La passe de plus", resume: "Bon tir ou meilleur tir", question: "Qui sort sur toi ?", toi: "2",
    att: [["1", [52, 61]], ["2", [15, 45]], ["4", [5, 14]], ["3", [90, 36]]], def: [["D1", [51, 52]], ["D2", [42, 26]], ["D4", [15, 18]], ["D3", [78, 31]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0.15, passe: "2" }], moment: 1.05,
    lectures: [
      { id: "coin", indice: "Le défenseur du 4 sort sur toi.", donc: "Passe au 4 dans le coin.", pourquoi: "Tu as un tir gêné, il a un tir seul : une passe de plus, et c'est un bien meilleur tir.", regarde: "D4", bon: { type: "passe", a: "4" }, def: (j) => ({ D4: sur(j, "2", 6.7), D2: [36, 26], D1: sur(j, "1"), D3: sur(j, "3") }), engage: 0.7 },
      { id: "seul", indice: "Personne ne sort : chacun reste sur son joueur.", donc: "Tire.", pourquoi: "Le 4 est marqué et toi tu es seul. Pas besoin de passe de plus.", regarde: "D4", bon: { type: "tir" }, def: (j) => ({ D4: sur(j, "4", 6.7), D2: [36, 28], D1: sur(j, "1"), D3: sur(j, "3") }), engage: 0.5 },
    ],
  },
  {
    id: "trappe", famille: "Avec le ballon", titre: "La prise à deux", resume: "Sortir le ballon du piège", question: "Qui est venu te piéger ?", toi: "2",
    att: [["2", [14, 56]], ["1", [47, 57]], ["4", [5, 14]], ["3", [90, 36]]], def: [["D2", [19, 49]], ["D1", [43, 48]], ["D4", [14, 20]], ["D3", [76, 31]]], porteur: "2", systeme: "individuelle",
    prep: [], moment: 1.0,
    lectures: [
      { id: "haut", indice: "Le défenseur du 1 vient à deux sur toi.", donc: "Passe au 1.", pourquoi: "Le deuxième défenseur vient toujours de quelqu'un : c'est lui qui est libre.", regarde: "D1", bon: { type: "passe", a: "1" }, def: (j) => ({ D1: vers(A(j, "2"), [30, 46], 7), D2: vers(A(j, "2"), [14, 30], 7), D4: sur(j, "4"), D3: aide(j, sur(j, "3", 9)) }), engage: 2.2 },
      { id: "bas", indice: "Le défenseur du 4 monte à deux sur toi.", donc: "Passe au 4 dans le coin.", pourquoi: "Il a laissé le coin vide : le 4 est seul à 3 points.", regarde: "D4", bon: { type: "passe", a: "4" }, def: (j) => ({ D4: vers(A(j, "2"), [24, 32], 7), D2: vers(A(j, "2"), [34, 54], 7), D1: sur(j, "1"), D3: aide(j, sur(j, "3", 9)) }), engage: 2.2 },
    ],
  },
  {
    id: "fond", famille: "Avec le ballon", titre: "Drive ligne de fond", resume: "Finir ou donner sous le panier", question: "Le grand vient sur toi, ou il reste sur le 5 ?", toi: "2",
    att: [["2", [8, 38]], ["5", [65, 16]], ["1", [46, 61]]], def: [["D2", [16, 34]], ["D5", [57, 17]], ["D1", [44, 51]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0, court: ["2", [[9, 28], [15, 20], [25, 16]]] }], moment: 1.3,
    lectures: [
      { id: "vient", indice: "Le grand vient sur toi.", donc: "Passe au 5 sous le panier.", pourquoi: "Il a quitté le 5, qui est seul à deux mètres du panier.", regarde: "D5", bon: { type: "passe", a: "5" }, def: (j) => ({ D5: vers(A(j, "2"), [48, 8], 8), D2: vers(A(j, "2"), [14, 36], 8), D1: sur(j, "1") }), engage: 0.8 },
      { id: "reste", indice: "Le grand reste collé au 5.", donc: "Finis au panier.", pourquoi: "La ligne de fond est ouverte et ton défenseur est derrière toi.", regarde: "D5", bon: { type: "drive" }, def: (j) => ({ D5: vers(A(j, "5"), A(j, "2"), 6.7), D2: vers(A(j, "2"), [6, 40], 10), D1: sur(j, "1") }), engage: 1.6 },
    ],
  },
  {
    id: "switch", famille: "Écrans", titre: "Un grand sur toi", resume: "Punir le switch", question: "Le grand qui te marque, il est près ou loin ?", toi: "2",
    att: [["2", [57, 57]], ["5", [20, 20]], ["1", [10, 40]], ["3", [94, 16]]], def: [["D5", [56, 50]], ["D2", [28, 18]], ["D1", [22, 34]], ["D3", [82, 20]]], porteur: "2", systeme: "individuelle",
    prep: [], moment: 0.95,
    lectures: [
      { id: "loin", indice: "Il recule, il a peur de ton drive.", donc: "Tire.", pourquoi: "Plus de deux mètres d'espace à 3 points : il t'offre le tir.", regarde: "D5", bon: { type: "tir" }, def: (j) => ({ D5: sur(j, "2", 21), D2: sur(j, "5", 6.7), D1: sur(j, "1"), D3: sur(j, "3") }), engage: 0.6 },
      { id: "pres", indice: "Il monte te coller.", donc: "Drive au panier.", pourquoi: "Un grand près de toi est trop lent pour te suivre : passe à côté de lui.", regarde: "D5", bon: { type: "drive" }, def: (j) => ({ D5: j.auto!.decide ? vers(A(j, "2"), [52, 66], 9) : sur(j, "2", 6.2), D2: sur(j, "5", 6.7), D1: sur(j, "1"), D3: sur(j, "3") }), engage: 1.7 },
    ],
  },
  {
    id: "main", famille: "Écrans", titre: "Main à main", resume: "Prendre le ballon en course", question: "Ton défenseur passe derrière, ou il te suit ?", toi: "2",
    att: [["5", [38, 53]], ["2", [10, 44]], ["1", [92, 40]]], def: [["D5", [41, 44]], ["D2", [19, 38]], ["D1", [80, 34]]], porteur: "5", systeme: "individuelle",
    prep: [{ t: 0, court: ["2", [[20, 54], [34, 60], [46, 60], [56, 58]]] }, { t: 1.0, passe: "2" }], moment: 1.6,
    lectures: [
      { id: "derriere", indice: "Il passe derrière le 5 et arrive en retard.", donc: "Tire.", pourquoi: "Le 5 lui coupe la route : tu as le temps de tirer à 3 points.", regarde: "D2", bon: { type: "tir" }, def: (j) => ({ D2: j.t < 0.7 ? [28, 44] : aide(j, [44, 36]), D5: sur(j, "5", 9), D1: sur(j, "1") }), engage: 1.6 },
      { id: "suit", indice: "Il te suit de près par-dessus.", donc: "Drive au panier.", pourquoi: "Il est derrière toi : garde ta vitesse, la raquette est ouverte.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: vers(A(j, "2"), j.auto!.decide ? [44, 72] : [40, 62], j.auto!.decide ? 10 : 6.7), D5: [32, 44], D1: sur(j, "1") }), engage: 1.7 },
    ],
  },
  {
    id: "roule", famille: "Écrans", titre: "Tu poses l'écran", resume: "Rouler ou t'écarter", question: "Ton défenseur sort sur le ballon, ou il recule ?", toi: "2",
    att: [["1", [44, 64]], ["2", [62, 48]], ["3", [8, 40]]], def: [["D1", [45, 55]], ["D2", [60, 39]], ["D3", [20, 34]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["2", [[55, 57]]] }, { t: 0.6, court: ["1", [[54, 66], [66, 63], [72, 56]]] }], moment: 1.45,
    lectures: [
      { id: "sort", indice: "Il sort sur le ballon.", donc: "Roule vers le panier.", pourquoi: "Ils sont deux sur le ballon : derrière eux, la raquette est à toi.", regarde: "D2", bon: { type: "coupe" }, def: (j) => (j.t < 0.6 ? RIEN : { D2: vers(A(j, "1"), [80, 40], 7), D1: vers(A(j, "1"), [60, 76], 7), D3: sur(j, "3") }), engage: 0.9 },
      { id: "recule", indice: "Il recule dans la raquette.", donc: "Reste dehors et demande la balle.", pourquoi: "Rouler sur lui ne sert à rien. En reculant, il te laisse un tir à 3 points.", regarde: "D2", bon: { type: "rester" }, def: (j) => (j.t < 0.6 ? RIEN : { D2: coupe(j) || A(j, "2")[1] < 52 ? sur(j, "2") : [56, 28], D1: [41, 56], D3: sur(j, "3") }), engage: 1.4 },
    ],
  },
  {
    id: "poste", famille: "Jeu intérieur", titre: "Donner au 5", resume: "Servir le poste ou pas", question: "Le défenseur du 5 est devant lui ou en retard ?", toi: "2",
    att: [["2", [16, 42]], ["5", [36, 21]], ["1", [46, 58]], ["3", [90, 36]]], def: [["D2", [24, 36]], ["D5", [42, 18]], ["D1", [45, 49]], ["D3", [76, 31]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0, court: ["5", [[38, 17]]] }], moment: 0.95,
    lectures: [
      { id: "retard", indice: "Il est en retard, de l'autre côté de la raquette.", donc: "Passe au 5.", pourquoi: "Le 5 a deux mètres d'avance tout près du panier : sers-le tout de suite.", regarde: "D5", bon: { type: "passe", a: "5" }, def: (j) => ({ D5: [56, 17], D2: vers(A(j, "2"), [30, 50], 7), D1: sur(j, "1"), D3: sur(j, "3", 9) }), engage: 0.7 },
      { id: "devant", indice: "Il est passé devant, et le défenseur du 1 vient l'aider.", donc: "Passe au 1.", pourquoi: "La passe au 5 est coupée. Celui qui l'aide a laissé le 1 seul.", regarde: "D5", bon: { type: "passe", a: "1" }, def: (j) => ({ D5: aide(j, vers(A(j, "5"), A(j, "2"), 6.7)), D2: sur(j, "2"), D1: [45, 27], D3: sur(j, "3", 9) }), engage: 2.4 },
    ],
  },
  {
    id: "poste-coupe", famille: "Jeu intérieur", titre: "Après la passe au 5", resume: "Couper ou t'écarter", question: "Ton défenseur descend sur le 5, ou il te colle ?", toi: "2",
    att: [["2", [15, 43]], ["5", [35, 27]], ["1", [60, 60]]], def: [["D2", [23, 38]], ["D5", [40, 21]], ["D1", [59, 51]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0.15, passe: "5" }], moment: 1.2,
    lectures: [
      { id: "descend", indice: "Il descend sur le 5.", donc: "Reste dehors et demande la balle.", pourquoi: "Il t'a laissé seul à 3 points : le 5 te la rend et tu tires.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: j.t < 0.45 ? sur(j, "2") : coupe(j) ? sur(j, "2") : [38, 34], D5: vers(A(j, "5"), PANIER, 7), D1: sur(j, "1") }), engage: 1.2 },
      { id: "colle", indice: "Il reste collé à toi, côté ballon.", donc: "Coupe ligne de fond.", pourquoi: "Il est du mauvais côté : tu arrives au panier avant lui.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: j.auto!.decide ? [20, 48] : vers(A(j, "2"), [30, 52], 6.7), D5: vers(A(j, "5"), [44, 34], 6.7), D1: sur(j, "1") }), engage: 1.2 },
    ],
  },
  {
    id: "zone-coin", famille: "Contre une zone", titre: "Le coin de la zone", resume: "Attaquer la zone 3-2", question: "Le défenseur du bas sort sur toi, ou il garde le coin ?", toi: "2",
    att: [["2", [16, 46]], ["4", [5, 14]], ["5", [50, 30]], ["1", [58, 62]]], def: [["D1", [50, 47]], ["D2", [30, 40]], ["D3", [70, 40]], ["D4", [36, 18]], ["D5", [62, 18]]], porteur: "1", systeme: "zone_3_2",
    prep: [{ t: 0.1, passe: "2" }], moment: 1.05,
    lectures: [
      { id: "sort", indice: "Il sort sur toi.", donc: "Passe au 4 dans le coin.", pourquoi: "En zone 3-2, il est le seul à pouvoir garder le coin : s'il sort, c'est vide.", regarde: "D4", bon: { type: "passe", a: "4" }, def: (j) => ({ D4: vers(A(j, "2"), [22, 26], 7), D2: vers(A(j, "2"), [34, 44], 7), D1: [48, 42], D3: [66, 38], D5: [54, 18] }), engage: 0.8 },
      { id: "garde", indice: "Il va dans le coin et le milieu est vide.", donc: "Passe au 5 au milieu.", pourquoi: "La zone s'est ouverte : le 5 reçoit face au panier sans personne sur lui.", regarde: "D4", bon: { type: "passe", a: "5" }, def: (j) => ({ D4: sur(j, "4"), D2: vers(A(j, "2"), [20, 24], 7), D1: [58, 54], D3: [72, 38], D5: [66, 16] }), engage: 0.8 },
    ],
  },
];
