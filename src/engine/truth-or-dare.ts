import type { GameEvent, JsonObject, MatchState, PendingPrompt, VariantRules } from './types';

export const TRUTH_OR_DARE_VARIANT_ID = 'truth-or-dare';
export const TRUTH_OR_DARE_PROMPT_TYPE = 'truth_or_dare';

export const TRUTH_OR_DARE_PLAYER_OUTCOMES = ['truth_done', 'dare_done', 'skipped'] as const;
export const TRUTH_OR_DARE_OUTCOMES = [
  ...TRUTH_OR_DARE_PLAYER_OUTCOMES,
  'timed_out',
  'auto_skipped',
] as const;

export type TruthOrDarePlayerOutcome = (typeof TRUTH_OR_DARE_PLAYER_OUTCOMES)[number];
export type TruthOrDareOutcome = (typeof TRUTH_OR_DARE_OUTCOMES)[number];

export interface ChallengeCard {
  readonly id: string;
  readonly text: string;
}

export interface TruthOrDarePromptPayload {
  readonly tile: number;
  readonly attackerPawnId: string;
  readonly capturedPawnId: string;
  readonly truthId: string;
  readonly truthText: string;
  readonly dareId: string;
  readonly dareText: string;
}

export const TRUTH_DECK: readonly ChallengeCard[] = [
  { id: 'truth-01', text: 'What is the funniest text you have sent to the wrong person?' },
  { id: 'truth-02', text: 'What harmless habit do you secretly enjoy way too much?' },
  { id: 'truth-03', text: 'What is the most embarrassing song on your playlist?' },
  { id: 'truth-04', text: 'What is the worst haircut or outfit phase you went through?' },
  { id: 'truth-05', text: 'What food does everyone seem to love that you secretly dislike?' },
  { id: 'truth-06', text: 'What is the silliest reason you have ever laughed out loud?' },
  { id: 'truth-07', text: 'Who in this group would survive longest in a zombie movie?' },
  { id: 'truth-08', text: 'What is the last thing you searched on your phone?' },
  { id: 'truth-09', text: 'What is a movie everyone loves that you still have not watched?' },
  { id: 'truth-10', text: 'What is the strangest dream you remember having?' },
  { id: 'truth-11', text: 'If you had to eat one meal for a whole week, what would it be?' },
  { id: 'truth-12', text: 'What is the most impulsive purchase you have made this year?' },
  { id: 'truth-13', text: 'Which board game makes you the most competitive?' },
  { id: 'truth-14', text: 'What nickname did your family give you growing up?' },
  { id: 'truth-15', text: 'What is the weirdest snack combo you actually like?' },
  { id: 'truth-16', text: 'Have you ever pretended to understand a joke you totally missed?' },
  { id: 'truth-17', text: 'What app on your phone do you open way more than you should?' },
  { id: 'truth-18', text: 'What is the funniest autocorrect fail you remember?' },
  { id: 'truth-19', text: 'What talent do you wish you could learn overnight?' },
  { id: 'truth-20', text: 'What is the most dramatic reaction you have had to losing a game?' },
  { id: 'truth-21', text: 'Which fictional world would you move to for a month?' },
  { id: 'truth-22', text: 'What is a superstition you half-believe even though you know better?' },
  { id: 'truth-23', text: 'What song do you sing at full volume when nobody is listening?' },
  { id: 'truth-24', text: 'Who in this room is most likely to forget why they walked into a room?' },
];

