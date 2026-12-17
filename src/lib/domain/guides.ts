/**
 * Fiches du mouvement (lot 2, souhait 3) : deux photos, début et fin, et 3 ou 4 consignes. Les photos
 * viennent de Free Exercise DB (domaine public, voir public/guides/LICENCE.txt) ; quand elles diffèrent
 * de la façon de faire à la maison (kettlebell, deux haltères, banc), `photoNote` le dit.
 */
export type Guide = {
  /** Slug de l'exercice au catalogue, ou clé d'une étape d'échauffement ou de retour au calme. */
  key: string
  /** Anciens slugs du même mouvement (catalogue de la salle) : leur fiche est celle-ci. */
  aliases: string[]
  name: string
  /** Début et fin du mouvement ; `end` nul pour une position tenue, montrée par une seule photo. */
  photos: { start: string; end: string | null }
  /** « Sur la photo : … », quand la photo ne montre pas exactement la façon de faire, ou `null`. */
  photoNote: string | null
  cues: string[]
}

type Entry = Omit<Guide, 'photos' | 'aliases' | 'photoNote'> & {
  aliases?: string[]
  photoNote?: string
  /** Une seule photo (`/guides/<clé>.webp`) : la position ne change pas du début à la fin. */
  singlePhoto?: boolean
}

const guide = ({ aliases = [], photoNote, singlePhoto = false, ...entry }: Entry): Guide => ({
  ...entry,
  aliases,
  photoNote: photoNote ?? null,
  photos: singlePhoto
    ? { start: `/guides/${entry.key}.webp`, end: null }
    : { start: `/guides/${entry.key}-debut.webp`, end: `/guides/${entry.key}-fin.webp` },
})

