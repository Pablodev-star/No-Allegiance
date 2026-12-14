/**
 * The story of No Allegiance, as data. Missions are lists of steps; each step
 * kind is run by a step class in `world/missions/steps.ts`, which in turn uses
 * the game's systems (the robbery, burglary, race, stealth and flight code).
 * Making those systems deeper later makes the story's missions deeper with
 * them: nothing here needs rewriting.
 */

/** A named place (resolved against the city at runtime) or a point. */
export type PlaceRef = string | { x: number; z: number };

export interface StepBase {
  /** Objective text shown in the HUD. */
  text?: string;
  /** A retry after failing starts again from the last checkpoint step. */
  checkpoint?: boolean;
  /** Fails if the police get involved during this step. */
  noCops?: boolean;
  /** Fails if this mission vehicle is destroyed during this step. */
  keep?: string;
  /** Seconds to finish this step. */
  timer?: number;
}

export type StepDef = StepBase &
  (
    | { kind: 'goto'; at: PlaceRef; r?: number; by?: 'foot' | 'car' | 'any'; tag?: string }
    | { kind: 'talk'; npc: string; dialogue: string }
    | { kind: 'call'; dialogue: string }
    | { kind: 'wait'; secs: number }
    | { kind: 'car'; tag: string; car: string; at: PlaceRef; yaw?: number; paint?: [number, number]; mine?: boolean }
    | { kind: 'enter'; tag: string }
    | { kind: 'chase'; tag: string; car: string; at: PlaceRef; driver: string; paint?: [number, number]; ram?: number; lose?: number; escape?: PlaceRef }
    | { kind: 'race'; route: PlaceRef[]; rivals: number; rivalCars?: string[]; car?: string; host?: string }
    | { kind: 'rob'; cat: string }
    | { kind: 'burgle'; near: PlaceRef }
    | { kind: 'lose'; min?: number }
    | { kind: 'fight'; at: PlaceRef; count: number; weapon?: string }
    | { kind: 'collect'; at: PlaceRef; label: string; item?: string; hold?: number }
    | { kind: 'fly'; craft: string; rings: { x: number; y: number; z: number }[]; r?: number; land?: PlaceRef; spawn?: { x: number; z: number; yaw: number; water?: boolean } }
    | { kind: 'arrest' }
    | { kind: 'prison' }
    | { kind: 'heist'; bank: PlaceRef }
    | { kind: 'pay'; amount: number }
    | { kind: 'give'; money?: number; item?: string; weapon?: string; ammo?: number }
    | { kind: 'fade'; title: string; body?: string; to?: PlaceRef; secs?: number }
    | { kind: 'stars'; n: number }
    | { kind: 'npc'; npc: string; show: boolean }
  );

export interface CastDef {
  /** Speaker id (portrait, name, voice). */
  id: string;
  at: PlaceRef;
  /** Faces this way (radians) or towards the player when omitted. */
  face?: number;
}

export interface MissionDef {
  id: string;
  title: string;
  chapter: number;
  type: 'main' | 'side';
  /** Speaker id of the person who gives it. */
  giver: string;
  description: string;
  reward: number;
  /** Respect earned. */
  respect: number;
  /** Where to go to start it (a marker on the map), or a phone call. */
  start: PlaceRef | 'phone';
  /** Missions that must be done first. */
  after?: string[];
  /** Only between these hours (start marker). */
  hours?: [number, number];
  /** People standing at the start (and through the mission). */
  cast?: CastDef[];
  steps: StepDef[];
  /** Can't be given up (the prison). */
  critical?: boolean;
  /** A 'phone' mission that starts straight away instead of after a call. */
  chain?: boolean;
  /** Text message after passing it. */
  outro?: { from: string; text: string };
  /** Shown under "Mission Passed". */
  passText?: string;
  /** Legacy: shown as locked in the journal. */
  locked?: string;
}

/** Live objective shown in the HUD. */
export interface Objective {
  id: string;
  text: string;
  target?: { x: number; z: number };
  /** Second line: timers, counts, race positions. */
  extra?: string;
}

