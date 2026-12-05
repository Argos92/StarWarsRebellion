import { randomInt, randomUUID } from "node:crypto";
import { need, event } from "../game";
import type { Game, Seat } from "../types";
import type { Unit } from "../digital";
import { UNIT_TYPES } from "../../shared/catalog";
import { cardById } from "../../shared/components";
import type { DeckKey, RuleState } from "./model";
import { leaderData } from "./data";
export const shuffle = <T>(values: T[]): T[] => {
  const a = [...values];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
export const drawFace = (color: "red" | "black" | "green") =>
  color === "green"
    ? [0, 0, 0, 0, 2, 2][randomInt(6)]
    : [0, 0, 1, 1, 2, 3][randomInt(6)];
export const success = (faces: number[]) =>
  faces.reduce((n, f) => n + (f === 3 ? 2 : f ? 1 : 0), 0);
export const owner = (u: Unit) => UNIT_TYPES[u.type].seat;
export const unitsAt = (
  g: Game,
  system: string,
  seat?: Seat,
  theater?: "space" | "ground",
) =>
  g.digital!.units.filter(
    (u) =>
      (u.system === system ||
        (u.system === "base" &&
          g.digital!.base === system &&
          g.digital!.baseRevealed)) &&
      (!seat || owner(u) === seat) &&
      (!theater || UNIT_TYPES[u.type].theater === theater),
  );
export const aliveLeader = (g: Game, id: string, seat?: Seat) => {
  const l = g.digital!.leaders.find(
    (l) => l.id === id && (!seat || l.seat === seat),
  );
  need(
    l && !g.rules!.captured[id] && !g.rules!.eliminatedLeaders.includes(id),
    "LEADER_UNAVAILABLE",
  );
  return l;
};
export const assigned = (r: RuleState, id: string) =>
  Object.values(r.assignments).some((a) =>
    a.some((x) => x.leaders.includes(id)),
  );
export function spawn(g: Game, type: string, system: string) {
  const t = UNIT_TYPES[type];
  need(t, "INVALID_UNIT");
  need(
    g.digital!.units.filter((u) => u.type === type).length +
      g.digital!.queue.filter((q) => q.type === type).length <
      (t.max ?? Infinity),
    "COMPONENT_LIMIT",
  );
  const u = { id: randomUUID(), type, system, damage: 0 };
  g.digital!.units.push(u);
  return u;
}
export function hand(g: Game, seat: Seat, id: string) {
  const c = g.digital!.cards.find(
    (c) => c.id === id && c.seat === seat && !c.played,
  );
  need(c, "CARD_NOT_IN_HAND");
  return c;
}
export function giveCard(g: Game, seat: Seat, id: string) {
  const def = cardById(id);
  need(def, "UNKNOWN_CARD");
  const previous = g.digital!.cards.find((c) => c.catalogId === id);
  if (previous) {
    previous.played = false;
    previous.seat = seat;
    triggerImmediate(g, previous);
    return previous;
  }
  const card = {
    id: randomUUID(),
    seat,
    catalogId: id,
    title: def.title,
    text: "Свойства указаны на оригинальном изображении карты.",
    kind: def.kind,
    played: false,
  };
  g.digital!.cards.push(card);
  triggerImmediate(g, card);
  return card;
}
export function drawCard(g: Game, key: DeckKey, seat: Seat) {
  const r = g.rules!;
  if (!r.decks[key].length && r.discards[key].length) {
    r.decks[key] = shuffle(r.discards[key]);
    r.discards[key] = [];
  }
  const id = r.decks[key].shift();
  if (!id) return;
  const card = giveCard(g, seat, id);
  return card;
}
export function discard(g: Game, id: string, key?: DeckKey) {
  const c = g.digital!.cards.find((c) => c.id === id);
  need(c, "CARD_NOT_FOUND");
  c.played = true;
  if (key && c.catalogId) g.rules!.discards[key].push(c.catalogId);
}
export function winner(g: Game, seat: Seat, reason: string) {
  g.status = "finished";
  g.result = { winner: seat, text: reason, proposer: seat, confirmed: true };
  event(g, seat, "rules:victory", reason, { winner: seat });
}
export function checkVictory(g: Game) {
  if (g.status === "finished") return;
  if (g.digital!.time >= g.digital!.reputation)
    return winner(g, "rebels", "Репутация Альянса достигла маркера времени");
  if (g.digital!.base && g.rules!.destroyedSystems.includes(g.digital!.base))
    return winner(g, "empire", "Система базы повстанцев уничтожена");
  if (g.digital!.baseRevealed && g.digital!.base && !g.rules!.battle) {
    const system = g.digital!.base;
    if (
      unitsAt(g, system, "empire", "ground").length &&
      !unitsAt(g, system, "rebels", "ground").length
    )
      winner(g, "empire", "Империя захватила базу повстанцев");
  }
}
export function control(g: Game) {
  for (const system of Object.keys(g.digital!.loyalty)) {
    if (g.rules!.destroyedSystems.includes(system)) {
      g.rules!.subjugated = g.rules!.subjugated.filter((x) => x !== system);
      continue;
    }
    const empire = unitsAt(g, system, "empire", "ground").length > 0,
      rebels = unitsAt(g, system, "rebels", "ground").length > 0;
    if (empire && !rebels && g.digital!.loyalty[system] !== "empire") {
      if (!g.rules!.subjugated.includes(system))
        g.rules!.subjugated.push(system);
    } else
      g.rules!.subjugated = g.rules!.subjugated.filter((x) => x !== system);
  }
  for (const id of Object.keys(g.rules!.captured)) {
    const l = g.digital!.leaders.find((x) => x.id === id);
    if (l?.system && !unitsAt(g, l.system, "empire").length) {
      delete g.rules!.captured[id];
      l.system = g.digital!.baseRevealed ? g.digital!.base : "base";
    }
  }
}
export function tacticValue(
  g: Game,
  seat: Seat,
  system: string,
  theater: "space" | "ground",
) {
  return Math.max(
    0,
    ...g
      .digital!.leaders.filter(
        (l) =>
          l.seat === seat &&
          l.system === system &&
          !g.rules!.captured[l.id] &&
          !g.rules!.eliminatedLeaders.includes(l.id),
      )
      .map((l) => {
        const data = leaderData(l.name);
        return theater === "space"
          ? (data?.SpaceTactic ?? 0)
          : (data?.GroundTactic ?? 0);
      }),
  );
}
export function changeLoyalty(g: Game, system: string, seat: Seat, amount = 1) {
  need(!g.rules!.destroyedSystems.includes(system), "DESTROYED_SYSTEM");
  need(system !== "coruscant" && system !== "base", "FIXED_LOYALTY");
  for (let i = 0; i < amount; i++) {
    const old = g.digital!.loyalty[system];
    g.digital!.loyalty[system] = old === seat ? seat : old ? null : seat;
  }
  control(g);
}

export function revealBase(g: Game) {
  const d = g.digital!;
  if (d.base && !d.baseRevealed) {
    d.baseRevealed = true;
    for (const u of d.units) if (u.system === "base") u.system = d.base;
    for (const l of d.leaders) if (l.system === "base") l.system = d.base;
    event(g, "rebels", "rules:baseRevealed", "База повстанцев раскрыта", {
      system: d.base,
    });
  }
}
export const nextTurn = (g: Game, s: Seat) => {
  g.turn = g.digital!.passed.includes(s)
    ? s === "empire"
      ? "rebels"
      : "empire"
    : s;
};

function triggerImmediate(
  g: Game,
  card: { id: string; catalogId?: string; title: string; kind: string },
) {
  const r = g.rules!;
  if (
    card.kind === "Цель" &&
    ["Raid Outposts", "Rebel Cell"].includes(card.title)
  ) {
    r.immediate = {
      cardId: card.id,
      catalogId: card.catalogId!,
      title: card.title,
      actor: card.title === "Raid Outposts" ? "empire" : "rebels",
    };
    event(
      g,
      "rebels",
      "rules:immediateObjective",
      `Немедленная цель: ${card.title}`,
      { catalogId: card.catalogId },
    );
  }
}
