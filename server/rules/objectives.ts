import { randomUUID } from "node:crypto";
import type { Game, Seat } from "../types";
import type { Marker } from "../types";
import { need, event } from "../game";
import { SYSTEM_DATA, GRAPH } from "./data";
import { UNIT_TYPES } from "../../shared/catalog";
import { cardById } from "../../shared/components";
import { checkVictory, discard, unitsAt, hand } from "./util";
export function markerCard(g: Game, m: Marker) {
  return cardById(
    g.digital!.cards.find((c) => c.id === m.sourceCardId)?.catalogId ??
      m.sourceCardId ??
      "",
  );
}
export function resolveImmediate(g: Game, s: Seat, p: any) {
  const r = g.rules!,
    immediate = r.immediate!;
  need(
    immediate?.actor === s &&
      Array.isArray(p.systems) &&
      new Set(p.systems).size === p.systems.length,
    "IMMEDIATE_PLACEMENT_REQUIRED",
  );
  const candidates = Object.entries(SYSTEM_DATA)
    .filter(
      ([id, data]) =>
        !r.destroyedSystems.includes(id) &&
        (immediate.title === "Raid Outposts"
          ? data.kind === "Remote"
          : g.digital!.loyalty[id] === "rebels"),
    )
    .map(([id]) => id);
  const count = immediate.title === "Raid Outposts" ? 2 : 1;
  need(
    p.systems.length === Math.min(count, candidates.length) &&
      p.systems.every((id: string) => candidates.includes(id)),
    "INVALID_TARGET_SYSTEMS",
  );
  for (const system of p.systems)
    g.markers.push({
      id: randomUUID(),
      owner: "rebels",
      sourceCardId: immediate.cardId,
      title: immediate.title,
      location: system,
      active: true,
      placedRound: g.round,
      createdEvent: g.events.length + 1,
    });
  discard(g, immediate.cardId);
  event(
    g,
    s,
    "rules:immediateResolved",
    `Размещены мишени: ${immediate.title}`,
    { systems: p.systems },
  );
  r.immediate = undefined;
}
export function removeTarget(g: Game, s: Seat, p: any) {
  const m = g.markers.find((m) => m.id === p.id && m.active && m.sourceCardId);
  need(m, "TARGET_NOT_FOUND");
  need(
    unitsAt(g, m.location, s, "ground").length &&
      !unitsAt(g, m.location, s === "empire" ? "rebels" : "empire", "ground")
        .length,
    "GROUND_CONTROL_REQUIRED",
  );
  m.active = false;
  m.closedEvent = g.events.length + 1;
  if (markerCard(g, m)?.title === "Raid Outposts") g.digital!.reputation--;
  event(g, s, "rules:targetRemoved", `Убрана мишень ${m.title}`, {
    system: m.location,
  });
  checkVictory(g);
}
export function refreshPersistentObjectives(g: Game) {
  for (const m of g.markers)
    if (
      m.active &&
      markerCard(g, m)?.title === "Show No Fear" &&
      (m.placedRound ?? -1) < g.round
    ) {
      g.digital!.reputation--;
      event(
        g,
        "rebels",
        "rules:persistentObjective",
        "Репутация за «Не выказывать страха»",
        { markerId: m.id },
      );
    }
  checkVictory(g);
}
export function removeBaseTargets(g: Game) {
  for (const m of g.markers)
    if (m.active && markerCard(g, m)?.title === "Show No Fear") {
      m.active = false;
      m.closedEvent = g.events.length + 1;
    }
}