export const CHAPTERS: { n: number; title: string; tagline: string }[] = [
  { n: 0, title: 'Prologue', tagline: 'Off the bus' },
  { n: 1, title: 'Small Change', tagline: 'Dez Okafor' },
  { n: 2, title: 'Salt Water', tagline: 'Nina Voss' },
  { n: 3, title: 'Inside', tagline: 'Solmera County Correctional' },
  { n: 4, title: 'The House Always Wins', tagline: 'Augusto Ortega' },
  { n: 5, title: 'No Allegiance', tagline: 'Endgame' },
];

export const chapterName = (n: number): string => (n === 0 ? 'Prologue' : `Chapter ${['One', 'Two', 'Three', 'Four', 'Five'][n - 1] ?? n}`);

const R = (x: number, y: number, z: number) => ({ x, y, z });

export const MISSIONS: MissionDef[] = [
  // ------------------------------------------------------------ prologue
  {
    id: 'p1',
    title: 'Off the Bus',
    chapter: 0,
    type: 'main',
    giver: 'nico',
    description: "Your brother Nico stopped writing in the spring. His last letter had one line underlined: 'If anything happens, find Dez in the Flats.' So here you are, with forty dollars and a bus ticket stub.",
    reward: 0,
    respect: 5,
    start: 'phone',
    chain: true,
    cast: [{ id: 'dez', at: 'dez' }],
    steps: [
      { kind: 'call', dialogue: 'p1_letter' },
      { kind: 'goto', text: "Find Dez's garage in the Flats", at: 'dez', r: 5, by: 'any' },
      { kind: 'talk', text: 'Talk to Dez', npc: 'dez', dialogue: 'p1_dez' },
    ],
    passText: "Dez's back room is yours for now",
    outro: { from: 'Dez', text: "Get some sleep, kid. When you're ready to earn, come find me." },
  },
  {
    id: 'p2',
    title: 'Hot Wheels',
    chapter: 0,
    type: 'main',
    giver: 'dez',
    description: 'Dez has a buyer for a Kessler Vento 930 that sleeps outside the Hotel Palms every night. Bring it back without a scratch and without a tail.',
    reward: 400,
    respect: 10,
    start: 'dez',
    after: ['p1'],
    cast: [{ id: 'dez', at: 'dez' }],
    steps: [
      { kind: 'talk', text: 'Talk to Dez', npc: 'dez', dialogue: 'p2_brief' },
      { kind: 'car', tag: 'vento', car: 'vento', at: 'hotelPalms', paint: [0xd92b3a, 0x1a1a1a] },
      { kind: 'goto', text: 'Go to the Hotel Palms', at: 'hotelPalms', r: 14, by: 'any', checkpoint: true },
      { kind: 'enter', text: 'Steal the red Vento', tag: 'vento', keep: 'vento' },
      { kind: 'lose', text: 'Lose the police', keep: 'vento' },
      { kind: 'goto', text: "Bring the Vento to Dez's garage", at: 'dez', r: 7, by: 'car', tag: 'vento', keep: 'vento', checkpoint: true },
      { kind: 'talk', text: 'Talk to Dez', npc: 'dez', dialogue: 'p2_done' },
    ],
    passText: 'Clean work',
  },
  // ------------------------------------------------------------ chapter one
  {
    id: 'c1a',
    title: 'Corner Store',
    chapter: 1,
    type: 'main',
    giver: 'dez',
    description: "A store owner on Route 9 has been telling the police which cars come and go from Dez's garage. Dez wants him to understand how things work in the Flats.",
    reward: 300,
    respect: 15,
    start: 'dez',
    after: ['p2'],
    cast: [{ id: 'dez', at: 'dez' }],
    steps: [
      { kind: 'talk', text: 'Talk to Dez', npc: 'dez', dialogue: 'c1a_brief' },
      { kind: 'give', weapon: 'pistol', ammo: 36 },
      { kind: 'rob', text: 'Hold up a MART convenience store', cat: 'mart', checkpoint: true },
      { kind: 'lose', text: 'Lose the police', min: 2 },
      { kind: 'goto', text: "Go back to Dez's garage", at: 'dez', r: 5, by: 'any' },
      { kind: 'talk', text: 'Talk to Dez', npc: 'dez', dialogue: 'c1a_done' },
    ],
  },
  {
    id: 'c1b',
    title: 'Too Good to Be True',
    chapter: 1,
    type: 'main',
    giver: 'cole',
    description: 'A smooth talker named Cole Brandt says he knows where Nico went. He wants two hundred dollars for it, at the truck stop diner.',
    reward: 200,
    respect: 15,
    start: 'truckStop',
    after: ['c1a'],
    cast: [{ id: 'cole', at: 'truckStop' }],
    steps: [
      { kind: 'talk', text: 'Meet Cole Brandt', npc: 'cole', dialogue: 'c1b_meet' },
      { kind: 'pay', amount: 200 },
      { kind: 'npc', npc: 'cole', show: false },
      { kind: 'chase', text: 'Cole scammed you! Stop his car', tag: 'cole', car: 'ryu', at: 'truckStopRoad', driver: 'cole', paint: [0xf2c14a, 0x1a1a1a], ram: 0.55, lose: 260, checkpoint: true },
      { kind: 'talk', text: 'Get your money back', npc: 'cole', dialogue: 'c1b_caught' },
      { kind: 'give', money: 200 },
    ],
    passText: 'Nico flew night runs for the Vosses',
  },
  {
    id: 'c1c',
    title: 'House Call',
    chapter: 1,
    type: 'main',
    giver: 'dez',
    description: "A client of Dez's wants a lockbox from a house in Palmcrest. Dez says it's an easy job. Dez always says that.",
    reward: 500,
    respect: 20,
    start: 'dez',
    after: ['c1b'],
    hours: [20, 5],
    cast: [{ id: 'dez', at: 'dez' }],
    steps: [
      { kind: 'talk', text: 'Talk to Dez', npc: 'dez', dialogue: 'c1c_brief' },
      { kind: 'burgle', text: 'Break into the Palmcrest house and fence its contents', near: 'palmHouse', checkpoint: true },
      { kind: 'call', dialogue: 'c1c_key' },
      { kind: 'collect', text: "Search Nico's locker at the Cutter Field hangar", at: 'hangar', label: "Nico's locker", item: 'flightLog', hold: 1.2, checkpoint: true },
      { kind: 'goto', text: "Go back to Dez's garage", at: 'dezNear', r: 10, by: 'any' },
      { kind: 'fight', text: "Halloran's men are wrecking the garage! Take them out", at: 'dez', count: 4, weapon: 'pistol', checkpoint: true },
      { kind: 'talk', text: 'Check on Dez', npc: 'dez', dialogue: 'c1c_after' },
    ],
    passText: 'Someone wants Nico buried',
  },
  // ------------------------------------------------------------ chapter two
  {
    id: 'c2a',
    title: 'Cold Storage',
    chapter: 2,
    type: 'main',
    giver: 'nina',
    description: "Nina Voss runs the night side of her father's docks. She'll talk about Nico if you move a refrigerated truck to Route 9 without a single cop looking at it.",
    reward: 600,
    respect: 20,
    start: 'coldStorage',
    after: ['c1c'],
    cast: [{ id: 'nina', at: 'coldStorage' }],
    steps: [
      { kind: 'talk', text: 'Talk to Nina Voss', npc: 'nina', dialogue: 'c2a_brief' },
      { kind: 'car', tag: 'reefer', car: 'mover', at: 'coldStorageLot', paint: [0xf0f0f0, 0x2f6fb5] },
      { kind: 'enter', text: 'Get in the truck', tag: 'reefer', keep: 'reefer', checkpoint: true },
      { kind: 'goto', text: 'Deliver the truck to the Route 9 warehouse · no cops', at: 'r9Warehouse', r: 9, by: 'car', tag: 'reefer', keep: 'reefer', noCops: true },
      { kind: 'call', dialogue: 'c2a_done' },
    ],
  },
  {
    id: 'c2b',
    title: "Kiki's Rules",
    chapter: 2,
    type: 'main',
    giver: 'kiki',
    description: 'Kiki Lau was the last person to see Nico drive anywhere. She only talks to people who can beat her.',
    reward: 750,
    respect: 25,
    start: 'kiki',
    after: ['c2a'],
    hours: [19, 4],
    cast: [{ id: 'kiki', at: 'kiki' }],
    steps: [
      { kind: 'talk', text: 'Talk to Kiki', npc: 'kiki', dialogue: 'c2b_brief' },
      { kind: 'car', tag: 'racer', car: 'ravager', at: 'kikiGrid', paint: [0x2a2a30, 0xff3e6c], mine: true },
      { kind: 'race', text: 'Win the race', route: ['race1a', 'race1b', 'race1c', 'race1d', 'race1e', 'race1f', 'race1g'], rivals: 3, rivalCars: ['tempesta', 'ryu', 'hopper'], car: 'racer', host: 'kiki', checkpoint: true },
      { kind: 'talk', text: 'Talk to Kiki', npc: 'kiki', dialogue: 'c2b_done' },
    ],
    passText: 'The Ravager is yours',
  },
  {
    id: 'c2c',
    title: 'Island Hop',
    chapter: 2,
    type: 'main',
    giver: 'nina',
    description: "A package is coming in by boat outside the bay. Nina needs someone to fly the Pelican out, collect the drop markers and bring the plane back down on the water. Nico used to do this run.",
    reward: 900,
    respect: 25,
    start: 'marina',
    after: ['c2b'],
    cast: [{ id: 'nina', at: 'marina' }],
    steps: [
      { kind: 'talk', text: 'Talk to Nina', npc: 'nina', dialogue: 'c2c_brief' },
      {
        kind: 'fly',
        text: 'Board the Pelican and fly through the drop markers',
        craft: 'pelican',
        rings: [R(470, 22, 715), R(330, 32, 790), R(160, 38, 770), R(20, 30, 700), R(180, 26, 640), R(420, 18, 690)],
        land: 'pelicanDock',
        spawn: { x: 560, z: 660, yaw: 5.11, water: true },
        checkpoint: true,
      },
      { kind: 'talk', text: 'Bring the package to Nina', npc: 'nina', dialogue: 'c2c_done' },
    ],
  },
  {
    id: 'c2d',
    title: 'Lighthouse',
    chapter: 2,
    type: 'main',
    giver: 'nina',
    description: 'Nina says the people who paid for the package want to meet whoever flew it. Midnight, at the lighthouse. She says she will be there.',
    reward: 0,
    respect: 10,
    start: 'phone',
    after: ['c2c'],
    steps: [
      { kind: 'call', dialogue: 'c2d_call' },
      { kind: 'goto', text: 'Go to the lighthouse', at: 'lighthouse', r: 8, by: 'any' },
      { kind: 'wait', text: 'Wait for Nina', secs: 6 },
      { kind: 'stars', n: 3 },
      { kind: 'call', dialogue: 'c2d_marsh' },
      { kind: 'arrest' },
    ],
    passText: 'Nina sold you out',
  },
  // ------------------------------------------------------------ chapter three
  {
    id: 'c3a',
    title: 'Lockdown',
    chapter: 3,
    type: 'main',
    giver: 'nico',
    description: "Solmera County Correctional. Detective Marsh made sure you'd never see a lawyer. You are not alone in the cell.",
    reward: 0,
    respect: 30,
    start: 'phone',
    chain: true,
    after: ['c2d'],
    critical: true,
    steps: [{ kind: 'prison', text: 'Escape from the prison' }],
    passText: 'Free, together',
  },
  {
    id: 'c3b',
    title: 'Over the Wall',
    chapter: 3,
    type: 'main',
    giver: 'nico',
    description: "Out through the storm drain, soaked, wanted and with your brother. The whole county is looking for you.",
    reward: 0,
    respect: 20,
    start: 'phone',
    chain: true,
    after: ['c3a'],
    steps: [
      { kind: 'stars', n: 3 },
      { kind: 'lose', text: 'Lose the police', checkpoint: true },
      { kind: 'goto', text: "Get to Nico's hideout at the Coral Motel", at: 'hideout', r: 5, by: 'any' },
      { kind: 'call', dialogue: 'c3b_talk' },
    ],
    passText: "Halloran's ledger",
    outro: { from: 'Nico', text: 'Ortega wants to meet you. Club on Main Street. Be nice, he owns the room.' },
  },
  // ------------------------------------------------------------ chapter four
  {
    id: 'c4a',
    title: 'Introductions',
    chapter: 4,
    type: 'main',
    giver: 'ortega',
    description: "Augusto Ortega owns the nights in Solmera Bay and hates Grant Halloran more than he loves money. That is saying something.",
    reward: 400,
    respect: 20,
    start: 'club',
    after: ['c3b'],
    cast: [{ id: 'ortega', at: 'club' }],
    steps: [
      { kind: 'talk', text: 'Talk to Ortega', npc: 'ortega', dialogue: 'c4a_brief' },
      { kind: 'goto', text: 'Case the bank: the front', at: 'bankFront', r: 8, by: 'any', checkpoint: true },
      { kind: 'goto', text: 'Case the bank: the service alley', at: 'bankBack', r: 8, by: 'any' },
      { kind: 'goto', text: 'Case the bank: the guard change across the street', at: 'bankCross', r: 9, by: 'any' },
      { kind: 'call', dialogue: 'c4a_done' },
    ],
  },
  {
    id: 'c4b',
    title: 'Tools of the Trade',
    chapter: 4,
    type: 'main',
    giver: 'ortega',
    description: 'The plan needs a security van with real plates. One makes the rounds near the harbor every evening.',
    reward: 700,
    respect: 20,
    start: 'phone',
    after: ['c4a'],
    steps: [
      { kind: 'call', dialogue: 'c4b_call' },
      { kind: 'car', tag: 'armored', car: 'carrier', at: 'harborYard', paint: [0x3a4a5a, 0xf2c14a] },
      { kind: 'enter', text: 'Steal the security van', tag: 'armored', keep: 'armored', checkpoint: true },
      { kind: 'lose', text: 'Lose the police', keep: 'armored' },
      { kind: 'goto', text: "Take the van to Ortega's warehouse", at: 'ortegaYard', r: 9, by: 'car', tag: 'armored', keep: 'armored' },
    ],
  },
  {
    id: 'c4c',
    title: 'The Big Score',
    chapter: 4,
    type: 'main',
    giver: 'ortega',
    description: "Halloran's campaign fund sits in the Bluefin vault, along with whatever he is hiding. Get in at night, crack the vault and get out without being seen. Then run.",
    reward: 5000,
    respect: 50,
    start: 'ortegaYard',
    after: ['c4b'],
    hours: [21, 4],
    cast: [{ id: 'ortega', at: 'ortegaYard' }],
    steps: [
      { kind: 'talk', text: 'Talk to Ortega', npc: 'ortega', dialogue: 'c4c_brief' },
      { kind: 'heist', text: 'Rob the Bluefin vault without being seen', bank: 'bank', checkpoint: true },
      { kind: 'lose', text: 'Lose the police', min: 4, checkpoint: true },
      { kind: 'goto', text: "Bring the money to Ortega's warehouse", at: 'ortegaYard', r: 8, by: 'any' },
      { kind: 'talk', text: 'Talk to Ortega', npc: 'ortega', dialogue: 'c4c_done' },
      { kind: 'fight', text: "It's a setup! Fight your way out", at: 'ortegaYard', count: 5, weapon: 'pistol' },
      { kind: 'call', dialogue: 'c4c_after' },
    ],
    passText: 'Ortega sold you to Halloran',
  },
  // ------------------------------------------------------------ chapter five
  {
    id: 'c5a',
    title: 'Paper Trail',
    chapter: 5,
    type: 'main',
    giver: 'nico',
    description: "Nina has the ledger and she is running for her father's yacht. Catch her before she reaches the marina.",
    reward: 0,
    respect: 30,
    start: 'phone',
    after: ['c4c'],
    steps: [
      { kind: 'call', dialogue: 'c5a_call' },
      { kind: 'chase', text: "Stop Nina's car before she reaches the marina", tag: 'nina', car: 'regent', at: 'ninaStart', driver: 'nina', paint: [0xf4f1ea, 0x1a1a1a], ram: 0.5, lose: 280, escape: 'marina', checkpoint: true },
      { kind: 'talk', text: 'Talk to Nina', npc: 'nina', dialogue: 'c5a_caught' },
      { kind: 'give', item: 'ledger' },
    ],
    passText: 'You have the ledger',
  },
  {
    id: 'c5b',
    title: 'Wings',
    chapter: 5,
    type: 'main',
    giver: 'nico',
    description: "Every cop in the county, Marsh, Halloran's men. One way out: Nico's old plane at Cutter Field, and a newspaper editor in the next state who'd love to read a ledger.",
    reward: 10000,
    respect: 80,
    start: 'phone',
    chain: true,
    after: ['c5a'],
    steps: [
      { kind: 'call', dialogue: 'c5b_call' },
      { kind: 'stars', n: 4 },
      { kind: 'goto', text: 'Get to Cutter Field', at: 'cutter', r: 20, by: 'any', checkpoint: true },
      {
        kind: 'fly',
        text: 'Steal the Vantage jet and fly out of the bay',
        craft: 'vantage',
        rings: [R(560, 45, -706), R(760, 80, -640), R(830, 120, -420), R(800, 160, -150), R(840, 190, 120)],
        r: 18,
        checkpoint: true,
      },
      { kind: 'fade', title: 'Three days later', body: "The Solmera Courier ran the ledger on its front page. Councilman Halloran resigned by noon. Detective Marsh didn't come to work. Nobody has seen Augusto Ortega since. And you came back. Of course you came back.", to: 'arrival', secs: 9 },
      { kind: 'call', dialogue: 'c5b_end' },
    ],
    passText: 'The end. Solmera Bay is yours.',
  },
  // ------------------------------------------------------------ side jobs
  {
    id: 's_export',
    title: 'Export List',
    chapter: 1,
    type: 'side',
    giver: 'dez',
    description: 'A buyer overseas wants three particular cars. Dez has the list; you have the hands.',
    reward: 1200,
    respect: 15,
    start: 'dezSide',
    after: ['c1a'],
    cast: [{ id: 'dez', at: 'dezSide' }],
    steps: [
      { kind: 'talk', text: 'Talk to Dez', npc: 'dez', dialogue: 's_export_brief' },
      { kind: 'car', tag: 'e1', car: 'regent', at: 'exportA', paint: [0x1a1a1a, 0xc8c8c8] },
      { kind: 'enter', text: 'Steal the black Regent in Palmcrest', tag: 'e1', keep: 'e1', checkpoint: true },
      { kind: 'goto', text: "Bring the Regent to Dez", at: 'dez', r: 7, by: 'car', tag: 'e1', keep: 'e1' },
      { kind: 'car', tag: 'e2', car: 'outrider', at: 'exportB', paint: [0x2f6b4a, 0xe8e0d0] },
      { kind: 'enter', text: 'Steal the green Outrider in Old Town', tag: 'e2', keep: 'e2', checkpoint: true },
      { kind: 'goto', text: 'Bring the Outrider to Dez', at: 'dez', r: 7, by: 'car', tag: 'e2', keep: 'e2' },
      { kind: 'car', tag: 'e3', car: 'monarque', at: 'exportC', paint: [0xf2c14a, 0x1a1a1a] },
      { kind: 'enter', text: 'Steal the gold Monarque at the Point', tag: 'e3', keep: 'e3', checkpoint: true },
      { kind: 'lose', text: 'Lose the police', keep: 'e3' },
      { kind: 'goto', text: 'Bring the Monarque to Dez', at: 'dez', r: 7, by: 'car', tag: 'e3', keep: 'e3' },
    ],
  },
  {
    id: 's_bail',
    title: 'Skipped Bail',
    chapter: 1,
    type: 'side',
    giver: 'cole',
    description: 'Cole has turned bail bondsman, for this week anyway. A client skipped court and is heading out of town in a hurry.',
    reward: 650,
    respect: 10,
    start: 'truckStop',
    after: ['c1b'],
    cast: [{ id: 'cole', at: 'truckStop' }],
    steps: [
      { kind: 'talk', text: 'Talk to Cole', npc: 'cole', dialogue: 's_bail_brief' },
      { kind: 'chase', text: 'Stop the skip', tag: 'skip', car: 'haul', at: 'truckStopRoad', driver: 'skip', paint: [0x8a6a4a, 0xe8e0d0], ram: 0.55, lose: 260, checkpoint: true },
    ],
  },
  {
    id: 's_night',
    title: 'Night Circuit',
    chapter: 2,
    type: 'side',
    giver: 'kiki',
    description: 'Kiki runs a highway sprint up Route 9 when the traffic thins out. Entry is free. Losing is not.',
    reward: 900,
    respect: 15,
    start: 'kikiNight',
    after: ['c2b'],
    hours: [20, 5],
    cast: [{ id: 'kiki', at: 'kikiNight' }],
    steps: [
      { kind: 'talk', text: 'Talk to Kiki', npc: 'kiki', dialogue: 's_night_brief' },
      { kind: 'race', text: 'Win the Route 9 sprint', route: ['race2a', 'race2b', 'race2c', 'race2d', 'race2e'], rivals: 3, rivalCars: ['tempesta', 'monarque', 'vento'], host: 'kiki', checkpoint: true },
    ],
  },
  {
    id: 's_harbor',
    title: 'Harbor Sprint',
    chapter: 2,
    type: 'side',
    giver: 'kiki',
    description: 'Down Harbor Road and around the Point. Tight corners, wet cobbles, forklifts.',
    reward: 1100,
    respect: 15,
    start: 'kikiHarbor',
    after: ['s_night'],
    cast: [{ id: 'kiki', at: 'kikiHarbor' }],
    steps: [
      { kind: 'talk', text: 'Talk to Kiki', npc: 'kiki', dialogue: 's_harbor_brief' },
      { kind: 'race', text: 'Win the Harbor Sprint', route: ['race3a', 'race3b', 'race3c', 'race3d', 'race3e', 'race3f'], rivals: 3, rivalCars: ['ryu', 'ravager', 'vento'], host: 'kiki', checkpoint: true },
    ],
  },
  {
    id: 's_school',
    title: 'Flight School',
    chapter: 3,
    type: 'side',
    giver: 'nico',
    description: "Nico wants to make a pilot of you before the big day. One lap of Cutter Field in the Arrowhawk, through his rings, and a landing he won't laugh at.",
    reward: 800,
    respect: 15,
    start: 'cutter',
    after: ['c3b'],
    cast: [{ id: 'nico', at: 'cutter' }],
    steps: [
      { kind: 'talk', text: 'Talk to Nico', npc: 'nico', dialogue: 's_school_brief' },
      {
        kind: 'fly',
        text: 'Fly through the rings and land on the runway',
        craft: 'arrowhawk',
        rings: [R(120, 18, -706), R(380, 40, -760), R(470, 55, -640), R(300, 60, -500), R(0, 50, -560), R(-150, 35, -680)],
        land: 'runway',
        spawn: { x: -150, z: -706, yaw: Math.PI / 2 },
        checkpoint: true,
      },
      { kind: 'talk', text: 'Talk to Nico', npc: 'nico', dialogue: 's_school_done' },
    ],
  },
  {
    id: 's_pizza',
    title: 'Pizza Rush',
    chapter: 1,
    type: 'side',
    giver: 'luigi',
    description: "Old Town's pizza place lost its delivery kid to the beach. Three pies, three addresses, one scooter, no excuses.",
    reward: 300,
    respect: 5,
    start: 'pizza',
    after: ['p2'],
    hours: [11, 23],
    cast: [{ id: 'luigi', at: 'pizza' }],
    steps: [
      { kind: 'talk', text: 'Talk to Luigi', npc: 'luigi', dialogue: 's_pizza_brief' },
      { kind: 'car', tag: 'scooter', car: 'putter', at: 'pizzaCurb', paint: [0xd92b3a, 0xf4f1ea], mine: true },
      { kind: 'enter', text: 'Get on the scooter', tag: 'scooter', checkpoint: true },
      { kind: 'goto', text: 'Deliver to the Town Hall', at: 'townHall', r: 7, by: 'car', timer: 60 },
      { kind: 'goto', text: 'Deliver to the Bayview School', at: 'school', r: 7, by: 'car', timer: 55 },
      { kind: 'goto', text: 'Deliver to the fire station', at: 'fireStation', r: 7, by: 'car', timer: 55 },
      { kind: 'goto', text: 'Back to the pizza place', at: 'pizza', r: 6, by: 'any' },
    ],
  },
];

export const missionById = (id: string): MissionDef | undefined => MISSIONS.find((m) => m.id === id);

/** Main missions in story order. */
export const MAIN_ORDER = MISSIONS.filter((m) => m.type === 'main').map((m) => m.id);
