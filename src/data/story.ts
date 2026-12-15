import type { DialogueDef, Speaker } from './dialogues';

/**
 * The cast and every scripted conversation of the story. Missions refer to
 * these by id (see `data/missions.ts`). `{first}`, `{name}` and `{nick}` are
 * replaced with the player's names.
 */
export const STORY_SPEAKERS: Record<string, Speaker> = {
  dez: {
    id: 'dez',
    name: 'Dez Okafor',
    color: '#f2a33a',
    pitch: 0.85,
    appearance: { skin: 7, hair: 2, hairColor: 9, eyes: 3, brows: 2, mouth: 1, top: 4, topColor: 13, bottom: 1, bottomColor: 2, facialHair: 4, glasses: 0, hat: 0, chain: false, watch: true },
  },
  nico: {
    id: 'nico',
    name: 'Nico',
    color: '#5ab8ff',
    pitch: 1.0,
    appearance: { skin: 2, hair: 4, hairColor: 1, eyes: 4, brows: 0, mouth: 0, top: 2, topColor: 2, bottom: 1, bottomColor: 1, facialHair: 1, glasses: 0, hat: 0, chain: false, watch: true },
  },
  cole: {
    id: 'cole',
    name: 'Cole Brandt',
    color: '#ffd24a',
    pitch: 1.15,
    appearance: { skin: 1, hair: 7, hairColor: 4, eyes: 4, brows: 1, mouth: 3, top: 3, topColor: 5, bottom: 1, bottomColor: 11, facialHair: 0, glasses: 2, hat: 0, chain: true, watch: true },
  },
  nina: {
    id: 'nina',
    name: 'Nina Voss',
    color: '#2ee6c9',
    pitch: 1.35,
    appearance: { skin: 0, hair: 8, hairColor: 5, eyes: 4, brows: 4, mouth: 4, top: 3, topColor: 1, bottom: 1, bottomColor: 1, facialHair: 0, glasses: 0, hat: 0, chain: false, watch: true },
  },
  kiki: {
    id: 'kiki',
    name: 'Kiki Lau',
    color: '#ff3e6c',
    pitch: 1.5,
    appearance: { skin: 2, hair: 6, hairColor: 10, eyes: 1, brows: 3, mouth: 1, top: 1, topColor: 10, bottom: 1, bottomColor: 1, facialHair: 0, glasses: 0, hat: 0, chain: true, watch: false },
  },
  ortega: {
    id: 'ortega',
    name: 'Augusto Ortega',
    color: '#b18cff',
    pitch: 0.7,
    appearance: { skin: 4, hair: 3, hairColor: 8, eyes: 1, brows: 2, mouth: 1, top: 3, topColor: 9, bottom: 1, bottomColor: 1, facialHair: 2, glasses: 1, hat: 0, chain: true, watch: true },
  },
  marsh: {
    id: 'marsh',
    name: 'Det. Lena Marsh',
    color: '#7ad0ff',
    pitch: 1.2,
    appearance: { skin: 3, hair: 5, hairColor: 2, eyes: 1, brows: 3, mouth: 2, top: 3, topColor: 2, bottom: 5, bottomColor: 1, facialHair: 0, glasses: 0, hat: 0, chain: false, watch: true },
  },
  halloran: { id: 'halloran', name: 'Grant Halloran', color: '#e8e4dc', pitch: 0.8 },
  luigi: {
    id: 'luigi',
    name: 'Luigi',
    color: '#ff7a3d',
    pitch: 0.9,
    appearance: { skin: 1, hair: 1, hairColor: 9, eyes: 0, brows: 2, mouth: 3, top: 0, topColor: 0, bottom: 1, bottomColor: 1, facialHair: 2, glasses: 0, hat: 0, chain: false, watch: false },
  },
  skip: { id: 'skip', name: 'Lonnie Pratt', color: '#d8c8a8', pitch: 1.1, appearance: { skin: 5, hair: 9, hairColor: 3, facialHair: 1, top: 2, topColor: 11 } },
  guard: { id: 'guard', name: 'Guard', color: '#9fb4c8', pitch: 0.75 },
  rook: {
    id: 'rook',
    name: 'Rook Varela',
    color: '#5fd38a',
    pitch: 1.05,
    appearance: { skin: 3, hair: 8, hairColor: 1, eyes: 2, brows: 1, mouth: 2, top: 3, topColor: 7, bottom: 1, bottomColor: 1, facialHair: 3, glasses: 2, hat: 0, chain: true, watch: true },
  },
  rosa: {
    id: 'rosa',
    name: 'Rosa Quintero',
    color: '#e07a5f',
    pitch: 1.1,
    appearance: { skin: 5, hair: 5, hairColor: 6, eyes: 1, brows: 2, mouth: 1, top: 1, topColor: 4, bottom: 5, bottomColor: 2, facialHair: 0, glasses: 1, hat: 0, chain: false, watch: false },
  },
  letter: { id: 'letter', name: "Nico's letter", color: '#d8c8a8', pitch: 1 },
};

const line = (speaker: string, text: string, next: string | null = null) => ({ speaker, text, next });

