import { markerCard, removeBaseTargets } from "./objectives";
import type { Game, Seat } from "../types";
import { other } from "../types";
import { need, text, event } from "../game";
import { cardById } from "../../shared/components";
import { UNIT_TYPES } from "../../shared/catalog";
import { SYSTEM_DATA, LEADERS, tacticDeck } from "./data";
import {
  checkVictory,
  control,
  drawCard,
  discard,
  giveCard,
  hand,
  owner,
  spawn,
  unitsAt,
  revealBase,
  changeLoyalty,
} from "./util";
import { finishMission } from "./missions";
import {
  completeManualTactic,
  completeExtraTactic,
  validateTactic,
  battleActions,
} from "./combat";
import { randomUUID } from "node:crypto";
export const EFFECT_KINDS = [
  "inspect",
  "inspectHand",
  "leaderSide",
  "convert",
  "loyalty",
  "sabotage",
  "removeSabotage",
  "move",
  "spawn",
  "destroy",
  "damage",
  "capture",
  "free",
  "eliminate",
  "recruit",
  "placeLeader",
  "draw",
  "discard",
  "reputation",
  "queue",
  "destroySystem",
  "marker",
  "removeMarker",
  "base",
  "tacticCancel",
  "tacticPrevent",
  "tacticDelay",
  "blockRetreat",
] as const;
function visibleUnit(g: Game, actor: Seat, id: unknown) {
  const u = g.digital!.units.find((u) => u.id === id);
  need(
    u && (u.system !== "base" || owner(u) === actor || g.digital!.baseRevealed),
    "INVALID_EFFECT_TARGET",
  );
  return u;
}
function validSystem(g: Game, system: unknown) {
  need(
    typeof system === "string" && (system === "base" || SYSTEM_DATA[system]),
    "INVALID_SYSTEM",
  );
  return system;
}
function amount(v: unknown, max = 20) {
  need(
    Number.isInteger(v) && Number(v) >= 0 && Number(v) <= max,
    "INVALID_AMOUNT",
  );
  return Number(v);
}
export function proposeEffects(g: Game, s: Seat, p: any) {
  const r = g.rules!;
  need(!r.adjudication, "DECISION_ALREADY_OPEN");
  need(
    Array.isArray(p.operations) &&
      p.operations.length > 0 &&
      p.operations.length <= 20,
    "EFFECTS_REQUIRED",
  );
  let source: string,
    resume:
      | "action"
      | "mission"
      | "tactic"
      | "objective"
      | "interrupt"
      | "marker";
  const held = p.cardId
    ? g.digital!.cards.find(
        (c) => c.id === p.cardId && c.seat === s && !c.played,
      )
    : undefined;
  if (held && ["Действие", "Проект"].includes(held.kind)) {
    source = held.id;
    resume = "action";
  } else if (p.markerId) {
    const m = g.markers.find(
      (m) => m.id === p.markerId && m.active && m.sourceCardId,
    );
    need(m, "MARKER_NOT_FOUND");
    need(
      m.owner === s ||
        r.refresh?.step === "objectives" ||
        (unitsAt(g, m.location, s, "ground").length &&
          !unitsAt(g, m.location, other(s), "ground").length),
      "TARGET_REMOVAL_NOT_ALLOWED",
    );
    source = m.id;
    resume = "marker";
  } else if (p.catalogId && r.battle) {
    need(
      tacticDeck(s, r.battle.theater).includes(p.catalogId),
      "TACTIC_UNAVAILABLE",
    );
    source = p.catalogId;
    resume =
      r.battle.step === "abilities" &&
      r.battle.choices[s] === source &&
      battleActions(g, s).includes("rulesTacticAbility")
        ? "tactic"
        : "interrupt";
  } else if (r.mission) {
    need(
      r.mission.actor === s &&
        r.mission.step === "effect" &&
        r.mission.rolls?.success,
      "MISSION_NOT_SUCCESSFUL",
    );
    source = r.mission.cardId;
    resume = "mission";
  } else if (r.battle?.step === "abilities") {
    const b = r.battle;
    const expected = ([b.attacker, other(b.attacker)] as Seat[]).find(
      (x) => !b.abilities[x] && !b.cancelled.includes(x),
    );
    need(expected === s, "NOT_YOUR_DECISION");
    need(p.ability === "top" || p.ability === "bottom", "INVALID_ABILITY");
    source = b.choices[s]!;
    resume = "tactic";
  } else {
    const c = hand(g, s, p.cardId);
    need(
      c.kind === "Действие" || c.kind === "Проект" || c.kind === "Цель",
      "CARD_WINDOW_REQUIRED",
    );
    source = c.id;
    resume = c.kind === "Цель" ? "objective" : "action";
    if (
      resume === "objective" &&
      !["Raid Outposts", "Rebel Cell"].includes(c.title)
    ) {
      need(!r.objectivePlayedThisCombat, "ONE_OBJECTIVE_PER_WINDOW");
      need(!!r.battle || r.refresh?.step === "objectives", "OBJECTIVE_TIMING");
    }
  }
  if (resume === "tactic" || (resume === "interrupt" && r.battle)) {
    need(p.ability === "top" || p.ability === "bottom", "INVALID_ABILITY");
    validateTactic(g, s, source, p.ability);
    if (resume === "interrupt" && r.battle!.choices[s] !== source)
      need(
        !p.operations.some((op: any) => op.kind === "tacticCancel"),
        "EXTRA_TACTIC_CANNOT_CANCEL",
      );
  }
  for (const operation of p.operations) {
    need(operation && EFFECT_KINDS.includes(operation.kind), "UNKNOWN_EFFECT");
    need(JSON.stringify(operation).length < 2000, "EFFECT_TOO_LARGE");
  }
  r.adjudication = {
    actor: s,
    source,
    reason: text(p.reason, 4000),
    resume,
    ability: p.ability,
    operations: structuredClone(p.operations),
  };
  event(g, s, "rules:effectProposed", "Предложено применение свойств карты", {
    resume,
  });
}
export function applyOperation(g: Game, actor: Seat, op: any) {
  const r = g.rules!,
    d = g.digital!,
    s: Seat =
      op.seat === "empire" ? "empire" : op.seat === "rebels" ? "rebels" : actor;
  switch (op.kind) {
    case "inspect": {
      need(!r.inspection && !r.cardChoice, "CHOICE_ALREADY_OPEN");
      need(
        [
          "empireMission",
          "rebelsMission",
          "objective",
          "project",
          "empireAction",
          "rebelsAction",
        ].includes(op.deck),
        "INVALID_DECK",
      );
      const count = amount(op.amount, 60),
        keep = amount(op.keep, 60);
      need(keep <= count, "INVALID_KEEP_COUNT");
      const deck = op.deck as keyof typeof r.decks;
      const ids = r.decks[deck].splice(0, count);
      r.inspection = {
        seat: s,
        kind: "deck",
        deck,
        cards: ids.map((id) => ({
          id,
          catalogId: id,
          title: cardById(id)!.title,
        })),
        keep: Math.min(keep, ids.length),
        discardLimit: 0,
      };
      break;
    }
    case "inspectHand": {
      need(!r.inspection, "CHOICE_ALREADY_OPEN");
      const target = op.targetSeat === "empire" ? "empire" : "rebels";
      need(s !== target, "OPPONENT_REQUIRED");
      r.inspection = {
        seat: s,
        kind: "hand",
        cards: d.cards
          .filter((c) => c.seat === target && !c.played)
          .map((c) => ({
            id: c.id,
            catalogId: c.catalogId ?? "",
            title: c.title,
          })),
        keep: 0,
        discardLimit: amount(op.discardLimit ?? 0, 10),
      };
      break;
    }
    case "leaderSide": {
      const l = d.leaders.find(
        (l) => l.id === op.id && !r.eliminatedLeaders.includes(l.id),
      );
      need(l, "INVALID_LEADER");
      l.seat = s;
      delete r.captured[l.id];
      break;
    }
    case "convert": {
      const u = visibleUnit(g, actor, op.id),
        to = UNIT_TYPES[op.unitType];
      need(to && to.seat === s, "INVALID_UNIT");
      need(
        d.units.filter((u) => u.type === op.unitType).length +
          d.queue.filter((q) => q.type === op.unitType).length <
          (to.max ?? Infinity),
        "COMPONENT_LIMIT",
      );
      u.type = op.unitType;
      u.damage = 0;
      break;
    }
    case "loyalty":
      changeLoyalty(g, validSystem(g, op.system), s, amount(op.amount, 2));
      break;
    case "sabotage": {
      const system = validSystem(g, op.system);
      need(
        SYSTEM_DATA[system]?.kind === "Populous",
        "POPULOUS_SYSTEM_REQUIRED",
      );
      if (!r.sabotaged.includes(system)) r.sabotaged.push(system);
      break;
    }
    case "removeSabotage":
      r.sabotaged = r.sabotaged.filter((x) => x !== op.system);
      break;
    case "move": {
      const u = visibleUnit(g, actor, op.id),
        target = validSystem(g, op.system);
      need(target !== "base" || owner(u) === "rebels", "INVALID_SYSTEM");
      need(!r.destroyedSystems.includes(target), "DESTROYED_SYSTEM");
      u.system = target;
      break;
    }
    case "spawn": {
      need(
        UNIT_TYPES[op.unitType] && UNIT_TYPES[op.unitType].seat === s,
        "INVALID_UNIT",
      );
      const target = validSystem(g, op.system);
      need(target !== "base" || s === "rebels", "INVALID_SYSTEM");
      for (let i = 0; i < amount(op.amount, 10); i++)
        spawn(g, op.unitType, target);
      break;
    }
    case "destroy": {
      const u = visibleUnit(g, actor, op.id);
      if (r.battle && u.system === r.battle.system)
        r.battle.destroyed.push({
          seat: owner(u),
          type: u.type,
          health: UNIT_TYPES[u.type].health,
        });
      d.units = d.units.filter((x) => x.id !== u.id);
      if (u.type === "unfinished")
        d.queue = d.queue.filter((q) => q.type !== "deathstar");
      break;
    }
    case "damage": {
      const u = visibleUnit(g, actor, op.id);
      u.damage = amount(op.amount, 99);
      break;
    }
    case "capture": {
      const l = d.leaders.find(
        (x) =>
          x.id === op.id &&
          x.seat === "rebels" &&
          !r.eliminatedLeaders.includes(x.id),
      );
      need(l, "INVALID_LEADER");
      r.captured[l.id] = "empire";
      break;
    }
    case "free":
      delete r.captured[String(op.id)];
      break;
    case "eliminate": {
      need(
        d.leaders.some((l) => l.id === op.id),
        "INVALID_LEADER",
      );
      if (!r.eliminatedLeaders.includes(op.id)) r.eliminatedLeaders.push(op.id);
      delete r.captured[String(op.id)];
      break;
    }
    case "recruit": {
      need(typeof op.name === "string" && LEADERS[op.name], "INVALID_LEADER");
      const info = LEADERS[op.name];
      need(
        (info.Faction === "Imperial" ? "empire" : "rebels") === s,
        "INVALID_LEADER",
      );
      need(
        !d.leaders.some(
          (l) => l.name === op.name && !r.eliminatedLeaders.includes(l.id),
        ),
        "LEADER_ALREADY_RECRUITED",
      );
      need(
        d.leaders.filter(
          (l) => l.seat === s && !r.eliminatedLeaders.includes(l.id),
        ).length < 8,
        "LEADER_LIMIT",
      );
      d.leaders.push({
        id: randomUUID(),
        name: op.name,
        seat: s,
        system: null,
      });
      break;
    }
    case "placeLeader": {
      const l = d.leaders.find(
        (l) => l.id === op.id && !r.eliminatedLeaders.includes(l.id),
      );
      need(l, "INVALID_LEADER");
      l.system = op.system === "pool" ? null : validSystem(g, op.system);
      break;
    }
    case "draw": {
      need(
        [
          "empireMission",
          "rebelsMission",
          "empireAction",
          "rebelsAction",
          "objective",
          "project",
          "probe",
        ].includes(op.deck),
        "INVALID_DECK",
      );
      for (let i = 0; i < amount(op.amount, 10); i++) {
        if (op.deck === "probe") {
          const probe = d.probeDeck.shift();
          if (probe) d.probes.push(probe);
        } else drawCard(g, op.deck, s);
      }
      break;
    }
    case "discard": {
      const c = d.cards.find(
        (c) => c.id === op.id && c.seat === actor && !c.played,
      );
      need(c, "CARD_NOT_IN_HAND");
      discard(g, c.id, c.kind === "Задание" ? `${actor}Mission` : undefined);
      break;
    }
    case "reputation":
      d.reputation = Math.max(d.time, d.reputation - amount(op.amount, 5));
      break;
    case "queue": {
      const unit = UNIT_TYPES[op.unitType];
      need(unit && unit.seat === s, "INVALID_UNIT");
      need(
        d.units.filter((u) => u.type === op.unitType).length +
          d.queue.filter((q) => q.type === op.unitType).length +
          amount(op.amount, 10) <=
          (unit.max ?? Infinity),
        "COMPONENT_LIMIT",
      );
      const remaining = amount(op.remaining, 3);
      for (let i = 0; i < op.amount; i++)
        d.queue.push({
          id: randomUUID(),
          type: op.unitType,
          seat: s,
          remaining,
        });
      break;
    }
    case "destroySystem": {
      const target = validSystem(g, op.system);
      need(target !== "base", "INVALID_SYSTEM");
      if (!r.destroyedSystems.includes(target)) r.destroyedSystems.push(target);
      if (d.base === target) revealBase(g);
      d.units = d.units.filter(
        (u) =>
          u.system !== target ||
          UNIT_TYPES[u.type].theater !== "ground" ||
          owner(u) !== "rebels",
      );
      d.loyalty[target] = null;
      r.sabotaged = r.sabotaged.filter((x) => x !== target);
      r.subjugated = r.subjugated.filter((x) => x !== target);
      for (const m of g.markers)
        if (m.active && m.location === target) {
          m.active = false;
          m.closedEvent = g.events.length + 1;
          if (markerCard(g, m)?.title === "Raid Outposts") d.reputation--;
        }
      break;
    }
    case "marker":
      g.markers.push({
        id: randomUUID(),
        title: text(op.title, 200),
        location: validSystem(g, op.system),
        active: true,
        placedRound: g.round,
        owner: actor,
        sourceCardId: g.rules!.adjudication?.source,
        createdEvent: g.events.length + 1,
      });
      break;
    case "removeMarker": {
      const m = g.markers.find((m) => m.id === op.id && m.active);
      need(m, "MARKER_NOT_FOUND");
      m.active = false;
      m.closedEvent = g.events.length + 1;
      break;
    }
    case "base": {
      need(actor === "rebels", "FORBIDDEN");
      const target = validSystem(g, op.system);
      need(
        target !== "base" &&
          d.loyalty[target] !== "empire" &&
          !unitsAt(g, target, "empire").length &&
          !r.destroyedSystems.includes(target),
        "BASE_UNAVAILABLE",
      );
      const old = d.base;
      for (const u of d.units) if (u.system === "base") u.system = old!;
      for (const l of d.leaders) if (l.system === "base") l.system = old;
      d.base = target;
      d.baseRevealed = false;
      removeBaseTargets(g);
      break;
    }
    case "tacticCancel":
      need(r.battle, "NO_BATTLE");
      r.battle.cancelled.push(other(actor));
      break;
    case "tacticPrevent":
      need(
        r.battle && ["black", "red", "direct"].includes(op.color),
        "NO_BATTLE",
      );
      r.battle.blocks[s][op.color as "black" | "red" | "direct"] += amount(
        op.amount,
        5,
      );
      break;
    case "tacticDelay":
      need(r.battle, "NO_BATTLE");
      r.battle.attackOrder = [other(s), s];
      break;
    case "blockRetreat":
      need(r.battle, "NO_BATTLE");
      if (!r.battle.retreatBlocked.includes(s)) r.battle.retreatBlocked.push(s);
      break;
    default:
      need(false, "UNKNOWN_EFFECT");
  }
}
export function decideEffects(g: Game, s: Seat, p: any) {
  const a = g.rules!.adjudication!;
  need(
    a && s !== a.actor && typeof p.approve === "boolean",
    "NOT_YOUR_DECISION",
  );
  if (!p.approve) {
    g.rules!.adjudication = undefined;
    event(g, s, "rules:effectRejected", "Применение эффекта отклонено");
    return;
  }
  for (const op of a.operations) applyOperation(g, a.actor, op);
  if (a.resume === "mission") finishMission(g);
  else if (a.resume === "tactic") completeManualTactic(g, a.actor, a.ability!);
  else if (a.resume === "interrupt") {
    if (g.rules!.battle?.choices[a.actor] !== a.source)
      completeExtraTactic(g, a.actor, a.source);
  } else if (a.resume === "marker") {
    g.rules!.objectivePlayedThisCombat = true;
  } else {
    const c = hand(g, a.actor, a.source);
    discard(g, c.id, c.kind === "Проект" ? "project" : undefined);
    if (a.resume === "objective") {
      if (!["Raid Outposts", "Rebel Cell"].includes(c.title))
        g.rules!.objectivePlayedThisCombat = true;
      const def = cardById(c.catalogId!);
      const points = Number(def?.tags.find((t) => t === "1" || t === "2") ?? 0);
      if (points > 0) g.digital!.reputation -= points;
      g.rules!.scoredObjectives.push({ id: c.id, round: g.round });
    }
  }
  g.rules!.adjudication = undefined;
  control(g);
  if (
    g.digital!.base &&
    !g.digital!.baseRevealed &&
    (g.digital!.loyalty[g.digital!.base] === "empire" ||
      unitsAt(g, g.digital!.base, "empire", "ground").length)
  )
    revealBase(g);
  event(g, s, "rules:effectApproved", "Эффект карты подтверждён и применён", {
    reason: a.reason,
    source: a.resume === "tactic" ? a.source : handTitle(g, a.source),
  });
  checkVictory(g);
}
function handTitle(g: Game, id: string) {
  return g.digital!.cards.find((c) => c.id === id)?.title ?? "Карта";
}
