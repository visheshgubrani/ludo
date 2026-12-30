export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type JsonObject = { readonly [key: string]: JsonValue };

export type PlayerColor = 'red' | 'green' | 'yellow' | 'blue';

export type PlayerKind = 'human' | 'cpu';

export type PacingMode = 'balanced' | 'classic';

export interface PlayerMatchStats {
  readonly rolls: number;
  readonly sixes: number;
  readonly captures: number;
  readonly timesCaptured: number;
  readonly pawnsFinished: number;
}

export interface PlayerConfig {
  readonly id: string;
  readonly name: string;
  readonly color: PlayerColor;
  readonly kind: PlayerKind;
}

export interface CreateMatchConfig {
  readonly seed: number;
  readonly players: readonly PlayerConfig[];
  readonly variantId?: string;
  readonly pacingMode?: PacingMode;
}

export interface PlayerState {
  readonly id: string;
  readonly name: string;
  readonly color: PlayerColor;
  readonly kind: PlayerKind;
}

export interface PawnState {
  readonly id: string;
  readonly playerId: string;
  readonly color: PlayerColor;
  readonly progress: number;
}

export type MatchPhase = 'awaiting_roll' | 'awaiting_move' | 'awaiting_prompt' | 'finished';

export type BonusRollReason = 'rolled_six' | 'capture' | 'pawn_finished';

export interface PendingPrompt {
  readonly id: string;
  readonly type: string;
  readonly actorPlayerId: string;
  readonly targetPlayerId: string | null;
  readonly payload: JsonObject;
}

export interface PromptResolution {
  readonly promptId: string;
  readonly actorPlayerId: string;
  readonly outcome: string;
  readonly data?: JsonObject;
}

export interface PendingTurn {
  readonly nextPlayerIndex: number;
  readonly nextPhase: 'awaiting_roll' | 'finished';
  readonly consecutiveSixes: number;
  readonly bonusRollReason: BonusRollReason | null;
}

export interface MatchState {
  readonly version: 1;
  readonly seed: number;
  readonly rngState: number;
  readonly turnCount: number;
  readonly variantId: string;
  readonly pacingMode?: PacingMode;
  readonly droughtByPlayer?: Readonly<Record<string, number>>;
  readonly statsByPlayer?: Readonly<Record<string, PlayerMatchStats>>;
  readonly phase: MatchPhase;
  readonly players: readonly PlayerState[];
  readonly pawns: readonly PawnState[];
  readonly currentPlayerIndex: number;
  readonly lastRoll: number | null;
  readonly consecutiveSixes: number;
  readonly rankings: readonly string[];
  readonly pendingPrompt: PendingPrompt | null;
  readonly pendingTurn: PendingTurn | null;
}

export interface LegalMove {
  readonly pawnId: string;
  readonly fromProgress: number;
  readonly toProgress: number;
  readonly deploysFromYard: boolean;
  readonly entersHomeColumn: boolean;
  readonly finishesPawn: boolean;
  readonly targetOuterTile: number | null;
}

export type GameEvent =
  | { readonly type: 'dice_rolled'; readonly playerId: string; readonly value: number }
  | { readonly type: 'turn_forfeited'; readonly playerId: string; readonly reason: 'triple_six' }
  | { readonly type: 'turn_skipped'; readonly playerId: string; readonly reason: 'no_legal_moves' }
  | {
      readonly type: 'pawn_moved';
      readonly playerId: string;
      readonly pawnId: string;
      readonly fromProgress: number;
      readonly toProgress: number;
    }
  | {
      readonly type: 'pawn_captured';
      readonly attackerPlayerId: string;
      readonly attackerPawnId: string;
      readonly capturedPlayerId: string;
      readonly capturedPawnId: string;
      readonly tile: number;
    }
  | {
      readonly type: 'bonus_roll_granted';
      readonly playerId: string;
      readonly reason: BonusRollReason;
    }
  | { readonly type: 'player_finished'; readonly playerId: string; readonly rank: number }
  | {
      readonly type: 'turn_changed';
      readonly previousPlayerId: string;
      readonly nextPlayerId: string;
    }
  | { readonly type: 'prompt_opened'; readonly prompt: PendingPrompt }
  | {
      readonly type: 'prompt_resolved';
      readonly promptId: string;
      readonly actorPlayerId: string;
      readonly outcome: string;
    }
  | { readonly type: 'match_finished'; readonly rankings: readonly string[] };

export type EngineErrorCode =
  | 'MATCH_FINISHED'
  | 'INVALID_PHASE'
  | 'UNKNOWN_PAWN'
  | 'ILLEGAL_MOVE'
  | 'NO_PENDING_PROMPT'
  | 'PROMPT_ID_MISMATCH'
  | 'INVALID_PROMPT_ACTOR'
  | 'INVALID_PROMPT_OUTCOME';

export type EngineResult =
  | { readonly ok: true; readonly state: MatchState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: EngineErrorCode; readonly state: MatchState };

export interface VariantRules {
  readonly id: string;
  readonly afterMove?: (state: MatchState, events: readonly GameEvent[]) => PendingPrompt | null;
  readonly validateResolution?: (prompt: PendingPrompt, resolution: PromptResolution) => boolean;
  readonly onPromptResolved?: (
    state: MatchState,
    prompt: PendingPrompt,
    resolution: PromptResolution
  ) => readonly GameEvent[];
}
