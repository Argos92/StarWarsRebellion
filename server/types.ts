export type Seat = "empire" | "rebels";
export const seats: Seat[] = ["empire", "rebels"];
export const other = (s: Seat): Seat => (s === "empire" ? "rebels" : "empire");
export type Event = {
  id: number;
  at: string;
  actor: Seat;
  kind: string;
  text: string;
  data?: Record<string, unknown>;
};
export type Checkpoint = {
  id: string;
  phase: string;
  text: string;
  parentId?: string;
  closed: boolean;
};
export type Choice = {
  id: string;
  title: string;
  checkpointId: string;
  author: Seat;
  resolver: Seat;
  returnTurn: Seat;
  values: Partial<Record<Seat, string>>;
  cancel: Seat[];
  status: "open" | "resolution" | "cancelled" | "resolved";
};
export type Settings = {
  edition: string;
  forces: string;
  missions: string;
  combat: string;
  preparation: string;
  approvals: Seat[];
  version: number;
};
export type Ruling = {
  id: string;
  text: string;
  source: string;
  edition: string;
  page: string;
  quote: string;
  alternative: string;
  conclusion: string;
  supersedes?: string;
  approvals: Seat[];
};
export type Marker = {
  placedRound?: number;
  owner?: Seat;
  sourceCardId?: string;
  id: string;
  title: string;
  location: string;
  active: boolean;
  createdEvent: number;
  closedEvent?: number;
};
export type Effect = {
  id: string;
  cards: string;
  phase: string;
  trigger: string;
  ability: string;
  target: string;
  timing: string;
  result: string;
  status: string;
  returnPhase: string;
  round: number;
};
export type Movement = {
  id: string;
  kind: string;
  target: string;
  reason: string;
  exception: string;
  sources: {
    system: string;
    units: string;
    cargo: string;
    leaders: string;
    checks: Record<string, string>;
    secret: boolean;
    status: string;
  }[];
  consequences: string;
  author: Seat;
};
export type Game = {
  rules?: import("./rules/model").RuleState;
  digital?: import("./digital.ts").Digital;
  id: string;
  revision: number;
  status: "waiting" | "setup" | "active" | "finished";
  joined: Seat[];
  settings: Settings;
  turn: Seat;
  round: number;
  checkpoints: Checkpoint[];
  window?: Choice;
  windows: Choice[];
  events: Event[];
  markers: Marker[];
  rulings: Ruling[];
  effects: Effect[];
  movements: Movement[];
  result?: { winner: Seat; text: string; proposer: Seat; confirmed: boolean };
  lastSeen: Partial<Record<Seat, number>>;
};
export type Command = {
  commandId: string;
  expectedRevision: number;
  type: string;
  payload: Record<string, any>;
};