export const STORY_DIALOGUES: Record<string, DialogueDef> = {
  // ---------------------------------------------------------------- prologue
  p1_letter: {
    id: 'p1_letter',
    start: 'a',
    lines: {
      a: line('letter', "{first}, it's me. Things are good here. The flying pays, the sun never stops. I can't say much in a letter.", 'b'),
      b: line('letter', "If you don't hear from me for a while, don't worry. And if anything happens, find Dez Okafor in the Flats. Dez owes me. Dez will look after you.", 'c'),
      c: line('letter', "Don't come looking. I mean it this time. — N.", 'd'),
      d: {
        speaker: 'letter',
        text: 'Four months, no letters. The number on his last one is disconnected. Dez Okafor, a garage in the Flats. That is where this starts.',
        choices: [
          { text: '"Don\'t come looking." Sure, Nico.', next: null, tone: 'funny' },
          { text: 'Find Dez. Then find him.', next: null, tone: 'tough' },
        ],
      },
    },
  },
  p1_dez: {
    id: 'p1_dez',
    start: 'a',
    lines: {
      a: line('dez', "We're closed. Unless you're here to pay for the Sabre, in which case we're very open.", 'b'),
      b: {
        speaker: 'dez',
        text: 'Hold on. That face. You are Nico\'s little {first}. He showed me a photo once. You were missing a tooth in it.',
        choices: [
          { text: 'Where is he?', next: 'where', tone: 'calm' },
          { text: 'He said you owe him.', next: 'owe', tone: 'tough' },
        ],
      },
      where: line('dez', "That's the question everyone's asking. Some of them nicely. Last I saw your brother was March, in that chair, drinking my coffee and saying he had one more run to fly.", 'c'),
      owe: line('dez', "I do. He pulled me out of a car on fire on Route 9. That's the kind of debt you don't pay back, you just keep paying. Last I saw him was March, in that chair.", 'c'),
      c: line('dez', 'Then nothing. His plane is still in its hangar at Cutter Field. His apartment was cleaned out by somebody who wasn\'t a moving company.', 'd'),
      d: line('dez', "Listen. Asking questions in this town costs money. You have, what, forty dollars? So here's the deal: you work for me, you earn, and we ask around together.", 'e'),
      e: line('dez', "Lesson one is the job itself: taking cars. Talk to me again when you're ready and I'll show you. There's a cot in the back when you need it.", null),
    },
  },
  p2_brief: {
    id: 'p2_brief',
    start: 'a',
    lines: {
      a: line('dez', "Morning, sunshine. Your first job. A Kessler Vento 930 sleeps outside the Hotel Palms every night. Red, loud, owned by a dentist who doesn't deserve it.", 'b'),
      b: line('dez', 'I have a buyer in Port Tamsin who does. Walk up, get in, bring it here. Don\'t scratch it. If the cops see you, lose them before you come back.', 'c'),
      c: {
        speaker: 'dez',
        text: 'Questions?',
        choices: [
          { text: 'What if the dentist is in it?', next: 'dent', tone: 'funny' },
          { text: 'What does Nico have to do with this?', next: 'nico', tone: 'calm' },
          { text: 'No questions.', next: 'go', tone: 'tough' },
        ],
      },
      dent: line('dez', "Then you'll have a very uncomfortable conversation about flossing. Go.", null),
      nico: line('dez', "Nothing. Yet. Money opens mouths, and the mouths I need open are expensive. Go.", null),
      go: line('dez', "I like you already. Go.", null),
    },
  },
  p2_done: {
    id: 'p2_done',
    start: 'a',
    lines: {
      a: line('dez', 'Not a scratch. Look at that. Your brother drove like a grandmother, you know that? You did not get that from him.', 'b'),
      b: line('dez', 'Four hundred. Your cut. Keep it, you\'ll need it. And {first}... a guy came by while you were out. Asking about Nico. Nice suit, cheap shoes.', 'c'),
      c: line('dez', 'Nobody asks about a missing pilot in a suit. Watch yourself.', null),
    },
  },
  // ---------------------------------------------------------------- chapter one
  c1a_brief: {
    id: 'c1a_brief',
    start: 'a',
    lines: {
      a: line('dez', "Here's my problem. Somebody's been giving the Solmera P.D. the plates of every car that leaves my garage. Funny thing: the only window that sees my gate belongs to a mart.", 'b'),
      b: line('dez', "I don't want anybody hurt. I want him to understand that talking costs more than keeping quiet.", 'c'),
      c: line('dez', 'Take this. Keep it pointed at the till, not at him. Empty the register, then disappear.', 'd'),
      d: {
        speaker: 'dez',
        text: 'You good with this?',
        choices: [
          { text: "I'm good.", next: null, tone: 'tough' },
          { text: "It's for Nico.", next: 'n', tone: 'calm' },
        ],
      },
      n: line('dez', "It's for Nico. Keep telling yourself that. It helps for the first few.", null),
    },
  },
  c1a_done: {
    id: 'c1a_done',
    start: 'a',
    lines: {
      a: line('dez', 'I heard it on the scanner. Clean. The clerk will remember a face and forget it again by Friday.', 'b'),
      b: line('dez', 'And because you were so good, I have something for you. A name. Cole Brandt. He sells information. Usually some of it is true.', 'c'),
      c: line('dez', 'He says he knows where your brother went. He wants two hundred dollars to tell you. Truck stop diner on Route 9, he lives in the corner booth.', null),
    },
  },
  c1b_meet: {
    id: 'c1b_meet',
    start: 'a',
    lines: {
      a: line('cole', "Well, if it isn't the family resemblance. Sit, sit. Try the pie. Don't try the coffee.", 'b'),
      b: line('cole', 'Your brother. Pilot. Flew night freight out of Cutter Field for people who prefer not to fill out forms. I know where he was going the night he vanished.', 'c'),
      c: {
        speaker: 'cole',
        text: 'Two hundred, and it\'s yours. Cash, of course. I am old-fashioned.',
        choices: [
          { text: 'Here. Talk.', next: 'paid', tone: 'calm' },
          { text: 'If you\'re lying, I\'ll find you.', next: 'paid2', tone: 'tough' },
        ],
      },
      paid: line('cole', 'A pleasure. Now, the trick with information is timing. Hold that thought. I need the little boys\' room.', null),
      paid2: line('cole', 'Everybody says that. Hold that thought, I need the little boys\' room.', null),
    },
  },
  c1b_caught: {
    id: 'c1b_caught',
    start: 'a',
    lines: {
      a: line('cole', 'Okay! Okay! Not the face, I sell with the face!', 'b'),
      b: line('cole', "Your money. All of it. Look, the truth is better than what I was going to sell you anyway.", 'c'),
      c: line('cole', 'Nico flew for the Vosses. Harbor people. Fish by day, everything else by night. Last run was a pickup off the Keys the night he disappeared.', 'd'),
      d: line('cole', "He kept a logbook in his locker at the hangar. Pilots always do. If anybody knows where he went, it's in that book.", 'e'),
      e: {
        speaker: 'cole',
        text: 'Are we good? We\'re good. I can tell we\'re good.',
        choices: [
          { text: "We're not good.", next: 'x', tone: 'tough' },
          { text: 'Get out of here, Cole.', next: 'x', tone: 'calm' },
        ],
      },
      x: line('cole', 'Story of my life. Call me if you need anything. You won\'t have my number. That\'s fine.', null),
    },
  },
  c1c_brief: {
    id: 'c1c_brief',
    start: 'a',
    lines: {
      a: line('dez', 'A logbook. In a locker. In a hangar on an airfield with a fence and a tower. Sure. Easy.', 'b'),
      b: line('dez', 'First, I need you for a job. A client wants a lockbox out of a house in Palmcrest. Owner is out of town, but the neighbors aren\'t.', 'c'),
      c: line('dez', 'Get in quietly, take what is worth taking, sell it at the door to my guy, get out. Then we talk about that hangar.', null),
    },
  },
  c1c_key: {
    id: 'c1c_key',
    start: 'a',
    lines: {
      a: line('dez', 'Good work. Now, funny thing: my guy recognized a key in that lockbox. Hangar key. Cutter Field.', 'b'),
      b: line('dez', "It's Nico's. Somebody took it from his apartment and hid it in that house. Whoever lives there knows exactly what happened to him.", 'c'),
      c: line('dez', 'Go to the hangar. Open his locker. Find that book.', null),
    },
  },
  c1c_after: {
    id: 'c1c_after',
    start: 'a',
    lines: {
      a: line('dez', 'Ah. That stung. They were looking for the book, {first}. They asked me where you were.', 'b'),
      b: line('dez', 'One of them had a city badge in his wallet. City. Not police. Somebody at Town Hall wants your brother buried.', 'c'),
      c: {
        speaker: 'dez',
        text: "What's in the book?",
        choices: [{ text: 'Last entry: "Keys drop · V. · cold storage". Then nothing.', next: 'd', tone: 'calm' }],
      },
      d: line('dez', 'V. Voss. Nina Voss runs the night side of her father\'s docks. Cold storage is hers. Go see her. And {first}? Don\'t sleep here for a while.', null),
    },
  },
  // ---------------------------------------------------------------- chapter two
  c2a_brief: {
    id: 'c2a_brief',
    start: 'a',
    lines: {
      a: line('nina', "Nico's sibling. You have the same chin and the same bad timing. I've got the harbor police doing a walk-through in ten minutes.", 'b'),
      b: line('nina', "That reefer truck needs to be at the Route 9 warehouse, and no cop can so much as look at it. Do that, and I'll talk.", 'c'),
      c: {
        speaker: 'nina',
        text: "Don't open the back.",
        choices: [
          { text: "What's in the back?", next: 'w', tone: 'calm' },
          { text: "Wasn't going to.", next: null, tone: 'tough' },
        ],
      },
      w: line('nina', 'Fish. Very expensive fish. Go.', null),
    },
  },
  c2a_done: {
    id: 'c2a_done',
    start: 'a',
    lines: {
      a: line('nina', "Clean. Nico used to do that run in his sleep. You know he was the best pilot I've ever paid?", 'b'),
      b: line('nina', 'I don\'t know where he is. That\'s the truth. The last person who saw him driving anywhere was Kiki Lau. She runs the street races out of the mall lot.', 'c'),
      c: line('nina', "She'll only talk to people who can beat her. Good luck with that. Nobody beats Kiki.", null),
    },
  },
  c2b_brief: {
    id: 'c2b_brief',
    start: 'a',
    lines: {
      a: line('kiki', 'Nina called. You want to talk about Nico? Win, and we talk. Lose, and you buy everybody\'s tires for a month.', 'b'),
      b: line('kiki', "That black Ravager's yours tonight. Seven checkpoints, no rules, no cops if you're lucky. Try to keep up.", null),
    },
  },
  c2b_done: {
    id: 'c2b_done',
    start: 'a',
    lines: {
      a: line('kiki', "...Okay. Okay, fine. Nobody's done that in a year. Keep the Ravager, I have six.", 'b'),
      b: line('kiki', 'The night Nico vanished, he came here at two in the morning. He was scared. He gave me an envelope and asked me to post it if he didn\'t come back by sunrise.', 'c'),
      c: line('kiki', 'I posted it. To a newspaper. Never heard anything. Then two days later, Nina Voss came asking if he left anything with me.', 'd'),
      d: line('kiki', "I told her no. Something about the way she asked. Watch her, okay? Nico trusted her. That's not the same as being right.", null),
    },
  },
  c2c_brief: {
    id: 'c2c_brief',
    start: 'a',
    lines: {
      a: line('nina', 'You can fly? Nico said you used to steal crop dusters as a kid. Don\'t answer. I need someone in the Pelican tonight.', 'b'),
      b: line('nina', "A boat outside the bay will drop floats with lights on. Fly over each one low, the guys on board count you in. Then put her down back here on the water, gently.", 'c'),
      c: line('nina', "Full throttle, ease back on the stick, and keep her above the waves. The Pelican forgives a lot. Not everything.", null),
    },
  },
  c2c_done: {
    id: 'c2c_done',
    start: 'a',
    lines: {
      a: line('nina', "Not bad. You put her down like you meant it. Here's your cut.", 'b'),
      b: line('nina', 'The buyers are impressed. They want to meet the new pilot. Tomorrow night, the lighthouse. I\'ll call you.', 'c'),
      c: {
        speaker: 'nina',
        text: 'And {first}... Nico would be proud. I think.',
        choices: [
          { text: 'Kiki says you came looking for his envelope.', next: 'k', tone: 'calm' },
          { text: 'Then help me find him.', next: 'h', tone: 'tough' },
        ],
      },
      k: line('nina', "...Kiki says a lot of things. Get some sleep. Tomorrow, the lighthouse.", null),
      h: line('nina', "I am. Tomorrow. The lighthouse.", null),
    },
  },
  c2d_call: {
    id: 'c2d_call',
    start: 'a',
    lines: {
      a: line('nina', "It's on. The lighthouse at the Point, now. Come alone, come unarmed if you're smart. I'll be there.", null),
    },
  },
  c2d_marsh: {
    id: 'c2d_marsh',
    start: 'a',
    lines: {
      a: line('marsh', 'Solmera P.D.! Hands where I can see them!', 'b'),
      b: line('marsh', "Detective Lena Marsh. You've been busy. A Vento, a mart on Route 9, a house in Palmcrest, a seaplane full of something that isn't fish.", 'c'),
      c: {
        speaker: 'marsh',
        text: 'Your friend Nina sends her regards.',
        choices: [
          { text: 'Where is my brother?', next: 'd', tone: 'tough' },
          { text: "I want a lawyer.", next: 'e', tone: 'calm' },
        ],
      },
      d: line('marsh', "Your brother is exactly where people who ask too many questions go. You're about to join him. Cuff them.", null),
      e: line('marsh', "Sure. Solmera County is full of lawyers. None of them will take your call. Cuff them.", null),
    },
  },
  // ---------------------------------------------------------------- chapter three
  c3_cell: {
    id: 'c3_cell',
    start: 'a',
    lines: {
      a: line('nico', '...{first}? No. No, no, no. You were supposed to stay away. I wrote it in the letter. I underlined it.', 'b'),
      b: {
        speaker: 'nico',
        text: 'How did they get you?',
        choices: [
          { text: 'Nina Voss.', next: 'c', tone: 'calm' },
          { text: "Hi, Nico. Missed you too.", next: 'f', tone: 'funny' },
        ],
      },
      f: line('nico', "Come here. Ugh. You smell like a police van. How did they get you? Nina?", 'c'),
      c: line('nico', "Of course. Listen, there's no trial. Marsh booked me under a fake name. I flew cargo for Halloran, the councilman, the man who wants the Flats bulldozed for an airport.", 'd'),
      d: line('nico', "I saw his ledger. Every bribe, every judge, every inspector. I photographed it, mailed the film to a paper. They grabbed me before it was printed.", 'e'),
      e: line('nico', "Here's the thing. I've had four months to plan. The laundry cart goes out through the loading bay at night. I just needed someone on the outside of this cell.", 'g'),
      g: line('nico', "The guard on the block hangs the key on his belt. The cell door doesn't lock right if you lift it. Stay out of their flashlights. I'll be right behind you.", null),
    },
  },
  c3b_talk: {
    id: 'c3b_talk',
    start: 'a',
    lines: {
      a: line('nico', "Room 6. Dez rented it under the name 'Mr. Sabre'. Dez thinks that is funny.", 'b'),
      b: line('nico', "So. Halloran's ledger is in the vault at the Bluefin bank on Main Street, in a deposit box under his campaign fund. The film never got printed: someone at the paper sold me out.", 'c'),
      c: line('nico', "If we get the ledger, we take it out of the state, to a paper he doesn't own. That needs money, a plane and a lot of luck.", 'd'),
      d: line('nico', "Money and a bank job means Augusto Ortega. He owns the clubs, and he hates Halloran more than anybody in this city.", 'e'),
      e: {
        speaker: 'nico',
        text: "Dez says you've been earning. Thank you. For coming.",
        choices: [
          { text: "You'd have done the same.", next: 'x', tone: 'calm' },
          { text: 'You owe me a tooth.', next: 'y', tone: 'funny' },
        ],
      },
      x: line('nico', "I'd like to think so. Get some rest. I'll set up Ortega.", null),
      y: line('nico', "That tooth was already loose. Get some rest. I'll set up Ortega.", null),
    },
  },
  s_school_brief: {
    id: 's_school_brief',
    start: 'a',
    lines: {
      a: line('nico', "Before we fly anything that matters, you're doing my lap. The Arrowhawk is waiting at the threshold. It's borrowed. Kind of.", 'b'),
      b: line('nico', 'Six rings, out over the field and back. Then you put it down on the numbers. Flaps help. Gear helps more.', null),
    },
  },
  s_school_done: {
    id: 's_school_done',
    start: 'a',
    lines: {
      a: line('nico', "Not bad. You bounced once. Everybody bounces once. Here, the instructor's fee, refunded.", null),
    },
  },
  // ---------------------------------------------------------------- chapter four
  c4a_brief: {
    id: 'c4a_brief',
    start: 'a',
    lines: {
      a: line('ortega', 'The famous {first}. The one who walked out of Solmera County. The guards are still writing their reports.', 'b'),
      b: line('ortega', "Halloran took my casino license and gave it to his nephew. I have been waiting four years to return the favor. Your brother tells me you can return it with interest.", 'c'),
      c: line('ortega', "The Bluefin on Main Street. I want you to look at it like a lover. The front. The alley behind. The guards' change at nine, from across the street.", 'd'),
      d: {
        speaker: 'ortega',
        text: 'Do you understand what we are doing?',
        choices: [
          { text: 'Robbing a bank.', next: 'r', tone: 'tough' },
          { text: 'Getting the ledger.', next: 'l', tone: 'calm' },
        ],
      },
      r: line('ortega', 'No, no. Robbing a bank is what stupid people do. We are correcting a bank. Go.', null),
      l: line('ortega', 'Ah, a romantic. The money is mine, the ledger is yours. Everybody goes home happy. Go.', null),
    },
  },
  c4a_done: {
    id: 'c4a_done',
    start: 'a',
    lines: {
      a: line('ortega', 'The guards change through the alley door. Cameras sweep the halls, the vault has a manual combination. Good. Very good.', 'b'),
      b: line('ortega', "Now we need a way to carry the money: a security van. I will call you.", null),
    },
  },
  c4b_call: {
    id: 'c4b_call',
    start: 'a',
    lines: {
      a: line('ortega', 'A Carrier security van is parked at the harbor yard. The crew is eating crab. Take the van, lose any interest, bring it to my warehouse near the Ice Co.', null),
    },
  },
  c4c_brief: {
    id: 'c4c_brief',
    start: 'a',
    lines: {
      a: line('ortega', 'Tonight. The van will be parked behind the bank. You go in through the alley door, alone. Quiet is everything.', 'b'),
      b: line('ortega', 'Guards walk the halls with flashlights. Cameras sweep. Stay out of the light, stay out of the beams, hide in the closets if you must.', 'c'),
      c: line('ortega', 'The security office has the keycard for the vault corridor. The vault itself is old: listen to the dial. Take the carts, the deposit box, and leave the way you came.', 'd'),
      d: line('ortega', 'When you come out, they will know. The alarm is wired to the vault door. Then you run. Bring everything here.', null),
    },
  },
  c4c_done: {
    id: 'c4c_done',
    start: 'a',
    lines: {
      a: line('ortega', 'Magnificent. Look at it. Count it later. The box, please.', 'b'),
      b: {
        speaker: 'ortega',
        text: '...The ledger.',
        choices: [
          { text: "That's mine. That was the deal.", next: 'c', tone: 'tough' },
          { text: 'Augusto. What did you do?', next: 'c', tone: 'calm' },
        ],
      },
      c: line('ortega', "Halloran called me last night. He offered me the casino license back, and the docks, in exchange for this book and for you. I'm sorry. It's a very good offer.", 'd'),
      d: line('ortega', "Nina is on her way to collect it for him. It's nothing personal. Boys?", null),
    },
  },
  c4c_after: {
    id: 'c4c_after',
    start: 'a',
    lines: {
      a: line('nico', '{first}! Are you alive? I heard the shooting from across the river!', 'b'),
      b: line('nico', "Ortega's men grabbed the ledger. They gave it to Nina Voss, she's taking it to her father's yacht. If it leaves the marina, it's gone.", null),
    },
  },
  // ---------------------------------------------------------------- chapter five
  c5a_call: {
    id: 'c5a_call',
    start: 'a',
    lines: {
      a: line('nico', "She's leaving the cold storage now, white Regent. She'll go for the marina at the Keys. Stop that car. Don't kill her. We need her talking.", null),
    },
  },
  c5a_caught: {
    id: 'c5a_caught',
    start: 'a',
    lines: {
      a: line('nina', 'Fine! FINE! Take it! You think it matters? He owns the paper, the police, the judges!', 'b'),
      b: {
        speaker: 'nina',
        text: "He doesn't own you. That's the problem with you and your brother. Nobody can buy you.",
        choices: [
          { text: 'Why did you do it, Nina?', next: 'w', tone: 'calm' },
          { text: 'Run, Nina. Far.', next: 'r', tone: 'tough' },
        ],
      },
      w: line('nina', "Because he was going to take the docks from my father. Because I'm a coward. Take the book. Fly far. Every cop in the county will be on you within the hour.", null),
      r: line('nina', "I'm already gone. So should you be. Every cop in the county will be on you within the hour.", null),
    },
  },
  c5b_call: {
    id: 'c5b_call',
    start: 'a',
    lines: {
      a: line('nico', "Every radio in the county is screaming your name. Marsh put out an order: shoot on sight. Halloran is done pretending.", 'b'),
      b: line('nico', 'Cutter Field. The Vantage is fuelled. Steal it, get airborne, head east over the water. I have a friend at the Courier in Port Tamsin who will meet us.', 'c'),
      c: line('nico', "I'm already on the apron. Don't be late, {first}. I don't want to fly this one without you.", null),
    },
  },
  c5b_end: {
    id: 'c5b_end',
    start: 'a',
    lines: {
      a: line('nico', 'Hey. Back in Solmera, huh? Me too. Dez wanted us to come back. Dez is very persuasive with a wrench.', 'b'),
      b: line('nico', "Halloran's in front of a grand jury. Marsh is in front of another one. The airport plans are in a shredder.", 'c'),
      c: line('nico', "Nobody owns this town now. Which means it's anybody's. You could buy a business or two, you know. Do some honest crime.", 'd'),
      d: {
        speaker: 'nico',
        text: "Thanks, {first}. For everything.",
        choices: [
          { text: 'No allegiance, Nico. Just family.', next: null, tone: 'calm' },
          { text: 'You still owe me a tooth.', next: null, tone: 'funny' },
        ],
      },
    },
  },
  // ---------------------------------------------------------------- side jobs
  s_export_brief: {
    id: 's_export_brief',
    start: 'a',
    lines: {
      a: line('dez', 'A buyer overseas wants three particular cars, and he wants them this week. Ship leaves Sunday.', 'b'),
      b: line('dez', 'A black Regent in Palmcrest, a green Outrider in Old Town, a gold Monarque out on the Point. One at a time. The last one has an alarm the size of a church bell.', null),
    },
  },
  s_bail_brief: {
    id: 's_bail_brief',
    start: 'a',
    lines: {
      a: line('cole', 'You again! No hard feelings, I hope. I have turned honest. Mostly. Bail bonds.', 'b'),
      b: line('cole', "Lonnie Pratt skipped court on Tuesday and he's about to drive his brown Haul out of the county. Stop his truck and I'll split the bond with you.", null),
    },
  },
  s_night_brief: {
    id: 's_night_brief',
    start: 'a',
    lines: {
      a: line('kiki', 'Night Circuit. Route 9, top to bottom, five gates. The trucks are slow and the cops are sleepy. Your car, your problem.', null),
    },
  },
  s_harbor_brief: {
    id: 's_harbor_brief',
    start: 'a',
    lines: {
      a: line('kiki', 'Harbor Sprint. Tight, wet, ugly. Six gates. If you hit a forklift, you owe the forklift an apology.', null),
    },
  },
  s_pizza_brief: {
    id: 's_pizza_brief',
    start: 'a',
    lines: {
      a: line('luigi', 'You! You have legs, you have a face, you have a license? Doesn\'t matter. My delivery boy went to the beach and never came back.', 'b'),
      b: line('luigi', 'Three pies, three addresses, one scooter. If the pizza is cold, they don\'t pay, and if they don\'t pay, you don\'t get paid. Andiamo!', null),
    },
  },
  // ---------------------------------------------------------------- expansion: prologue
  p1b_brief: {
    id: 'p1b_brief',
    start: 'a',
    lines: {
      a: line('dez', "Before you touch anything with a price tag, you learn on something nobody will cry over. Blue Hopper, right outside. Its owner owes me four hundred dollars and an apology.", 'b'),
      b: line('dez', "How it works: walk up to a parked car, hold the interact key. You'll get a lock to pick. Fast hands, steady eyes. Miss and the alarm starts screaming.", 'c'),
      c: {
        speaker: 'dez',
        text: "People watch. If somebody sees you, they call it in and you get stars. Stars mean cops. Keep your head down and pick quiet spots.",
        choices: [
          { text: 'And if the cops show up?', next: 'cops', tone: 'calm' },
          { text: "I've done this before.", next: 'before', tone: 'tough' },
        ],
      },
      cops: line('dez', "Then you drive. Get out of their sight and stay out until the stars fade. Never bring heat to my door. That's the only rule that matters here.", null),
      before: line('dez', "Sure you have. Nico said that once too, then he backed my tow truck into the harbor. Humor me.", null),
    },
  },
  p1b_drive: {
    id: 'p1b_drive',
    start: 'a',
    lines: {
      a: line('dez', 'Ha. Not bad. Now drive it. Gas, brake, and the brake again backwards if you need to reverse. The handbrake swings the back out, use it in tight corners.', 'b'),
      b: line('dez', "Loop past the mall and the Coral Motel and bring it back. Gently. A car's only worth something if it arrives.", null),
    },
  },
  p1b_done: {
    id: 'p1b_done',
    start: 'a',
    lines: {
      a: line('dez', 'All four wheels still pointing the same way. I am almost impressed.', 'b'),
      b: line('dez', "The Flats run on cars. Cars in, parts out, rent paid. Halloran's people want the whole neighborhood bulldozed for their 'Bayfront Renewal'. Every block that pays its rent is one more block they can't take.", 'c'),
      c: {
        speaker: 'dez',
        text: "That's why Nico flew for whoever paid. And that's why I need you sharp. Tomorrow, a real car.",
        choices: [
          { text: 'Halloran. I keep hearing that name.', next: 'name', tone: 'calm' },
          { text: 'Ready when you are.', next: null, tone: 'tough' },
        ],
      },
      name: line('dez', "You'll hear it a lot more. He owns the cranes, the billboards and half the council. Keep your head down and keep earning.", null),
    },
  },
  // ---------------------------------------------------------------- expansion: chapter 1
  c1a2_brief: {
    id: 'c1a2_brief',
    start: 'a',
    lines: {
      a: line('dez', "The garage was a start. But people don't tell strangers anything. They tell faces they've seen at the bar, at the motel, on the docks.", 'b'),
      b: line('dez', "Start with Rosa Quintero. She runs the tavern on the harbor. Nico drank there every Friday and never paid his tab. She'll remember him.", 'c'),
      c: line('dez', "Then the Marlin Motel out on Route 9. Pilots stay there between runs. Then the docks. Don't push. Just be seen.", null),
    },
  },
  c1a2_rosa: {
    id: 'c1a2_rosa',
    start: 'a',
    lines: {
      a: line('rosa', "If you're here about the eviction notices, I already told the last suit: this tavern has stood here since before his father was born.", 'b'),
      b: {
        speaker: 'rosa',
        text: '...You are not a suit. Oh. Oh, you have his eyes. You are looking for Nico.',
        choices: [
          { text: 'He owes you money, right?', next: 'tab', tone: 'funny' },
          { text: 'When did you see him last?', next: 'last', tone: 'calm' },
        ],
      },
      tab: line('rosa', "Three hundred and twelve dollars. I keep the tab pinned behind the bar so he has to come back. He always does. He always did.", 'last'),
      last: line('rosa', "Last time he sat right there, white as the napkins. A man in a grey suit came in, sat beside him, said one word. 'Gravel.' Nico paid his whole tab in cash and left.", 'c'),
      c: line('rosa', "Halloran's people have been buying the harbor one lease at a time. They want the waterfront empty. Ask at the Marlin, the pilots know more than I do.", null),
    },
  },
  c1a2_photo: {
    id: 'c1a2_photo',
    start: 'a',
    lines: {
      a: line('dez', "You found what on the noticeboard? Read it to me.", 'b'),
      b: {
        speaker: 'dez',
        text: "...A 'missing' poster. For Nico. With the word MISSING crossed out and DEAD written over it. In marker. Pinned with a gold Halloran Development pin.",
        choices: [
          { text: "That's a message.", next: 'c', tone: 'calm' },
          { text: "I'm going to find who pinned it.", next: 'c', tone: 'tough' },
        ],
      },
      c: line('dez', "It's a message for whoever comes asking. Which is you. Get to the docks, and watch who follows you there.", null),
    },
  },
  c1a2_done: {
    id: 'c1a2_done',
    start: 'a',
    lines: {
      a: line('dez', 'Three guys? From the motel? In matching boots? Those are company boots, the ones the Halloran site crews wear.', 'b'),
      b: line('dez', "So somebody with money wants Nico forgotten. And somebody with money now knows your face. Congratulations, you're a person of interest.", 'c'),
      c: line('dez', "Cole Brandt at the truck stop knows who moves what in this town. Go see him. And start sleeping with one eye open.", null),
    },
  },
  // ---------------------------------------------------------------- expansion: chapter 2, Gravel Point
  c2e_call: {
    id: 'c2e_call',
    start: 'a',
    lines: {
      a: line('kiki', "Hey. It's Kiki. Don't talk, listen. I'm not saying any more about Nico on a phone or in this city.", 'b'),
      b: line('kiki', 'Gravel Point. The rally park on Cinder Isle, north of Cutter Field. No road, no ferry: borrow a plane, land on Cinder Strip. There are always cars by the shack.', 'c'),
      c: line('kiki', "And {first}? Nico used to race there. Under a different name. That's all for now.", null),
    },
  },
  c2e_brief: {
    id: 'c2e_brief',
    start: 'a',
    lines: {
      a: line('kiki', "Welcome to Gravel Point. Used to be a quarry. Then a rally park. Now it's a 'future development site' if you read the signs Halloran put up.", 'b'),
      b: line('kiki', "Nico raced here every Saturday. They called him Night Owl, because he only drove after sunset and he never lost on the north hairpins.", 'c'),
      c: {
        speaker: 'kiki',
        text: "I'll tell you the rest when I know you can drive dirt. One flying lap, under a minute forty-five. Roll onto the start pad when you're ready.",
        choices: [
          { text: 'Any tips?', next: 'tips', tone: 'calm' },
          { text: 'Start the clock.', next: null, tone: 'tough' },
        ],
      },
      tips: line('kiki', "Brake before the turn, not in it. Gravel bites less than tarmac, so give it room. If you spin off, R puts you back on the stage. Don't be proud about it.", null),
    },
  },
  c2e_done: {
    id: 'c2e_done',
    start: 'a',
    lines: {
      a: line('kiki', "Okay. Okay, you're his sibling all right. Same terrible line through the hairpins. Same result.", 'b'),
      b: line('kiki', "Here's the rest. The week before he disappeared, Nico raced Rook Varela for pink slips. Rook drives for Halloran Development, paid in cash and new tyres.", 'c'),
      c: line('kiki', "Nico lost. Lost his car, the Owl. And he took it badly, because something in that car mattered more than the car. He kept saying 'the glovebox, Kiki, the glovebox'.", 'd'),
      d: line('kiki', "Rook still has the Owl. Rook races anyone with a pink slip. Get some practice in. When you're ready, come find me here.", null),
    },
  },
  c2f_brief: {
    id: 'c2f_brief',
    start: 'a',
    lines: {
      a: line('rook', "So you're the little sibling. Kiki's been talking you up. I hope you drive better than your brother loses.", 'b'),
      b: {
        speaker: 'rook',
        text: "Two laps. You, me, and two of my friends to keep it interesting. You win, the Owl is yours. I win, I take whatever you drove in on.",
        choices: [
          { text: 'Why race at all? Halloran pays you.', next: 'why', tone: 'calm' },
          { text: "Deal. Start counting your losses.", next: 'deal', tone: 'tough' },
        ],
      },
      why: line('rook', "Halloran pays me to win. And to keep an eye on who comes sniffing around here. Two jobs, one car. Get on the pad.", null),
      deal: line('rook', "Big talk for someone who learned this stage last week. Get on the pad.", null),
    },
  },
  c2f_won: {
    id: 'c2f_won',
    start: 'a',
    lines: {
      a: line('rook', "...Fine. A deal's a deal, even out here. The Owl is parked behind the pit garages. Keys are in it.", 'b'),
      b: {
        speaker: 'rook',
        text: "One thing, for free. Your brother wasn't scared of losing a race. He was scared of what he saw from the air. Halloran told me to watch for anyone who asked about his flight logs.",
        choices: [
          { text: 'Then why tell me?', next: 'why', tone: 'calm' },
          { text: "Tell Halloran I'm coming.", next: 'tell', tone: 'tough' },
        ],
      },
      why: line('rook', "Because I race for money, not for funerals. Now go, before I remember who signs my cheques.", null),
      tell: line('rook', "Tell him yourself. I'm not paid enough to deliver that message.", null),
    },
  },
  c2f_glovebox: {
    id: 'c2f_glovebox',
    start: 'a',
    lines: {
      a: line('kiki', "You got it? You got the Owl! Check the glovebox. Under the false bottom, Nico always had a false bottom.", 'b'),
      b: {
        speaker: 'kiki',
        text: "...A folded flight plan. Night runs over the bay, and a list of drop coordinates with dates. The last one is the night he vanished. And it says 'V. pickup' in his handwriting.",
        choices: [
          { text: 'V. As in Voss.', next: 'c', tone: 'calm' },
          { text: 'He was flying for them.', next: 'c', tone: 'tough' },
        ],
      },
      c: line('kiki', "Nina Voss has a seaplane, and she's been looking for a pilot. Funny timing. Go and say yes to her. Then follow the route on that plan.", 'd'),
      d: line('kiki', "The Owl's yours now, by the way. Papers and all. Park it in a garage, if you have one. Nico would hate it getting scratched.", null),
    },
  },
  // ---------------------------------------------------------------- expansion: side jobs
  s_repo_brief: {
    id: 's_repo_brief',
    start: 'a',
    lines: {
      a: line('cole', "My cousin Darnell does repossessions. Finance companies, bad debts, you know. He's short a driver and long on cars that need taking.", 'b'),
      b: line('cole', "White Lumen in a Palmcrest driveway, then a red Outrider off Route 9. Drop both at the tow yard behind my truck stop. Darnell pays by the car.", 'c'),
      c: {
        speaker: 'cole',
        text: "Is it legal? Mostly. The paperwork is legal. The way you'll be collecting is less legal.",
        choices: [
          { text: 'Mostly legal is my favorite kind.', next: null, tone: 'funny' },
          { text: 'Just tell me where.', next: null, tone: 'tough' },
        ],
      },
    },
  },
  s_repo_done: {
    id: 's_repo_done',
    start: 'a',
    lines: {
      a: line('cole', "Darnell says thanks, and that he's never seen a car arrive with that much dirt on the roof. I didn't ask.", 'b'),
      b: line('cole', "Funny thing. Both owners got loans from the same bank. Halloran's bank. Both live on blocks in the Bayfront Renewal zone. Coincidences cost extra around here.", null),
    },
  },
  s_cold_brief: {
    id: 's_cold_brief',
    start: 'a',
    lines: {
      a: line('nina', "Not every job is a secret. My family sells fish. Real fish. Three restaurants are waiting for theirs and my driver broke his wrist.", 'b'),
      b: line('nina', "Fish market, Luigi's, then the Hotel Palms kitchen. The truck keeps it cold, but only for so long. Don't stop to sightsee.", 'c'),
      c: {
        speaker: 'nina',
        text: "Why me, you're thinking? Because a business that looks legitimate needs drivers who look like they work here.",
        choices: [
          { text: 'And the boxes that are not fish?', next: 'boxes', tone: 'calm' },
          { text: 'On my way.', next: null, tone: 'tough' },
        ],
      },
      boxes: line('nina', "Today, every box is fish. Ask me again when we know each other better.", null),
    },
  },
  s_cold_done: {
    id: 's_cold_done',
    start: 'a',
    lines: {
      a: line('nina', "Three kitchens, three happy chefs, one cold truck. You'd be amazed how rare that is.", 'b'),
      b: line('nina', "My father built this business before men like Halloran decided the harbor was worth more empty. Fish keeps us honest. Mostly.", null),
    },
  },
  s_club_brief: {
    id: 's_club_brief',
    start: 'a',
    lines: {
      a: line('kiki', "Club night! Four regulars, three laps, and a pot that's mostly real money. The rest is a coupon for free tyres.", 'b'),
      b: line('kiki', "These guys aren't Rook, but they know every rut on this stage. Bump them, they'll bump back. Get on the pad when you're ready.", null),
    },
  },
  s_club_done: {
    id: 's_club_done',
    start: 'a',
    lines: {
      a: line('kiki', "Night Owl would've been proud. Actually no, he would have sulked for a week. Same thing.", 'b'),
      b: line('kiki', "The race desk is always open. Set some records. Halloran wants to pave this place over, so let's make it famous first.", null),
    },
  },
  // ---------------------------------------------------------------- ambient
  dez_idle: {
    id: 'dez_idle',
    start: 'a',
    lines: { a: line('dez', 'Busy? Me too. Come back when you want work.', null) },
  },
};
