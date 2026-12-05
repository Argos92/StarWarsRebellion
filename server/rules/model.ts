import type { Seat } from "../types";
export type DeckKey =
  | "empireMission"
  | "rebelsMission"
  | "empireAction"
  | "rebelsAction"
  | "objective"
  | "project";
export type Assignment = {
  cardId: string;
  leaders: string[];
  declaration?: { skill: string; level: number; attempt: boolean };
};
export type MissionPending = {
  cardId: string;
  actor: Seat;
  system: string;
  leaders: string[];
  responded?: boolean;
  opposition: string[];
  rolls?: { actor: number[]; defender: number[]; success: boolean };
  step: "opposition" | "effect";
  payload: Record<string, unknown>;
  declaration?: { skill: string; level: number; attempt: boolean };
};
export type Battle = {
  id: string;
  system: string;
  attacker: Seat;
  returnTurn: Seat;
  round: number;
  theater: "space" | "ground";
  step:
    | "reinforce"
    | "tactics"
    | "abilities"
    | "attack"
    | "allocate"
    | "retreat"
    | "objective";
  originSystems: string[];
  cancelDecision?: boolean;
  responded: Seat[];
  choices: Partial<Record<Seat, string>>;
  abilities: Partial<Record<Seat, "top" | "bottom">>;
  cancelled: Seat[];
  attackOrder: Seat[];
  attackIndex: number;
  rolls: {
    id: string;
    color: "red" | "black" | "green";
    face: number;
    rerolled: boolean;
  }[];
  rolled: boolean;
  rerollDone: boolean;
  pendingHits: { black: number; red: number; direct: number };
  blocks: Record<Seat, { black: number; red: number; direct: number }>;
  usedTactics: Record<Seat, string[]>;
  retreatBlocked: Seat[];
  deadBeforeAttack: string[];
  deferred: { type: string; leaderId?: string }[];
  destroyed: { seat: Seat; type: string; health: number }[];
};
export type Refresh = {
  step:
    | "objectives"
    | "handLimit"
    | "immediate"
    | "recruit"
    | "production"
    | "deployment";
  ready: Seat[];
  recruitOptions: Record<Seat, string[]>;
  resources: Record<
    Seat,
    { system: string; icon: string; queue: number; used: boolean }[]
  >;
  deployments: Record<string, number>;
};
export type RuleState = {
  version: 1;
  setupDone: boolean;
  immediate?: { cardId: string; catalogId: string; title: string; actor: Seat };
  adjudication?: {
    actor: Seat;
    source: string;
    reason: string;
    resume:
      | "action"
      | "mission"
      | "tactic"
      | "objective"
      | "interrupt"
      | "marker";
    ability?: "top" | "bottom";
    operations: { kind: string; [key: string]: unknown }[];
  };
  cardChoice?: {
    seat: Seat;
    kind: "project" | "reorder" | "objective";
    cards: string[];
  };
  mobilization?: {
    count: number;
    stage?: "option" | "chooseBase";
    cards?: string[];
  };
  inspection?: {
    seat: Seat;
    kind: "deck" | "hand";
    deck?: DeckKey;
    cards: { id: string; catalogId: string; title: string }[];
    keep: number;
    discardLimit: number;
  };
  decks: Record<DeckKey, string[]>;
  discards: Record<DeckKey, string[]>;
  assignments: Record<Seat, Assignment[]>;
  subjugated: string[];
  sabotaged: string[];
  destroyedSystems: string[];
  captured: Record<string, Seat>;
  eliminatedLeaders: string[];
  mission?: MissionPending;
  battle?: Battle;
  refresh?: Refresh;
  tacticDiscard: Record<string, string[]>;
  scoredObjectives: { id: string; round: number }[];
  objectivePlayedThisCombat: boolean;
  startingImperial: string[];
  startingRebel: string[];
  setupReady: Seat[];
  history: {
    kind: string;
    round: number;
    system?: string;
    seat?: Seat;
    data?: Record<string, unknown>;
  }[];
};