export const DARE_DECK: readonly ChallengeCard[] = [
  { id: 'dare-01', text: 'Narrate your next turn like a dramatic sports commentator.' },
  { id: 'dare-02', text: 'Speak in a movie-trailer voice until your next roll.' },
  { id: 'dare-03', text: 'Give the player who captured you a genuinely epic compliment.' },
  { id: 'dare-04', text: 'Hum the tune of a famous song and let everyone guess it.' },
  { id: 'dare-05', text: 'Do your best slow-motion reaction to getting sent back to yard.' },
  { id: 'dare-06', text: 'Talk in rhymes for the next two sentences you say.' },
  { id: 'dare-07', text: 'Invent a 5-second victory chant for your color team.' },
  { id: 'dare-08', text: 'Say the alphabet backwards from G to A without pausing.' },
  { id: 'dare-09', text: 'Give a 10-second acceptance speech for losing that pawn.' },
  { id: 'dare-10', text: 'Name three things within arm’s reach that describe your mood.' },
  { id: 'dare-11', text: 'Do your best polite robot impression when saying good luck.' },
  { id: 'dare-12', text: 'Tell a one-sentence dad joke with complete seriousness.' },
  { id: 'dare-13', text: 'Whisper everything you say until your next roll.' },
  { id: 'dare-14', text: 'Pitch your pawn as the hero of an action movie in 10 seconds.' },
  { id: 'dare-15', text: 'Give every player in this match a fun superhero name.' },
  { id: 'dare-16', text: 'Count to ten in the most overly dramatic tone you can manage.' },
  { id: 'dare-17', text: 'Compliment the player with the fewest pawns out right now.' },
  { id: 'dare-18', text: 'Describe your favorite food without saying its name until guessed.' },
  { id: 'dare-19', text: 'Do your best weather-reporter forecast for the rest of the match.' },
  { id: 'dare-20', text: 'Spell your own name backwards out loud on the first try.' },
  { id: 'dare-21', text: 'Act like a news anchor announcing your pawn’s dramatic return.' },
  { id: 'dare-22', text: 'Say three nice things about the color of the pawn that got you.' },
  { id: 'dare-23', text: 'Deliver a royal decree announcing who should roll a 6 next.' },
  { id: 'dare-24', text: 'Give a dramatic soap-opera gasp and blame it on the dice.' },
];

const VALID_OUTCOMES = new Set<string>(TRUTH_OR_DARE_OUTCOMES);

function hashString(seed: number, text: string): number {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
  }
  return hash;
}

function drawCardIndex(
  deckLength: number,
  rngState: number,
  turnCount: number,
  tile: number,
  tag: string
): number {
  let mixed = (rngState ^ Math.imul(turnCount + 1, 2654435761) ^ Math.imul(tile + 1, 2246822519)) >>> 0;
  mixed = hashString(mixed, tag);
  // Avalanche finalizer so adjacent turns spread evenly across the deck.
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x7feb352d) >>> 0;
  mixed ^= mixed >>> 15;
  return (mixed >>> 0) % deckLength;
}

export function isTruthOrDareOutcome(outcome: string): outcome is TruthOrDareOutcome {
  return VALID_OUTCOMES.has(outcome);
}

export function parseTruthOrDarePayload(payload: JsonObject): TruthOrDarePromptPayload | null {
  const { tile, attackerPawnId, capturedPawnId, truthId, truthText, dareId, dareText } = payload;
  if (
    typeof tile !== 'number' ||
    !Number.isInteger(tile) ||
    typeof attackerPawnId !== 'string' ||
    typeof capturedPawnId !== 'string' ||
    typeof truthId !== 'string' ||
    typeof truthText !== 'string' ||
    typeof dareId !== 'string' ||
    typeof dareText !== 'string'
  ) {
    return null;
  }
  return { tile, attackerPawnId, capturedPawnId, truthId, truthText, dareId, dareText };
}

export const truthOrDareVariant: VariantRules = {
  id: TRUTH_OR_DARE_VARIANT_ID,
  afterMove(state: MatchState, events: readonly GameEvent[]): PendingPrompt | null {
    const humanCapture = events.find((event) => {
      if (event.type !== 'pawn_captured') {
        return false;
      }
      const victim = state.players.find((player) => player.id === event.capturedPlayerId);
      return victim?.kind === 'human';
    });

    if (!humanCapture || humanCapture.type !== 'pawn_captured') {
      return null;
    }

    const baseTag = `${humanCapture.capturedPawnId}:${humanCapture.attackerPawnId}`;
    const truthCard =
      TRUTH_DECK[drawCardIndex(TRUTH_DECK.length, state.rngState, state.turnCount, humanCapture.tile, `t:${baseTag}`)];
    const dareCard =
      DARE_DECK[drawCardIndex(DARE_DECK.length, state.rngState, state.turnCount, humanCapture.tile, `d:${baseTag}`)];

    return {
      id: `tod-${state.turnCount}-${humanCapture.tile}-${humanCapture.capturedPawnId}`,
      type: TRUTH_OR_DARE_PROMPT_TYPE,
      actorPlayerId: humanCapture.capturedPlayerId,
      targetPlayerId: humanCapture.attackerPlayerId,
      payload: {
        tile: humanCapture.tile,
        attackerPawnId: humanCapture.attackerPawnId,
        capturedPawnId: humanCapture.capturedPawnId,
        truthId: truthCard.id,
        truthText: truthCard.text,
        dareId: dareCard.id,
        dareText: dareCard.text,
      },
    };
  },
  validateResolution(_prompt, resolution) {
    return isTruthOrDareOutcome(resolution.outcome);
  },
};