export const GUIDES: readonly Guide[] = [
  // Programme maison : bas du corps.
  guide({
    key: 'squat-goblet',
    aliases: ['goblet-squat'],
    name: 'Goblet squat',
    photoNote: 'Sur la photo : un kettlebell ; à la maison, l’haltère tenu debout contre la poitrine.',
    cues: [
      'Tenez l’haltère debout contre la poitrine, les mains sous le disque du haut.',
      'Pieds un peu plus larges que les hanches, pointes légèrement ouvertes.',
      'Descendez en poussant les genoux vers l’extérieur, dos droit, talons au sol.',
      'Remontez en poussant dans tout le pied, sans arrondir le dos.',
    ],
  }),
  guide({
    key: 'fentes-arriere-goblet',
    aliases: ['fentes-arriere-halteres'],
    name: 'Fentes arrière, haltère contre la poitrine',
    photoNote: 'Sur la photo : deux haltères le long du corps ; à la maison, un seul, contre la poitrine.',
    cues: [
      'Tenez l’haltère contre la poitrine, buste droit.',
      'Reculez d’un grand pas et descendez jusqu’à ce que le genou arrière frôle le sol.',
      'Le genou avant reste au-dessus du pied, sans rentrer vers l’intérieur.',
      'Poussez dans le talon avant pour revenir pieds joints.',
    ],
  }),
  guide({
    key: 'pont-fessier-leste',
    name: 'Pont fessier, haltère sur les hanches',
    photoNote: 'Sur la photo : une barre ; à la maison, l’haltère en travers des hanches, tenu à deux mains.',
    cues: [
      'Allongé sur le dos, genoux pliés, pieds à plat à la largeur des hanches.',
      'Posez l’haltère en travers des hanches et tenez-le à deux mains.',
      'Montez les hanches en serrant les fessiers, jusqu’à aligner genoux, hanches et épaules.',
      'Marquez une seconde en haut, puis redescendez lentement.',
    ],
  }),
  guide({
    key: 'mollets-une-jambe',
    name: 'Mollets sur une jambe, sur une marche',
    photoNote: 'Sur la photo : les deux pieds sur une cale et deux haltères ; à la maison, un seul pied sur une marche.',
    cues: [
      'Avant du pied sur le bord d’une marche, une main au mur pour l’équilibre.',
      'Laissez descendre le talon le plus bas possible, sans rebond.',
      'Montez sur la pointe le plus haut possible et tenez une seconde.',
      'Genou tendu sans être bloqué : le mouvement vient de la cheville.',
    ],
  }),
  guide({
    key: 'sdt-roumain-haltere',
    aliases: ['sdt-roumain-halteres'],
    name: 'Soulevé de terre roumain, haltère à deux mains',
    photoNote: 'Sur la photo : deux haltères ; à la maison, un seul, tenu à deux mains devant les cuisses.',
    cues: [
      'Debout, pieds à la largeur des hanches, l’haltère à deux mains devant les cuisses.',
      'Poussez les fesses vers l’arrière, genoux légèrement fléchis, dos plat.',
      'Descendez l’haltère le long des jambes jusqu’à sentir l’arrière des cuisses s’étirer.',
      'Remontez en poussant les hanches vers l’avant, sans vous cambrer en haut.',
    ],
  }),
  guide({
    key: 'squat-bulgare',
    aliases: ['split-squat-bulgare'],
    name: 'Squat bulgare, pied arrière sur une chaise',
    photoNote: 'Sur la photo : deux haltères et un banc ; à la maison, un haltère contre la poitrine et une chaise.',
    cues: [
      'Dessus du pied arrière posé sur une chaise, pied avant à un grand pas devant.',
      'Descendez droit vers le bas, jusqu’à la cuisse avant parallèle au sol.',
      'Le genou avant suit la direction du pied.',
      'Poussez dans le talon avant pour remonter.',
    ],
  }),
  guide({
    key: 'pont-fessier-une-jambe',
    name: 'Pont fessier sur une jambe',
    cues: [
      'Allongé sur le dos, un pied à plat, l’autre jambe tendue vers le plafond.',
      'Montez les hanches en poussant dans le talon au sol, bassin à l’horizontale.',
      'Marquez une seconde en haut, puis redescendez lentement.',
      'Plus dur : épaules sur le bord du canapé, pour descendre les hanches plus bas.',
    ],
  }),
  guide({
    key: 'gainage-planche',
    name: 'Gainage planche',
    cues: [
      'Avant-bras au sol, coudes sous les épaules.',
      'Corps aligné de la tête aux talons, sans creuser ni lever les fesses.',
      'Serrez les fessiers, rentrez légèrement le ventre et respirez calmement.',
      'Plus dur : levez un pied, ou posez les pieds sur une chaise.',
    ],
  }),
  guide({
    key: 'gainage-lateral',
    name: 'Gainage latéral',
    cues: [
      'Sur le côté, avant-bras au sol, coude sous l’épaule.',
      'Montez les hanches pour aligner la tête, le bassin et les pieds.',
      'Ne laissez pas les hanches retomber vers le sol.',
      'Plus facile : genoux pliés et posés au sol. Plus dur : levez la jambe du dessus.',
    ],
  }),
  guide({
    key: 'releve-de-jambes',
    name: 'Relevé de jambes',
    photoNote: 'Sur la photo : sur un banc ; à la maison, allongé au sol, mains sous les fesses.',
    cues: [
      'Allongé sur le dos, mains sous les fesses, jambes tendues, bas du dos plaqué au sol.',
      'Montez les jambes jusqu’à la verticale, sans élan.',
      'Redescendez lentement, sans poser les pieds.',
      'Plus dur : redescendez en 4 secondes, ou décollez les fesses du sol en haut.',
    ],
  }),
  // Programme maison : haut du corps.
  guide({
    key: 'pompes',
    name: 'Pompes',
    cues: [
      'Mains un peu plus larges que les épaules, corps gainé de la tête aux pieds.',
      'Descendez la poitrine près du sol, coudes à environ 45° du corps.',
      'Poussez le sol pour remonter, sans creuser le bas du dos.',
      'Plus facile : mains sur une chaise, sous 8 au sol. Plus dur : au sol, puis pieds sur la chaise.',
    ],
  }),
  guide({
    key: 'rowing-un-bras',
    aliases: ['rowing-haltere-un-bras'],
    name: 'Rowing un bras',
    photoNote: 'Sur la photo : une main sur un banc ; à la maison, sur une chaise.',
    cues: [
      'Une main sur une chaise, dos plat, l’haltère pendu sous l’épaule.',
      'Tirez le coude vers la hanche, près du corps.',
      'Serrez l’omoplate en haut, sans tourner le buste.',
      'Redescendez lentement jusqu’au bras tendu.',
    ],
  }),
  guide({
    key: 'developpe-epaules-un-bras',
    name: 'Développé épaules un bras, debout',
    cues: [
      'Debout, haltère à hauteur d’épaule, paume tournée vers l’intérieur.',
      'Serrez les fessiers et le ventre pour ne pas creuser le dos.',
      'Poussez l’haltère au-dessus de la tête jusqu’au bras tendu.',
      'Redescendez en contrôlant jusqu’à l’épaule.',
    ],
  }),
  guide({
    key: 'elevation-laterale-un-bras',
    name: 'Élévation latérale un bras',
    cues: [
      'Debout, l’autre main sur un appui, haltère le long de la cuisse.',
      'Montez le bras sur le côté, coude légèrement plié, jusqu’à hauteur d’épaule.',
      'Le coude mène le mouvement, sans hausser l’épaule.',
      'Redescendez lentement, sans balancer le buste.',
    ],
  }),
  guide({
    key: 'extension-triceps-deux-mains',
    aliases: ['extension-triceps-nuque-haltere'],
    name: 'Extension triceps au-dessus de la tête',
    cues: [
      'Disques de l’haltère bien serrés, tenez-le à deux mains par un disque, bras tendus au-dessus de la tête.',
      'Descendez l’haltère derrière la tête en pliant seulement les coudes.',
      'Coudes serrés, pointés vers le plafond.',
      'Remontez jusqu’aux bras tendus, sans creuser le dos.',
    ],
  }),
  guide({
    key: 'developpe-sol-un-bras',
    name: 'Développé au sol un bras',
    photoNote: 'Sur la photo : un kettlebell, jambes tendues ; à la maison, l’haltère, genoux pliés.',
    cues: [
      'Allongé sur le dos, genoux pliés, coude au sol, l’haltère au-dessus du coude.',
      'Poussez l’haltère vers le plafond jusqu’au bras tendu.',
      'Redescendez lentement jusqu’à poser le coude au sol, à environ 45° du corps.',
      'Marquez un temps au sol, puis repoussez.',
    ],
  }),
  guide({
    key: 'pullover-sol',
    name: 'Pull-over au sol, haltère à deux mains',
    photoNote: 'Sur la photo : allongé sur un banc ; à la maison, au sol, genoux pliés.',
    cues: [
      'Allongé au sol, genoux pliés, l’haltère aux disques bien serrés tenu à deux mains au-dessus de la poitrine.',
      'Bras presque tendus, descendez l’haltère derrière la tête en arc de cercle.',
      'Arrêtez-vous avant que le bas du dos ne se décolle du sol.',
      'Ramenez l’haltère au-dessus de la poitrine en serrant le dos.',
    ],
  }),
  guide({
    key: 'oiseau-un-bras',
    name: 'Oiseau un bras, buste penché',
    photoNote: 'Sur la photo : buste appuyé sur un banc ; à la maison, buste penché, une main sur une chaise.',
    cues: [
      'Buste penché, dos plat, une main sur une chaise, haltère pendu sous l’épaule.',
      'Montez le bras sur le côté, coude légèrement plié, jusqu’à hauteur du dos.',
      'Pensez à écarter le coude, pas à le tirer vers la hanche.',
      'Redescendez lentement, sans tourner le buste.',
    ],
  }),
  guide({
    key: 'curl-un-bras',
    name: 'Curl un bras',
    photoNote: 'Sur la photo : deux haltères ; à la maison, un bras à la fois.',
    cues: [
      'Debout, l’haltère en main, paume vers l’avant, coude contre le corps.',
      'Pliez le coude pour monter l’haltère vers l’épaule.',
      'Le coude ne part pas vers l’avant et le buste ne balance pas.',
      'Redescendez lentement jusqu’au bras tendu.',
    ],
  }),
  // Remplaçants et variantes.
  guide({
    key: 'dead-bug',
    name: 'Dead bug',
    photoNote: 'Sur la photo : seule la jambe bouge ; à la maison, allongez aussi le bras opposé.',
    cues: [
      'Sur le dos, bras tendus vers le plafond, genoux pliés au-dessus des hanches, dos plaqué au sol.',
      'Allongez une jambe et le bras opposé vers le sol, sans décoller le dos.',
      'Revenez au centre et changez de côté.',
      'Plus dur : allongez en 4 secondes et tenez une seconde en bas.',
    ],
  }),
  guide({
    key: 'pompes-inclinees',
    name: 'Pompes, mains sur une chaise',
    photoNote: 'Sur la photo : mains sur une caisse ; à la maison, une chaise calée contre un mur.',
    cues: [
      'Mains sur le bord d’une chaise calée contre un mur, corps gainé.',
      'Descendez la poitrine vers le bord, coudes à environ 45° du corps.',
      'Poussez pour remonter, sans creuser le dos.',
      'Plus facile : mains plus hautes. Plus dur : mains plus basses, puis pompes au sol.',
    ],
  }),
  guide({
    key: 'pompes-pieds-sureleves',
    name: 'Pompes, pieds sur une chaise',
    photoNote: 'Sur la photo : pieds sur un banc ; à la maison, sur une chaise.',
    cues: [
      'Pieds sur une chaise, mains au sol un peu plus larges que les épaules.',
      'Corps gainé de la tête aux pieds, sans laisser tomber les hanches.',
      'Descendez la poitrine vers le sol, coudes à 45° du corps, puis poussez pour remonter.',
      'Plus dur : descendez en 4 secondes et marquez un temps en bas.',
    ],
  }),
  guide({
    key: 'tractions',
    name: 'Tractions',
    cues: [
      'Suspendu à la barre, mains un peu plus larges que les épaules.',
      'Tirez les coudes vers les côtes jusqu’à passer le menton au-dessus de la barre.',
      'Sans élan des jambes.',
      'Redescendez jusqu’aux bras tendus, en contrôlant.',
    ],
  }),
  guide({
    key: 'developpe-couche-un-bras',
    name: 'Développé couché un bras',
    cues: [
      'Allongé sur un banc, pieds au sol, l’haltère à hauteur de poitrine.',
      'Poussez l’haltère vers le plafond jusqu’au bras tendu.',
      'Gardez les épaules plaquées sur le banc et le buste stable.',
      'Redescendez lentement, coude à environ 45° du corps.',
    ],
  }),
  guide({
    key: 'squat-sumo-haltere',
    name: 'Squat sumo, haltère entre les jambes',
    cues: [
      'Pieds bien plus écartés que les hanches, pointes tournées vers l’extérieur.',
      'Tenez l’haltère à deux mains par un disque, bras tendus entre les jambes.',
      'Descendez, genoux dans l’axe des pieds, buste droit.',
      'Remontez en serrant les fessiers en haut.',
    ],
  }),
  guide({
    key: 'step-up-haltere',
    name: 'Montée sur une marche',
    photoNote: 'Sur la photo : deux haltères et un banc ; à la maison, un haltère et une chaise stable.',
    cues: [
      'Un pied entier sur une chaise stable ou une marche, l’haltère contre la poitrine.',
      'Montez en poussant dans le talon du pied posé, sans pousser avec l’autre jambe.',
      'Redescendez lentement du même pied.',
      'Finissez les répétitions d’une jambe avant de changer.',
    ],
  }),
  guide({
    key: 'sdt-une-jambe',
    name: 'Soulevé de terre sur une jambe',
    photoNote: 'Sur la photo : un kettlebell, sans appui ; à la maison, l’haltère et une main sur une chaise.',
    cues: [
      'Debout sur une jambe, l’haltère dans la main opposée, l’autre main sur le dossier d’une chaise.',
      'Penchez le buste en tendant la jambe libre vers l’arrière, dos plat.',
      'Descendez jusqu’à sentir l’arrière de la cuisse s’étirer, bassin horizontal.',
      'Remontez en poussant la hanche vers l’avant.',
    ],
  }),
  guide({
    key: 'curl-marteau-un-bras',
    aliases: ['curl-marteau'],
    name: 'Curl marteau un bras',
    photoNote: 'Sur la photo : deux haltères ; à la maison, un bras à la fois.',
    cues: [
      'Debout, l’haltère en main, paume tournée vers la cuisse.',
      'Pliez le coude pour monter l’haltère, sans tourner le poignet.',
      'Coude contre le corps, buste immobile.',
      'Redescendez lentement jusqu’au bras tendu.',
    ],
  }),
  guide({
    key: 'kickback-triceps',
    name: 'Kickback triceps',
    photoNote: 'Sur la photo : un genou sur un banc ; à la maison, une main sur une chaise, pieds au sol.',
    cues: [
      'Buste penché, dos plat, une main sur une chaise, coude collé au corps.',
      'Tendez le bras vers l’arrière jusqu’à l’aligner avec le buste.',
      'Seul l’avant-bras bouge : le coude reste en place.',
      'Revenez lentement à l’angle droit.',
    ],
  }),
  // Échauffement.
  guide({
    key: 'squat-poids-du-corps',
    name: 'Squat au poids du corps',
    cues: [
      'Pieds à la largeur des épaules, mains derrière la tête ou bras tendus devant.',
      'Descendez lentement, poitrine haute, talons au sol, genoux dans l’axe des pieds.',
      'Remontez en poussant dans tout le pied.',
      'Plus dur : descente en 4 secondes et pause en bas, ou squat bulgare.',
    ],
  }),
  guide({
    key: 'cercles-hanches',
    name: 'Cercles de hanches',
    cues: [
      'Debout sur une jambe, une main au mur si besoin.',
      'Montez l’autre genou à hauteur de hanche.',
      'Dessinez de grands cercles avec le genou, d’abord vers l’extérieur, puis vers l’intérieur.',
    ],
  }),
  guide({
    key: 'fente-rotation',
    name: 'Fente avec rotation du buste',
    photoNote: 'Sur la photo : le pas en avant puis les mains au sol ; la rotation du buste vient ensuite.',
    cues: [
      'Faites un grand pas en avant et posez les mains au sol, à l’intérieur du pied avant.',
      'Ouvrez le bras du côté de la jambe avant vers le plafond en tournant le buste.',
      'Suivez la main du regard, puis revenez et changez de côté.',
    ],
  }),
  guide({
    key: 'pont-fessier',
    name: 'Pont fessier',
    cues: [
      'Allongé sur le dos, genoux pliés, pieds à plat.',
      'Montez les hanches en serrant les fessiers.',
      'Marquez une seconde en haut, puis redescendez.',
    ],
  }),
  guide({
    key: 'cercles-bras',
    name: 'Cercles de bras',
    cues: [
      'Debout, bras tendus sur les côtés à hauteur d’épaule.',
      'Faites des cercles, petits puis de plus en plus grands.',
      'Dix vers l’avant, puis dix vers l’arrière.',
    ],
  }),
  guide({
    key: 'chat-vache',
    name: 'Dos rond, dos creux',
    cues: [
      'À quatre pattes, mains sous les épaules, genoux sous les hanches.',
      'Arrondissez le dos en rentrant le menton, en soufflant.',
      'Creusez doucement le dos en levant la tête, en inspirant.',
    ],
  }),
  guide({
    key: 'ouverture-poitrine',
    name: 'Ouverture de la poitrine',
    cues: [
      'Debout, bras tendus devant vous à hauteur d’épaule.',
      'Ouvrez les bras vers l’arrière aussi loin que possible, sans forcer.',
      'Revenez devant en croisant les bras, puis recommencez.',
    ],
  }),
  // Retour au calme.
  guide({
    key: 'etirement-quadriceps',
    name: 'Étirement des quadriceps',
    photoNote: 'Sur la photo : le pied arrière sur une marche ; à la maison, sur le canapé.',
    cues: [
      'Dos au canapé, posez le dessus du pied arrière sur l’assise.',
      'Pliez légèrement la jambe avant et gardez le buste droit.',
      'Serrez le fessier du côté étiré : l’avant de la cuisse se tend.',
      'Tenez 30 secondes par jambe en respirant calmement.',
    ],
  }),
  guide({
    key: 'etirement-ischios',
    name: 'Étirement de l’arrière des cuisses',
    singlePhoto: true,
    cues: [
      'Assis au sol, une jambe tendue, l’autre pliée, le pied contre l’intérieur de la cuisse.',
      'Penchez le buste vers le pied de la jambe tendue, depuis les hanches, dos long.',
      'Allez jusqu’à une tension nette, jamais jusqu’à la douleur.',
      'Tenez 30 secondes par jambe en respirant calmement.',
    ],
  }),
  guide({
    key: 'etirement-flechisseurs',
    name: 'Étirement de l’avant de la hanche',
    cues: [
      'Un genou au sol, l’autre pied devant, genou à angle droit.',
      'Rentrez le bassin et avancez doucement les hanches.',
      'Buste droit : l’étirement se sent à l’avant de la hanche arrière.',
      'Tenez 30 secondes par côté.',
    ],
  }),
  guide({
    key: 'etirement-fessier',
    name: 'Étirement du fessier, allongé',
    cues: [
      'Allongé sur le dos, genoux pliés, posez une cheville sur le genou opposé.',
      'Attrapez la cuisse de la jambe d’appui et ramenez-la vers la poitrine.',
      'L’étirement se sent dans la fesse de la jambe croisée.',
      'Tenez 30 secondes par côté.',
    ],
  }),
  guide({
    key: 'etirement-mollet',
    name: 'Étirement du mollet contre un mur',
    cues: [
      'Face au mur, mains en appui, une jambe tendue en arrière.',
      'Talon arrière au sol, pied pointé vers le mur.',
      'Avancez le bassin jusqu’à sentir le mollet s’étirer.',
      'Tenez 30 secondes par jambe.',
    ],
  }),
  guide({
    key: 'etirement-pectoraux',
    name: 'Étirement des pectoraux et de l’avant des épaules',
    cues: [
      'Tenez un manche à balai à deux mains, très écartées, bras tendus devant les cuisses.',
      'Montez-le au-dessus de la tête, puis un peu derrière, bras toujours tendus.',
      'Arrêtez-vous à la première tension nette dans la poitrine et l’avant des épaules.',
      'Tenez 30 secondes en respirant calmement.',
    ],
  }),
  guide({
    key: 'posture-enfant',
    name: 'Position de l’enfant',
    cues: [
      'À genoux, asseyez-vous sur les talons.',
      'Penchez-vous en avant, front au sol, bras tendus devant vous.',
      'Relâchez les épaules et respirez lentement dans le dos.',
    ],
  }),
  guide({
    key: 'etirement-triceps',
    name: 'Étirement des triceps',
    cues: [
      'Levez un bras et pliez le coude pour poser la main entre les omoplates.',
      'De l’autre main, poussez doucement le coude vers l’arrière.',
      'Gardez la tête droite et tenez 30 secondes par bras.',
    ],
  }),
  guide({
    key: 'etirement-epaule',
    name: 'Étirement de l’épaule',
    cues: [
      'Passez un bras tendu devant la poitrine.',
      'De l’autre main, ramenez-le doucement contre vous, au-dessus du coude.',
      'Gardez l’épaule basse, loin de l’oreille.',
      'Tenez 30 secondes par bras.',
    ],
  }),
]

const byName = new Map(GUIDES.flatMap((entry) => [entry.key, ...entry.aliases].map((name) => [name, entry] as const)))

/** Fiche d'un exercice (par son slug, ou un ancien slug du même mouvement) ou d'une étape, ou `null`. */
export function guideFor(slugOrKey: string | null | undefined): Guide | null {
  return slugOrKey ? (byName.get(slugOrKey) ?? null) : null
}
