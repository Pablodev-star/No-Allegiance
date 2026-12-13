export interface Objective {
  id: string;
  text: string;
  /** World target for markers and the minimap. */
  target?: { x: number; z: number };
}

export interface MissionDef {
  id: string;
  title: string;
  chapter: string;
  type: 'main' | 'side';
  giver: string;
  description: string;
  reward: number;
  objectives: Objective[];
  locked?: string;
}

export const MISSIONS: MissionDef[] = [
  {
    id: 'prologue',
    title: 'Off the Bus',
    chapter: 'Prologue',
    type: 'main',
    giver: 'Marisol Duarte',
    description:
      'Solmera Bay. You came with a duffel bag, a debt and a name scribbled on a napkin: Marisol. She runs the taco truck by the pier and, apparently, knows who paid for your motel room.',
    reward: 250,
    objectives: [
      { id: 'talk', text: 'Talk to Marisol at the taco truck', target: { x: 278, z: 437 } },
      { id: 'bag', text: 'Pick up your duffel bag', target: { x: 252, z: 421 } },
      { id: 'motel', text: 'Go to the Zest Motel', target: { x: 58, z: 347 } },
    ],
  },
  {
    id: 'ch1',
    title: 'Saints & Sinners',
    chapter: 'Chapter One',
    type: 'main',
    giver: 'Unknown Caller',
    description: 'Someone has been paying your bills. Someone wants something in return.',
    reward: 0,
    objectives: [],
    locked: 'Coming in Phase 5',
  },
  {
    id: 'side-photos',
    title: 'Postcards from the Bay',
    chapter: 'Side Job',
    type: 'side',
    giver: 'Tío Beto',
    description: 'An old photographer wants fresh shots of the city\'s landmarks for his gallery.',
    reward: 0,
    objectives: [],
    locked: 'Coming in Phase 5',
  },
  {
    id: 'side-wheel',
    title: 'Round and Round',
    chapter: 'Side Job',
    type: 'side',
    giver: 'Pier Operator',
    description: 'Someone keeps stopping the Ferris wheel at the top. On purpose.',
    reward: 0,
    objectives: [],
    locked: 'Coming in Phase 5',
  },
];

export const missionById = (id: string): MissionDef | undefined => MISSIONS.find((m) => m.id === id);
