// Catalog journal content, copied from the Soren website (Phil's texts and the lineup images rendered from the module).
// Each text is [English, French]. Update it from soren-site/site/assets/lineup.js and the universe home pages before a release.
export const CATALOG_PAGES = [
  {
    key: "vintage", name: ["Vintage","Vintage"],
    title: ["The future is calling. Will you be there to answer?","L'avenir vous appelle. Serez-vous là pour décrocher ?"],
    text: ["Why wait by the desk for a call that may never come? With SOREN™, the call can reach you anywhere: in the car, at the office or on the yacht.","Pourquoi attendre près du bureau un appel qui ne viendra peut-être jamais ? Avec SOREN™, l'appel peut vous joindre n'importe où : en voiture, au bureau ou sur le yacht."],
    items: [
      {img: "vintage/brick-default.webp",name: ["TX-80","TX-80"],type: ["Car phone","Téléphone de voiture"],slogan: ["For executives who cannot afford to miss a call.","Pour les dirigeants qui ne peuvent pas se permettre de manquer un appel."]},
      {img: "vintage/mobile-default.webp",name: ["Pocket 90","Pocket 90"],type: ["Mobile phone","Téléphone portable"],slogan: ["The power of the TX-80, in the palm of your hand.","La puissance du TX-80, dans le creux de la main."]},
      {img: "vintage/mobile-flip.webp",name: ["Vega","Vega"],type: ["Flip phone","Téléphone à clapet"],slogan: ["Flip it open. The call is yours.","Ouvrez-le d'un geste. L'appel est à vous."]},
      {img: "vintage/walkie-default.webp",name: ["Relay","Relay"],type: ["Walkie-talkie","Talkie-walkie"],slogan: ["Push, talk, the whole crew hears you. No number, no bill.","Appuyez, parlez, toute l'équipe vous entend. Pas de numéro, pas de facture."]},
      {img: "vintage/radio-default.webp",name: ["Sparrow","Sparrow"],type: ["Morse box","Coffret morse"],slogan: ["Fits in a cigar box. Reaches across the border.","Tient dans une boîte à cigares. Porte au-delà de la frontière."]},
      {img: "vintage/smartphone-clamsilver.webp",name: ["Kestrel","Kestrel"],type: ["Flip phone","Téléphone à clapet"],slogan: ["Tomorrow's phone, folded into today's: colour screen, photos included. Silver, black or burgundy.","Le téléphone de demain, plié dans celui d'aujourd'hui : écran couleur, photos comprises. Argent, noir ou bordeaux."]},
      {img: "vintage/pager-default.webp",name: ["Beep","Beep"],type: ["Pager","Bipeur"],slogan: ["Doctors, lawyers, reporters: be reachable, discreetly.","Médecins, avocats, reporters : restez joignables, discrètement."]},
      {img: "vintage/landline-vintage.webp",name: ["Dial","Dial"],type: ["Rotary phone","Téléphone à cadran"],slogan: ["Reliability your family has trusted for generations.","La fiabilité à laquelle votre famille se fie depuis des générations."]},
      {img: "vintage/landline-modern.webp",name: ["Desk","Desk"],type: ["Desk phone","Téléphone de bureau"],slogan: ["The professional line for the modern office.","La ligne professionnelle du bureau moderne."]},
      {img: "vintage/radio-station.webp",name: ["Sparrow Base","Sparrow Base"],type: ["Morse station","Station morse"],slogan: ["Listening every night, at the agreed hour.","À l'écoute chaque nuit, à l'heure convenue."]},
      {img: "vintage/radiobase-base.webp",name: ["Outpost","Outpost"],type: ["Radio base","Base radio"],slogan: ["VHF for the valley, shortwave for the world.","La VHF pour la vallée, les ondes courtes pour le monde."]},
      {img: "vintage/radiobase-basemil.webp",name: ["Outpost MIL","Outpost MIL"],type: ["Radio base","Base radio"],slogan: ["A command post in a box. Olive, of course.","Un poste de commandement en caisse. Olive, évidemment."]},
      {img: "vintage/desktop-default.webp",name: ["Station","Station"],type: ["Terminal","Terminal"],slogan: ["The terminal that puts your company ahead.","Le terminal qui met votre entreprise en tête."]},
      {img: "vintage/desktop-console.webp",name: ["Station 80","Station 80"],type: ["Terminal","Terminal"],slogan: ["Pure text. Pure efficiency. For operators who know their trade.","Du texte pur. De l'efficacité pure. Pour les opérateurs qui connaissent leur métier."]},
      {img: "vintage/desktop-federal.webp",name: ["Station GOV","Station GOV"],type: ["Terminal","Terminal"],slogan: ["Chosen by public administrations. Approved for sensitive records.","Choisi par les administrations. Agréé pour les dossiers sensibles."]},
      {img: "vintage/desktop-military.webp",name: ["Station MIL","Station MIL"],type: ["Terminal","Terminal"],slogan: ["Built to military standards. Ready when it matters.","Conçu selon les normes militaires. Prêt quand ça compte."]}
    ]
  },
  {
    key: "modern", name: ["Modern","Moderne"],
    title: ["Every call. Every file. Every secret.","Chaque appel. Chaque fichier. Chaque secret."],
    text: ["Smartphones, laptops and terminals since 2001. SOREN™ connects the people who matter, and the people who watch them.","Smartphones, laptops et terminaux depuis 2001. SOREN™ relie les gens qui comptent, et les gens qui les surveillent."],
    items: [
      {range: ["On the move","En déplacement"],line: ["Phones, pagers and laptops that follow you everywhere. Even when you would rather they did not.","Téléphones, bipeurs et laptops qui vous suivent partout. Même quand vous préféreriez qu'ils ne le fassent pas."]},
      {img: "modern/smartphone-default.webp",name: ["Pulse","Pulse"],type: ["Smartphone","Smartphone"],slogan: ["Our most advanced phone. Designed for people who lead.","Notre téléphone le plus avancé. Conçu pour ceux qui dirigent."]},
      {img: "modern/smartphone-clamburgundy.webp",name: ["Kestrel","Kestrel"],type: ["Flip phone","Téléphone à clapet"],slogan: ["Slim, cheap, sends photos. Pay cash, snap it shut, throw it away.","Fin, bon marché, envoie des photos. Payez en liquide, refermez-le, jetez-le."]},
      {img: "modern/mobile-default.webp",name: ["Pocket 90","Pocket 90"],type: ["Mobile phone","Téléphone portable"],slogan: ["Simple, reliable, and the battery lasts for days.","Simple, fiable, et une batterie qui tient des jours."]},
      {img: "modern/satphone-default.webp",name: ["Orbit","Orbit"],type: ["Satellite phone","Téléphone satellite"],slogan: ["When the network ends, Orbit keeps you connected.","Là où le réseau s'arrête, Orbit vous garde connecté."]},
      {img: "modern/pager-default.webp",name: ["Beep","Beep"],type: ["Pager","Bipeur"],slogan: ["The trusted choice of hospitals and emergency services.","Le choix de confiance des hôpitaux et des services d'urgence."]},
      {img: "modern/walkie-default.webp",name: ["Relay","Relay"],type: ["Walkie-talkie","Talkie-walkie"],slogan: ["Push, talk, the whole crew hears you. No number, no bill.","Appuyez, parlez, toute l'équipe vous entend. Pas de numéro, pas de facture."]},
      {img: "modern/radio-default.webp",name: ["Sparrow","Sparrow"],type: ["Morse box","Coffret morse"],slogan: ["No network, no satellite, no trace. Just dots and dashes.","Pas de réseau, pas de satellite, pas de trace. Juste des points et des traits."]},
      {img: "modern/computer-default.webp",name: ["Book","Book"],type: ["Laptop","Laptop"],slogan: ["Power and elegance, wherever business takes you.","Puissance et élégance, partout où les affaires vous mènent."]},
      {img: "modern/computer-federal.webp",name: ["Book GOV","Book GOV"],type: ["Laptop","Laptop"],slogan: ["Certified for government work. Your data stays where it belongs.","Certifié pour l'administration. Vos données restent à leur place."]},
      {img: "modern/computer-console.webp",name: ["Book Terminal","Book Terminal"],type: ["Laptop","Laptop"],slogan: ["The command line, in a laptop. For specialists only.","La ligne de commande, dans un laptop. Réservé aux spécialistes."]},
      {range: ["Installed","À installer"],line: ["Built to stay where you put them: offices, front desks, safe houses. Installation not included.","Conçus pour rester là où vous les posez : bureaux, accueils, planques. Installation non comprise."]},
      {img: "modern/landline-modern.webp",name: ["Desk","Desk"],type: ["Desk phone","Téléphone de bureau"],slogan: ["Crystal-clear calls for reception desks and boardrooms.","Des appels cristallins pour les accueils et les salles de conseil."]},
      {img: "modern/radio-station.webp",name: ["Sparrow Base","Sparrow Base"],type: ["Morse station","Station morse"],slogan: ["The old way still works when everything else is tapped.","La vieille méthode marche encore quand tout le reste est sur écoute."]},
      {img: "modern/radiobase-base.webp",name: ["Outpost","Outpost"],type: ["Radio base","Base radio"],slogan: ["VHF for the valley, shortwave for the world.","La VHF pour la vallée, les ondes courtes pour le monde."]},
      {img: "modern/desktop-default.webp",name: ["Station","Station"],type: ["Terminal","Terminal"],slogan: ["The workstation trusted by offices across the country.","Le poste de travail des bureaux de tout le pays."]},
      {img: "modern/desktop-federal.webp",name: ["Station GOV","Station GOV"],type: ["Terminal","Terminal"],slogan: ["Standard issue in federal agencies.","Équipement standard des agences fédérales."]},
      {img: "modern/desktop-console.webp",name: ["Station 80","Station 80"],type: ["Terminal","Terminal"],slogan: ["The classic interface, still serving critical systems.","L'interface classique, toujours au service des systèmes critiques."]},
      {range: ["MIL / Rugged","MIL / Renforcé"],line: ["Defense grade. Sold only to clients we cannot name.","Qualité défense. Vendus uniquement à des clients que nous ne pouvons pas nommer."]},
      {img: "modern/smartphone-military.webp",name: ["Pulse Rugged","Pulse Rugged"],type: ["Smartphone","Smartphone"],slogan: ["For field professionals. Drop-proof, dust-proof, deadline-proof.","Pour les pros du terrain. Résiste aux chocs, à la poussière et aux délais."]},
      {img: "modern/satphone-satmil.webp",name: ["Orbit MIL","Orbit MIL"],type: ["Satellite phone","Téléphone satellite"],slogan: ["Satellite link for the field. Khaki, hooded, hard to break.","La liaison satellite du terrain. Kaki, antenne sous capot, dure à casser."]},
      {img: "modern/walkie-military.webp",name: ["Relay MIL","Relay MIL"],type: ["Walkie-talkie","Talkie-walkie"],slogan: ["Team radio for operations: push to talk, everyone on site hears.","La radio d'équipe des opérations : appuyez pour parler, tout le site entend."]},
      {img: "modern/radiobase-basemil.webp",name: ["Outpost MIL","Outpost MIL"],type: ["Radio base","Base radio"],slogan: ["A command post in a box. Olive, of course.","Un poste de commandement en caisse. Olive, évidemment."]},
      {img: "modern/computer-military.webp",name: ["Book MIL","Book MIL"],type: ["Laptop","Laptop"],slogan: ["Field-ready computing for defense professionals.","L'informatique de terrain pour les professionnels de la défense."]},
      {img: "modern/desktop-military.webp",name: ["Station MIL","Station MIL"],type: ["Terminal","Terminal"],slogan: ["Hardened for command centers and secure facilities.","Renforcé pour les centres de commandement et les sites sécurisés."]},
      {img: "modern/jammer-default.webp",name: ["Hush","Hush"],type: ["Signal jammer","Brouilleur"],slogan: ["Privacy, on demand. For meetings that never happened.","La confidentialité à la demande. Pour les réunions qui n'ont jamais eu lieu."]}
    ]
  },
  {
    key: "cyberpunk", name: ["Cyberpunk","Cyberpunk"],
    title: ["You're already a customer.","Vous êtes déjà client."],
    text: ["HUDs, pads and ghost lines for a city that never stops listening. SOREN: your privacy is our product.","HUD, pads et lignes fantômes pour une ville qui n'arrête jamais d'écouter. SOREN : votre vie privée est notre produit."],
    items: [
      {range: ["Neon","Néon"],line: ["Corporate grade. Licensed, tracked, insured.","Qualité corporate. Licenciés, tracés, assurés."]},
      {img: "cyberpunk/neural-default.webp",name: ["Iris","Iris"],type: ["Neural HUD","Neuro HUD"],slogan: ["See the city the way it sees you.","Voyez la ville comme elle vous voit."]},
      {img: "cyberpunk/pad-pure.webp",name: ["Pad Pure","Pad Pure"],type: ["Pad","Pad"],slogan: ["Nothing on it but you. And our analytics.","Rien dessus, à part vous. Et nos statistiques."]},
      {img: "cyberpunk/shipconsole-neon.webp",name: ["Node Neon","Node Neon"],type: ["Console","Console"],slogan: ["Your private gateway to the grid.","Votre passerelle privée vers la grille."]},
      {img: "cyberpunk/shipconsole-tech.webp",name: ["Node Tech","Node Tech"],type: ["Console","Console"],slogan: ["Nothing to see here. That is the point.","Rien à voir ici. C'est tout l'intérêt."]},
      {img: "cyberpunk/shipconsole-jack.webp",name: ["Node Jack","Node Jack"],type: ["Console","Console"],slogan: ["No screen. No keyboard. No excuses.","Pas d'écran. Pas de clavier. Plus d'excuses."]},
      {img: "cyberpunk/jammer-neon.webp",name: ["Hush Neon","Hush Neon"],type: ["Signal jammer","Brouilleur"],slogan: ["Silence, on demand. For conversations that stay private.","Le silence, à la demande. Pour les conversations qui restent privées."]},
      {range: ["Retro","Rétro"],line: ["Street grade. Repaired, rewired, resold.","Qualité rue. Réparés, recâblés, revendus."]},
      {img: "cyberpunk/pad-field.webp",name: ["Pad Field","Pad Field"],type: ["Pad","Pad"],slogan: ["Rated for rain, dust and bad neighborhoods.","Résiste à la pluie, à la poussière et aux mauvais quartiers."]},
      {img: "cyberpunk/pad-fieldglitch.webp",name: ["Pad Glitch","Pad Glitch"],type: ["Pad","Pad"],slogan: ["The screen flickers. Your trail does too.","L'écran grésille. Votre trace aussi."]},
      {img: "cyberpunk/shipconsole-glitch.webp",name: ["Node Glitch","Node Glitch"],type: ["Console","Console"],slogan: ["The grid sees you. Node Glitch sees it first.","La grille vous voit. Node Glitch la voit avant."]},
      {img: "cyberpunk/shipconsole-console.webp",name: ["Node Phosphor","Node Phosphore"],type: ["Console","Console"],slogan: ["Old iron. Still running the city's backbone.","Du vieux matériel. Qui fait toujours tourner l'épine dorsale de la ville."]},
      {img: "cyberpunk/jammer-default.webp",name: ["Hush","Hush"],type: ["Signal jammer","Brouilleur"],slogan: ["Silence, on demand. Cash only.","Le silence, à la demande. Paiement en liquide."]}
    ]
  },
  {
    key: "space", name: ["Space opera","Space opera"],
    title: ["Calls across the void","Des appels à travers le vide"],
    text: ["SOREN Interstellar connects every ship, station and colony in known space, at only 4 to 7 business years of latency. Roaming charges apply between galaxies.","SOREN Interstellar relie chaque vaisseau, station et colonie de l'espace connu, avec seulement 4 à 7 années ouvrées de latence. Frais d'itinérance entre galaxies en sus."],
    items: [
      {range: ["Worn & carried","Porté / nomade"],line: ["On your wrist or in your hand, from dock to dock.","Au poignet ou en main, de quai en quai."]},
      {img: "space/pebble-holo.webp",name: ["Pebble","Galet"],type: ["Holo com","Holo com"],slogan: ["Light-years away, never out of reach.","À des années-lumière, toujours joignable."]},
      {img: "space/pad-pure.webp",name: ["Codex","Codex"],type: ["Pad","Pad"],slogan: ["Every log, every chart, every order. In one hand.","Chaque journal, chaque carte, chaque ordre. Dans une seule main."]},
      {img: "space/pad-field.webp",name: ["Codex Field","Codex Field"],type: ["Pad","Pad"],slogan: ["Vacuum-tested. Mostly.","Testé dans le vide. En grande partie."]},
      {img: "space/pad-fieldglitch.webp",name: ["Codex Glitch","Codex Glitch"],type: ["Pad","Pad"],slogan: ["Some data is better left unlogged.","Certaines données gagnent à ne pas être journalisées."]},
      {img: "space/jammer-default.webp",name: ["Hush Void","Hush Void"],type: ["Signal jammer","Brouilleur"],slogan: ["Radio silence, across the whole deck.","Silence radio, sur tout le pont."]},
      {range: ["Installed","Installé"],line: ["In your buildings or your ships.","Dans vos locaux ou vos vaisseaux."]},
      {img: "space/shipconsole-tech.webp",name: ["Helm","Helm"],type: ["Console","Console"],slogan: ["The bridge, standard. The crew, optional.","La passerelle, en série. L'équipage, en option."]},
      {img: "space/shipconsole-glitch.webp",name: ["Helm Glitch","Helm Glitch"],type: ["Console","Console"],slogan: ["Interference-certified for the far reaches.","Certifiée pour les interférences des confins."]},
      {img: "space/shipconsole-console.webp",name: ["Helm Phosphor","Helm Phosphore"],type: ["Console","Console"],slogan: ["Green text, zero gravity, zero frills.","Texte vert, gravité zéro, zéro fioriture."]}
    ]
  }
];
