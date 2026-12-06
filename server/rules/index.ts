import {
  setupDestinations,
  setupUnitLocked,
  setupIssues,
} from "../../shared/setup-flow";
import {
  resolveImmediate,
  objectiveWindow,
  scoreObjective,
  removeTarget,
  removeBaseTargets,
} from "./objectives";
import { overflow, loseCargo } from "./cargo";
import { proposeEffects, decideEffects } from "./effects";
import { randomUUID } from "node:crypto";
import type { Game, Seat, Command } from "../types";
import { other } from "../types";
import { need, event } from "../game";
import { UNIT_TYPES, SYSTEMS } from "../../shared/catalog";
import { cardById } from "../../shared/components";
import { adjacent, leaderData, SYSTEM_DATA } from "./data";
import { prepare, validateSetup } from "./setup";
import {
  battleActions,
  beginBattle,
  combatCommand,
  availableTactics,
} from "./combat";
import {
  assignMission,
  revealMission,
  opposeMission,
  missionEffect,
  chooseCard,
} from "./missions";
import { refreshCommand, startRefresh, advanceRefreshTime } from "./refresh";
import {
  drawFace,
  drawCard,
  discard,
  giveCard,
  shuffle,
  aliveLeader,
  assigned,
  checkVictory,
  control,
  nextTurn,
  owner,
  revealBase,
  unitsAt,
} from "./util";
export { prepare };
function coreRuleActions(g: Game, s: Seat): string[] {
  const r = g.rules!,
    d = g.digital!;
  if (g.status === "finished") return [];
  if (r.adjudication)
    return r.adjudication.actor === s
      ? ["rulesCancelEffects"]
      : ["rulesDecideEffects"];
  if (g.status === "setup")
    return [
      "rulesProposeEffects",
      ...(s === "rebels" ? ["rulesBase"] : []),
      "rulesSetupMove",
      "rulesSetupConfirm",
      ...(g.settings.approvals.length === 2 ? ["rulesStart"] : []),
    ];
  if (g.status !== "active") return [];
  if (r.immediate)
    return r.immediate.actor === s ? ["rulesImmediateObjective"] : [];
  if (overflow(g, s).length) return ["rulesCargoLoss"];
  if (overflow(g, other(s)).length) return [];
  if (r.inspection)
    return r.inspection.seat === s ? ["rulesInspectFinish"] : [];
  if (r.mobilization?.stage) return s === "rebels" ? ["rulesMobilize"] : [];
  if (r.cardChoice) return r.cardChoice.seat === s ? ["rulesChooseCard"] : [];
  if (r.battle) {
    const a = battleActions(g, s);
    return [...a, "rulesProposeEffects"];
  }
  if (r.mission)
    return r.mission.step === "opposition"
      ? s === other(r.mission.actor)
        ? ["rulesOppose"]
        : []
      : s === r.mission.actor
        ? [
            "rulesMissionEffect",
            ...(r.mission.rolls?.success ? ["rulesProposeEffects"] : []),
          ]
        : [];
  if (d.phase === "assignment")
    return d.ready.includes(s)
      ? ["rulesProposeEffects"]
      : [
          "rulesProposeEffects",
          "rulesAssign",
          ...(r.assignments[s].length ? ["rulesUnassign"] : []),
          "rulesReady",
        ];
  if (d.phase === "refresh") {
    const f = r.refresh!;
    if (f.ready.includes(s)) return ["rulesProposeEffects"];
    return [
      ...["rulesProposeEffects"],
      ...(f.step === "handLimit" ? ["rulesDiscardMission"] : []),
      ...(f.step === "recruit"
        ? ["rulesRecruit"]
        : f.step === "production"
          ? [
              ...(f.resources[s].some((x) => !x.used) ? ["rulesProduce"] : []),
              "rulesRefreshNext",
            ]
          : f.step === "deployment"
            ? [
                ...(d.queue.some((q) => q.seat === s && q.remaining === 0)
                  ? ["rulesDeploy", "rulesReturnToReserve"]
                  : []),
                "rulesRefreshNext",
              ]
            : ["rulesRefreshNext"]),
    ];
  }
  if (d.phase === "command" && g.turn === s && !d.passed.includes(s))
    return [
      "rulesProposeEffects",
      "rulesActivate",
      ...(r.assignments[s].length ? ["rulesRevealMission"] : []),
      "rulesPass",
      ...(s === "rebels" && !d.baseRevealed ? ["rulesRevealBase"] : []),
    ];
  return [];
}
export function ruleActions(g: Game, s: Seat) {
  const a = coreRuleActions(g, s);
  return [
    ...new Set([
      ...a,
      ...(objectiveWindow(g, s) ? ["rulesScoreObjective"] : []),
      ...(!g.rules!.adjudication &&
      !g.rules!.inspection &&
      !g.rules!.cardChoice &&
      !g.rules!.mobilization?.stage &&
      (g.status === "active" || g.status === "setup")
        ? [
            "rulesProposeEffects",
            "rulesRollDice",
            ...(g.markers.some((m) => m.active && m.sourceCardId)
              ? ["rulesRemoveTarget"]
              : []),
          ]
        : []),
    ]),
  ];
}
export function applyRule(g: Game, s: Seat, c: Command) {
  if (c.type === "rulesPrepare") {
    prepare(g);
    g.revision++;
    return;
  }
  need(ruleActions(g, s).includes(c.type), "ACTION_UNAVAILABLE");
  const r = g.rules!,
    d = g.digital!,
    p = c.payload;
  if (c.type === "rulesScoreObjective") scoreObjective(g, s, p);
  else if (c.type === "rulesProposeEffects") proposeEffects(g, s, p);
  else if (c.type === "rulesDecideEffects") decideEffects(g, s, p);
  else if (c.type === "rulesCancelEffects") {
    r.adjudication = undefined;
    event(g, s, "rules:effectCancelled", "Предложение эффекта отозвано");
  } else if (c.type === "rulesImmediateObjective") {
    resolveImmediate(g, s, p);
    if (r.refresh?.step === "immediate") advanceRefreshTime(g);
  } else if (c.type === "rulesRemoveTarget") removeTarget(g, s, p);
  else if (c.type === "rulesCargoLoss") loseCargo(g, s, p);
  else if (c.type === "rulesRollDice") {
    const roll = (color: "red" | "black" | "green") => {
      need(
        Number.isInteger(p[color]) &&
          p[color] >= 0 &&
          p[color] <= (color === "green" ? 3 : 5),
        "INVALID_DICE",
      );
      return Array.from(
        { length: p[color] },
        () => ["·", "●", "✦", "◆"][drawFace(color)],
      );
    };
    const dice = {
      id: randomUUID(),
      seat: s,
      label:
        typeof p.label === "string" ? p.label.slice(0, 200) : "Свойство карты",
      red: roll("red"),
      black: roll("black"),
      green: roll("green"),
    };
    need(dice.red.length + dice.black.length + dice.green.length, "NO_DICE");
    d.dice.push(dice);
    if (d.dice.length > 50) d.dice.shift();
    event(g, s, "rules:dice", dice.label, { dice });
  } else if (c.type === "rulesInspectFinish") {
    const inspection = r.inspection!;
    need(
      inspection.seat === s &&
        Array.isArray(p.ids) &&
        new Set(p.ids).size === p.ids.length &&
        p.ids.every((id: string) => inspection.cards.some((c) => c.id === id)),
      "INVALID_CHOICE",
    );
    if (inspection.kind === "deck") {
      need(p.ids.length === inspection.keep, "KEEP_COUNT_REQUIRED");
      for (const id of p.ids) giveCard(g, s, id);
      r.decks[inspection.deck!].push(
        ...inspection.cards
          .filter((c) => !p.ids.includes(c.id))
          .map((c) => c.catalogId),
      );
    } else {
      need(p.ids.length <= inspection.discardLimit, "DISCARD_LIMIT");
      for (const id of p.ids) {
        const c = d.cards.find((c) => c.id === id)!;
        discard(g, id, c.kind === "Задание" ? `${c.seat}Mission` : undefined);
      }
    }
    r.inspection = undefined;
    event(g, s, "rules:inspectionFinished", "Закрытый просмотр карт завершён");
  } else if (c.type === "rulesMobilize") {
    const mobilization = r.mobilization!;
    need(s === "rebels" && mobilization.stage, "MOBILIZATION_UNAVAILABLE");
    if (mobilization.stage === "option") {
      if (p.option === "relocate") {
        mobilization.cards = d.probeDeck.splice(0, mobilization.count);
        mobilization.stage = "chooseBase";
        g.revision++;
        return;
      }
      if (p.option === "reinforce") {
        need(
          !d.baseRevealed &&
            Array.isArray(p.units) &&
            p.units.length <= 5 &&
            new Set(p.units).size === p.units.length,
          "INVALID_REINFORCEMENTS",
        );
        const selected = p.units.map((id: string) => {
          const u = d.units.find(
            (u) =>
              u.id === id &&
              owner(u) === "rebels" &&
              u.system !== "base" &&
              !UNIT_TYPES[u.type].immobile,
          );
          need(u, "INVALID_UNIT");
          return u;
        });
        need(
          new Set(selected.map((u: any) => u.system)).size <= 1,
          "ONE_SOURCE_REQUIRED",
        );
        need(
          !selected.some((u: any) =>
            d.leaders.some(
              (l) =>
                l.seat === "rebels" &&
                l.system === u.system &&
                !r.captured[l.id],
            ),
          ),
          "SOURCE_HAS_LEADER",
        );
        need(
          selected.filter((u: any) => UNIT_TYPES[u.type].carry).length <=
            selected.reduce(
              (n: number, u: any) => n + UNIT_TYPES[u.type].capacity,
              0,
            ),
          "CAPACITY_PER_SOURCE",
        );
        selected.forEach((u: any) => (u.system = "base"));
      } else need(p.option === "skip", "INVALID_OPTION");
    } else {
      need(mobilization.cards, "MOBILIZATION_UNAVAILABLE");
      if (p.system) {
        need(
          mobilization.cards.includes(p.system) &&
            d.loyalty[p.system] !== "empire" &&
            !unitsAt(g, p.system, "empire").length &&
            !r.destroyedSystems.includes(p.system),
          "BASE_UNAVAILABLE",
        );
        const old = d.base!;
        for (const u of d.units) if (u.system === "base") u.system = old;
        for (const l of d.leaders) if (l.system === "base") l.system = old;
        d.probeDeck.push(
          old,
          ...shuffle(mobilization.cards.filter((id) => id !== p.system)),
        );
        d.base = p.system;
        d.baseRevealed = false;
        removeBaseTargets(g);
      } else d.probeDeck.push(...shuffle(mobilization.cards));
    }
    r.mobilization = undefined;
    event(g, s, "rules:mobilization", "Быстрая мобилизация разрешена");
    startRefresh(g);
  } else if (r.battle) combatCommand(g, s, c.type, p);
  else if (c.type === "rulesBase") {
    need(
      s === "rebels" &&
        d.probeDeck.includes(p.system) &&
        d.loyalty[p.system] !== "empire" &&
        !unitsAt(g, p.system, "empire").length,
      "BASE_UNAVAILABLE",
    );
    d.base = p.system;
    g.settings.approvals = [];
    event(g, s, "rules:base", "Альянс выбрал тайную базу");
  } else if (c.type === "rulesSetupMove") {
    const ids = p.units ?? [p.id];
    need(
      Array.isArray(ids) &&
        ids.length > 0 &&
        ids.length <= 100 &&
        new Set(ids).size === ids.length,
      "INVALID_UNITS",
    );
    const selected = ids.map((id: string) => {
      const u = d.units.find((u) => u.id === id && owner(u) === s);
      need(u, "UNIT_NOT_FOUND");
      need(!setupUnitLocked(g, id), "FIXED_START_GROUP");
      return u;
    });
    need(setupDestinations(g, s).includes(p.system), "INVALID_START_SYSTEM");
    if (s === "rebels")
      need(
        new Set(
          d.units
            .filter((u) => owner(u) === s)
            .map((u) => (ids.includes(u.id) ? p.system : u.system))
            .filter((id) => id !== "base"),
        ).size <= 1,
        "ONE_REBEL_START_SYSTEM",
      );
    for (const u of selected) u.system = p.system;
    event(
      g,
      s,
      "rules:setupMoved",
      `Перемещены стартовые отряды: ${selected.length}`,
      {
        count: selected.length,
        ...(p.system === "base" ? {} : { system: p.system }),
      },
    );
    g.settings.approvals = [];
  } else if (c.type === "rulesSetupConfirm") {
    const issues = setupIssues(g, s);
    need(!issues.length, issues[0]?.code ?? "INVALID_SETUP");
    need(!g.settings.approvals.includes(s), "ALREADY_CONFIRMED");
    g.settings.approvals.push(s);
  } else if (c.type === "rulesStart") {
    validateSetup(g);
    g.status = "active";
    d.phase = "assignment";
    d.ready = [];
    g.turn = "rebels";
    event(g, s, "rules:start", "Партия с проверкой правил началась");
  } else if (c.type === "rulesAssign") assignMission(g, s, p);
  else if (c.type === "rulesUnassign") {
    const a = r.assignments[s].find((a) => a.cardId === p.cardId);
    need(a, "NOT_ASSIGNED");
    r.assignments[s] = r.assignments[s].filter((x) => x !== a);
  } else if (c.type === "rulesReady") {
    d.ready.push(s);
    if (d.ready.length === 2) {
      d.phase = "command";
      d.ready = [];
      g.turn = "rebels";
      event(g, s, "rules:command", "Началась фаза командования");
    }
  } else if (c.type === "rulesRevealMission") revealMission(g, s, p);
  else if (c.type === "rulesOppose") opposeMission(g, s, p);
  else if (c.type === "rulesMissionEffect") missionEffect(g, s, p);
  else if (c.type === "rulesChooseCard") chooseCard(g, s, p);
  else if (c.type === "rulesRevealBase") revealBase(g);
  else if (c.type === "rulesActivate") activate(g, s, p);
  else if (c.type === "rulesPass") {
    d.passed.push(s);
    nextTurn(g, other(s));
    event(g, s, "rules:pass", "Пас до конца фазы командования");
    if (d.passed.length === 2) {
      if (r.mobilization) {
        r.mobilization.stage = "option";
      } else startRefresh(g);
    }
  } else if (d.phase === "refresh") refreshCommand(g, s, c.type, p);
  else need(false, "UNKNOWN_COMMAND");
  g.revision++;
}
export function activate(g: Game, s: Seat, p: any) {
  const d = g.digital!,
    r = g.rules!,
    l = aliveLeader(g, p.leaderId, s),
    info = leaderData(l.name);
  need(
    info && (info.SpaceTactic > 0 || info.GroundTactic > 0),
    "TACTICS_LEADER_REQUIRED",
  );
  need(!l.system && !assigned(r, l.id), "LEADER_NOT_IN_POOL");
  const target = p.system;
  need(
    SYSTEM_DATA[target] ||
      (target === "base" && s === "rebels" && !d.baseRevealed),
    "INVALID_SYSTEM",
  );
  need(
    Array.isArray(p.units) && new Set(p.units).size === p.units.length,
    "INVALID_UNITS",
  );
  const moved = p.units.map((id: string) => {
    const u = d.units.find((u) => u.id === id && owner(u) === s);
    need(u && !UNIT_TYPES[u.type].immobile, "INVALID_UNIT");
    const from = u.system === "base" ? d.base! : u.system,
      to = target === "base" ? d.base! : target;
    need(
      u.system !== target && (from === to || adjacent(from, to)),
      "SYSTEM_NOT_ADJACENT",
    );
    need(
      !d.leaders.some(
        (x) => x.seat === s && x.system === u.system && !r.captured[x.id],
      ),
      "SOURCE_HAS_LEADER",
    );
    return u;
  });
  const sources = [...new Set<string>(moved.map((u: any) => u.system))];
  for (const source of sources) {
    const from = moved.filter((u: any) => u.system === source);
    need(
      from.filter((u: any) => UNIT_TYPES[u.type].carry).length <=
        from.reduce((n: number, u: any) => n + UNIT_TYPES[u.type].capacity, 0),
      "CAPACITY_PER_SOURCE",
    );
    const left = d.units.filter(
      (u) => u.system === source && owner(u) === s && !p.units.includes(u.id),
    );
  }
  moved.forEach((u: any) => (u.system = target));
  l.system = target;
  const base = d.base;
  if (
    s === "empire" &&
    base === target &&
    unitsAt(g, target, s, "ground").length
  )
    revealBase(g);
  control(g);
  event(g, s, "rules:activate", `${l.name}: активация`, {
    system: target,
    count: moved.length,
  });
  const conflict = (["space", "ground"] as const).some(
    (theater) =>
      unitsAt(g, target, s, theater).length &&
      unitsAt(g, target, other(s), theater).length &&
      !(theater === "ground" && r.destroyedSystems.includes(target)),
  );
  if (conflict) beginBattle(g, target, s, sources);
  else {
    nextTurn(g, other(s));
    checkVictory(g);
  }
}
export function rulesView(g: Game, s: Seat) {
  const r = structuredClone(g.rules!);
  const counts = Object.fromEntries(
    Object.entries(r.decks).map(([key, cards]) => [key, cards.length]),
  );
  for (const key of Object.keys(r.decks) as (keyof typeof r.decks)[])
    r.decks[key] = [];
  r.assignments[other(s)] = [];
  if (r.adjudication && r.adjudication.actor !== s)
    r.adjudication.operations = r.adjudication.operations.map((op) => {
      if (op.kind === "base")
        return { kind: "base", system: "Скрытый выбор Альянса" };
      const unit = g.digital!.units.find((u) => u.id === op.id),
        leader = g.digital!.leaders.find((l) => l.id === op.id),
        card = g.digital!.cards.find((c) => c.id === op.id);
      const targetName = unit
        ? unit.system === "base" && !g.digital!.baseRevealed
          ? "Закрытый отряд Альянса"
          : `${UNIT_TYPES[unit.type].name} · ${unit.system}`
        : leader
          ? `${leader.name} · ${leader.system ?? "пул"}`
          : card
            ? card.title
            : g.markers.find((m) => m.id === op.id)?.title;
      return { ...op, ...(targetName ? { targetName } : {}) };
    });
  if (r.cardChoice && r.cardChoice.seat !== s) r.cardChoice = undefined;
  if (r.mobilization && s !== "rebels")
    r.mobilization = { count: r.mobilization.count };
  if (r.inspection && r.inspection.seat !== s) r.inspection = undefined;
  if (r.refresh) {
    r.refresh.recruitOptions[other(s)] = [];
    r.refresh.resources[other(s)] = [];
  }
  if (r.battle?.step === "tactics") {
    const own = r.battle.choices[s];
    r.battle.choices = own ? { [s]: own } : {};
  }
  const adjudicated = g.rules!.adjudication;
  let sourceDefinition;
  if (adjudicated) {
    const marker = g.markers.find((m) => m.id === adjudicated.source);
    const id = marker?.sourceCardId ?? adjudicated.source;
    const card = g.digital!.cards.find((c) => c.id === id);
    sourceDefinition = cardById(card?.catalogId ?? id);
  }
  return {
    ...r,
    sourceDefinition,
    deckCounts: counts,
    submitted: g.rules!.battle
      ? {
          empire: !!g.rules!.battle.choices.empire,
          rebels: !!g.rules!.battle.choices.rebels,
        }
      : undefined,
    cargoOverflow: overflow(g, s),
    availableTactics: g.rules!.battle ? availableTactics(g, s) : [],
  };
}