export const AUTOMATIC_REFRESH_OBJECTIVES = [
  "The Long War",
  "Threaten the Core",
  "Defensive Position",
  "Defend the People",
  "Cut Supply Lines",
  "Heart of the Empire",
  "Popular Support",
  "Leave No One Behind",
  "Uprising",
  "Establish Outposts",
  "Inspire Sympathy",
];
export const AUTOMATIC_COMBAT_OBJECTIVES = [
  "Major Victory",
  "Crippling Blow",
  "Rebel Assault",
];
export function objectiveWindow(g: Game, s: Seat) {
  const r = g.rules!;
  return (
    s === "rebels" &&
    g.status === "active" &&
    ((g.digital!.phase === "refresh" &&
      r.refresh?.step === "objectives" &&
      !r.refresh.ready.includes(s)) ||
      r.battle?.step === "objective") &&
    !r.objectivePlayedThisCombat &&
    !r.adjudication &&
    !r.immediate &&
    !r.inspection
  );
}
export function scoreObjective(g: Game, s: Seat, p: any) {
  const r = g.rules!,
    d = g.digital!;
  need(objectiveWindow(g, s), "OBJECTIVE_WINDOW_CLOSED");
  const c = hand(g, s, p.cardId);
  need(
    c.kind === "Цель" &&
      (r.battle
        ? AUTOMATIC_COMBAT_OBJECTIVES
        : AUTOMATIC_REFRESH_OBJECTIVES
      ).includes(c.title),
    "OBJECTIVE_NOT_AUTOMATED",
  );
  const ids = Object.keys(SYSTEM_DATA),
    loyal = ids.filter((id) => d.loyalty[id] === "rebels");
  let valid = false,
    points = Number(
      cardById(c.catalogId!)?.tags.find((t) => t === "1" || t === "2") ?? 0,
    );
  switch (c.title) {
    case "Major Victory":
    case "Crippling Blow":
    case "Rebel Assault": {
      const b = r.battle!;
      const lost = b.destroyed.filter((u) => u.seat === "empire");
      valid =
        b.attacker === "rebels" &&
        (c.title === "Rebel Assault"
          ? lost.some((u) => ["destroyer", "superdestroyer"].includes(u.type))
          : lost
              .filter(
                (u) =>
                  UNIT_TYPES[u.type].theater ===
                  (c.title === "Major Victory" ? "space" : "ground"),
              )
              .reduce((n, u) => n + u.health, 0) >= 3);
      break;
    }
    case "Popular Support":
      valid = loyal.length >= 6;
      break;
    case "Uprising":
      valid = loyal.length >= 9;
      break;
    case "Leave No One Behind":
      valid = !d.leaders.some((l) => l.seat === "rebels" && r.captured[l.id]);
      break;
    case "Establish Outposts":
      valid = ids.filter((id) => unitsAt(g, id, "rebels").length).length >= 5;
      break;
    case "Defend the People":
      valid = loyal.filter((id) => unitsAt(g, id, "rebels").length).length >= 4;
      break;
    case "Defensive Position":
      valid = ids.some(
        (id) =>
          unitsAt(g, id, "rebels", "ground").filter((u) =>
            ["ion", "shield", "turret"].includes(u.type),
          ).length >= 3,
      );
      break;
    case "Threaten the Core":
      valid =
        ["coruscant", ...GRAPH.coruscant].reduce(
          (n, id) => n + unitsAt(g, id, "rebels").length,
          0,
        ) >= 5;
      break;
    case "Cut Supply Lines":
      valid =
        ids.filter(
          (id) =>
            (d.loyalty[id] === "empire" || r.subjugated.includes(id)) &&
            (r.sabotaged.includes(id) || unitsAt(g, id, "rebels").length),
        ).length >= 3;
      break;
    case "Heart of the Empire":
      valid =
        !!unitsAt(g, "coruscant", "rebels").length &&
        !unitsAt(g, "coruscant", "empire").length;
      break;
    case "Inspire Sympathy":
      valid = true;
      points = r.destroyedSystems.length;
      break;
    case "The Long War": {
      need(
        Array.isArray(p.discardIds) &&
          p.discardIds.length === 2 &&
          new Set(p.discardIds).size === 2 &&
          !p.discardIds.includes(c.id),
        "TWO_OTHER_OBJECTIVES_REQUIRED",
      );
      for (const id of p.discardIds)
        need(hand(g, s, id).kind === "Цель", "OBJECTIVE_CARD_REQUIRED");
      for (const id of p.discardIds) discard(g, id);
      valid = true;
      break;
    }
  }
  need(valid, "OBJECTIVE_CONDITION_NOT_MET");
  r.objectivePlayedThisCombat = true;
  r.scoredObjectives.push({ id: c.id, round: g.round });
  d.reputation -= points;
  if (c.title !== "Heart of the Empire") discard(g, c.id);
  event(g, s, "rules:objectiveScored", `Выполнена цель: ${c.title}`, {
    catalogId: c.catalogId,
    points,
  });
  checkVictory(g);
}
