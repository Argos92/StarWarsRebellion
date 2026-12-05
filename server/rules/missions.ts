import { randomUUID } from "node:crypto";
import type { Game, Seat } from "../types";
import { other } from "../types";
import { need, event } from "../game";
import { cardById } from "../../shared/components";
import { UNIT_TYPES } from "../../shared/catalog";
import { leaderData, missionDefinition, SYSTEM_DATA } from "./data";
import {
  aliveLeader,
  assigned,
  changeLoyalty,
  checkVictory,
  discard,
  drawCard,
  drawFace,
  giveCard,
  hand,
  nextTurn,
  revealBase,
  shuffle,
  success,
  unitsAt,
  spawn,
  control,
} from "./util";
export function assignMission(g: Game, s: Seat, p: any) {
  const r = g.rules!,
    card = hand(g, s, p.cardId),
    def = missionDefinition(card.title) ?? p.declaration;
  need(
    def &&
      ["Diplomacy", "Intel", "SpecOps", "Logistics"].includes(def.skill) &&
      Number.isInteger(def.level) &&
      def.level >= 0 &&
      def.level <= 3 &&
      typeof def.attempt === "boolean",
    "MISSION_DECLARATION_REQUIRED",
  );
  need(
    Array.isArray(p.leaders) &&
      p.leaders.length >= 1 &&
      p.leaders.length <= 2 &&
      new Set(p.leaders).size === p.leaders.length,
    "ONE_OR_TWO_LEADERS",
  );
  const previous = r.assignments[s].find((a) => a.cardId === card.id);
  let skill = 0;
  for (const id of p.leaders) {
    const l = aliveLeader(g, id, s);
    need(
      !l.system && (!assigned(r, id) || previous?.leaders.includes(id)),
      "LEADER_NOT_IN_POOL",
    );
    const info = leaderData(l.name) as any;
    skill += (info?.[def.skill] ?? 0) + (info?.[`Minor${def.skill}`] ?? 0);
  }
  need(skill >= def.level, "MISSION_SKILL_REQUIRED");
  r.assignments[s] = r.assignments[s].filter((a) => a.cardId !== card.id);
  r.assignments[s].push({
    cardId: card.id,
    leaders: p.leaders,
    ...(!missionDefinition(card.title)
      ? {
          declaration: {
            skill: def.skill,
            level: def.level,
            attempt: def.attempt,
          },
        }
      : {}),
  });
}
function rollMission(
  g: Game,
  s: Seat,
  ids: string[],
  skill: string,
  bonus = 0,
) {
  let regular = bonus,
    minor = 0;
  for (const id of ids) {
    const l = aliveLeader(g, id, s),
      data = leaderData(l.name) as any;
    regular += data?.[skill] ?? 0;
    minor += data?.[`Minor${skill}`] ?? 0;
  }
  return [
    ...Array.from({ length: Math.min(5, regular) }, () => drawFace("black")),
    ...Array.from({ length: Math.min(3, minor) }, () => drawFace("green")),
  ];
}
export function revealMission(g: Game, s: Seat, p: any) {
  const r = g.rules!,
    a = r.assignments[s].find((a) => a.cardId === p.cardId);
  need(a, "MISSION_NOT_ASSIGNED");
  const c = hand(g, s, a.cardId),
    def = missionDefinition(c.title) ?? a.declaration;
  need(def, "MISSION_DECLARATION_REQUIRED");
  let target = p.system;
  need(target === "base" || SYSTEM_DATA[target], "INVALID_SYSTEM");
  need(!r.destroyedSystems.includes(target), "DESTROYED_SYSTEM");
  if (c.title === "RAPID MOBILIZATION")
    need(
      target === (g.digital!.baseRevealed ? g.digital!.base : "base"),
      "BASE_TARGET_REQUIRED",
    );
  else need(target !== "base", "MISSION_NOT_ON_BASE");
  if (
    ["BUILD ALLIANCE", "RULE BY FEAR", "TRADE NEGOTIATIONS"].includes(c.title)
  )
    need(
      SYSTEM_DATA[target]?.kind === "Populous" && target !== "coruscant",
      "POPULOUS_SYSTEM_REQUIRED",
    );
  if (["RESEARCH AND DEVELOPMENT", "SECRET WEAPONS RESEARCH"].includes(c.title))
    need(g.digital!.loyalty[target] === "empire", "IMPERIAL_LOYALTY_REQUIRED");
  if (c.title === "BASE DEFENSE")
    need(g.digital!.loyalty[target] === "rebels", "REBEL_LOYALTY_REQUIRED");
  if (c.title === "SUPPORT OF THE MON CALAMARI")
    need(target === "moncalamari", "MON_CALAMARI_REQUIRED");
  if (c.title === "WOOKIEE UPRISING")
    need(target === "kashyyyk", "KASHYYYK_REQUIRED");
  if (c.title === "COVERT OPERATION")
    need(unitsAt(g, target, "empire").length, "IMPERIAL_UNIT_REQUIRED");
  if (c.title === "DARING RESCUE")
    need(
      g.digital!.leaders.some((l) => r.captured[l.id] && l.system === target),
      "CAPTURED_LEADER_REQUIRED",
    );
  if (c.title === "RULE BY FEAR")
    need(unitsAt(g, target, "empire").length, "IMPERIAL_UNIT_REQUIRED");
  if (c.title === "GATHER INTEL")
    need(g.digital!.loyalty[target] === "rebels", "REBEL_LOYALTY_REQUIRED");
  if (c.title === "INFILTRATION")
    need(unitsAt(g, target, "empire").length, "IMPERIAL_UNIT_REQUIRED");
  if (c.title === "RESEARCH AND DEVELOPMENT")
    need(g.digital!.loyalty[target] === "empire", "IMPERIAL_LOYALTY_REQUIRED");
  if (c.title === "CAPTURE REBEL OPERATIVE") {
    const l = aliveLeader(g, p.targetLeader, "rebels");
    need(
      l.system === target && unitsAt(g, target, "empire").length,
      "CAPTURE_TARGET_REQUIRED",
    );
  }
  for (const id of a.leaders) aliveLeader(g, id, s).system = target;
  r.assignments[s] = r.assignments[s].filter((x) => x !== a);
  r.mission = {
    cardId: c.id,
    actor: s,
    system: target,
    leaders: a.leaders,
    opposition: [],
    declaration: a.declaration,
    step: def.attempt ? "opposition" : "effect",
    payload: { targetLeader: p.targetLeader, option: p.option },
  };
  event(g, s, "rules:missionRevealed", c.title, {
    system: target,
    leaders: a.leaders,
  });
  if (!def.attempt)
    r.mission.rolls = { actor: [], defender: [], success: true };
}
export function opposeMission(g: Game, s: Seat, p: any) {
  const m = g.rules!.mission!;
  need(
    m && m.step === "opposition" && s === other(m.actor),
    "NOT_YOUR_DECISION",
  );
  const c = hand(g, m.actor, m.cardId),
    def = missionDefinition(c.title) ?? m.declaration!;
  const ids = g
    .digital!.leaders.filter(
      (l) =>
        l.seat === s &&
        l.system === m.system &&
        !g.rules!.captured[l.id] &&
        !g.rules!.eliminatedLeaders.includes(l.id),
    )
    .map((l) => l.id);
  if (p.leaderId) {
    const l = aliveLeader(g, p.leaderId, s);
    need(!l.system && !assigned(g.rules!, l.id), "LEADER_NOT_IN_POOL");
    l.system = m.system;
    ids.push(l.id);
  }
  m.opposition = ids;
  const opposed = ids.some((id) => {
    const l = aliveLeader(g, id, s),
      info = leaderData(l.name) as any;
    return (info?.[def.skill] ?? 0) + (info?.[`Minor${def.skill}`] ?? 0) > 0;
  });
  const bonus =
    c.title === "BUILD ALLIANCE" && unitsAt(g, m.system, "rebels").length
      ? 2
      : 0;
  const actor = opposed
      ? rollMission(g, m.actor, m.leaders, def.skill, bonus)
      : [],
    defender = opposed ? rollMission(g, s, ids, def.skill) : [];
  m.rolls = {
    actor,
    defender,
    success: !opposed || success(actor) > success(defender),
  };
  m.step = "effect";
  event(
    g,
    s,
    "rules:missionRoll",
    m.rolls.success ? "Задание успешно" : "Задание провалено",
    { actor, defender, unopposed: !opposed },
  );
}
export function finishMission(g: Game) {
  const r = g.rules!,
    m = r.mission!,
    c = hand(g, m.actor, m.cardId),
    definition = cardById(c.catalogId!);
  if (!definition?.tags.includes("Starting"))
    discard(g, c.id, `${m.actor}Mission`);
  r.mission = undefined;
  nextTurn(g, other(m.actor));
  checkVictory(g);
}
export function missionEffect(g: Game, s: Seat, p: any) {
  const r = g.rules!,
    m = r.mission!;
  need(
    m && m.actor === s && m.step === "effect" && m.rolls,
    "NOT_YOUR_DECISION",
  );
  const c = hand(g, s, m.cardId);
  if (m.rolls.success) {
    switch (c.title) {
      case "TRADE NEGOTIATIONS":
      case "BUILD ALLIANCE":
      case "RULE BY FEAR":
        changeLoyalty(g, m.system, s);
        if (g.digital!.loyalty[g.digital!.base ?? ""] === "empire")
          revealBase(g);
        break;
      case "SECRET WEAPONS RESEARCH":
        drawCard(g, "project", s);
        drawCard(g, "project", s);
        break;
      case "DARING RESCUE": {
        const captive = g.digital!.leaders.find(
          (l) =>
            l.id === p.targetLeader &&
            r.captured[l.id] &&
            l.system === m.system,
        );
        need(captive, "CAPTURED_LEADER_REQUIRED");
        delete r.captured[captive.id];
        captive.system = g.digital!.baseRevealed ? g.digital!.base : "base";
        break;
      }
      case "BASE DEFENSE":
        for (const type of ["ion", "shield"])
          if (componentAvailable(g, type))
            spawn(g, type, g.digital!.baseRevealed ? g.digital!.base! : "base");
        break;
      case "SUPPORT OF THE MON CALAMARI":
        need(
          ["loyalty", "cruiser"].includes(p.option),
          "MISSION_OPTION_REQUIRED",
        );
        if (p.option === "loyalty") {
          changeLoyalty(g, m.system, s);
          changeLoyalty(g, m.system, s);
        } else if (componentAvailable(g, "cruiser"))
          g.digital!.queue.push({
            id: randomUUID(),
            type: "cruiser",
            seat: s,
            remaining: 3,
          });
        break;
      case "HIT AND RUN":
      case "WOOKIEE UPRISING": {
        need(
          Array.isArray(p.units) && new Set(p.units).size === p.units.length,
          "INVALID_UNITS",
        );
        const targets = p.units.map((id: string) => {
          const u = unitsAt(g, m.system, "empire").find((u) => u.id === id);
          need(
            u && !["deathstar", "unfinished"].includes(u.type),
            "INVALID_TARGET",
          );
          return u;
        });
        need(
          targets.reduce(
            (n: number, u: any) => n + UNIT_TYPES[u.type].health,
            0,
          ) <= (c.title === "HIT AND RUN" ? 2 : 4),
          "DESTRUCTION_LIMIT",
        );
        if (c.title === "WOOKIEE UPRISING") changeLoyalty(g, m.system, s);
        g.digital!.units = g.digital!.units.filter(
          (u) => !p.units.includes(u.id),
        );
        control(g);
        break;
      }
      case "COVERT OPERATION":
        r.cardChoice = {
          seat: s,
          kind: "objective",
          cards: r.decks.objective.splice(0, 2),
        };
        break;
      case "SABOTAGE": {
        if (p.destroyBunker) {
          const bunker = unitsAt(g, m.system, "empire", "ground").find(
            (u) => u.type === "bunker",
          );
          need(bunker, "BUNKER_REQUIRED");
          g.digital!.units = g.digital!.units.filter((u) => u.id !== bunker.id);
        } else {
          need(
            SYSTEM_DATA[m.system]?.kind === "Populous",
            "POPULOUS_SYSTEM_REQUIRED",
          );
          if (!r.sabotaged.includes(m.system)) r.sabotaged.push(m.system);
        }
        break;
      }
      case "INFILTRATION":
        r.cardChoice = {
          seat: s,
          kind: "reorder",
          cards: r.decks.objective.splice(0, 2),
        };
        break;
      case "RESEARCH AND DEVELOPMENT":
        if (p.removeSabotage) {
          need(r.sabotaged.includes(m.system), "NO_SABOTAGE");
          r.sabotaged = r.sabotaged.filter((x) => x !== m.system);
          drawCard(g, "project", s);
        } else
          r.cardChoice = {
            seat: s,
            kind: "project",
            cards: r.decks.project.splice(0, 2),
          };
        break;
      case "GATHER INTEL": {
        const count = Math.max(
          1,
          Math.floor(
            g.digital!.units.filter((u) => u.system === "base").length / 4,
          ),
        );
        for (let i = 0; i < count; i++) {
          const id = g.digital!.probeDeck.shift();
          if (id) g.digital!.probes.push(id);
        }
        break;
      }
      case "CAPTURE REBEL OPERATIVE": {
        const id = m.payload.targetLeader;
        need(typeof id === "string", "TARGET_REQUIRED");
        for (const prior of Object.keys(r.captured)) {
          delete r.captured[prior];
          const l = g.digital!.leaders.find((l) => l.id === prior);
          if (l) l.system = g.digital!.baseRevealed ? g.digital!.base : "base";
        }
        r.captured[id] = "empire";
        break;
      }
      case "RAPID MOBILIZATION":
        r.mobilization = { count: m.leaders.length === 2 ? 8 : 4 };
        break;
      default:
        need(false, "CARD_EFFECT_NOT_IMPLEMENTED");
    }
  }
  event(
    g,
    s,
    "rules:missionResolved",
    `${c.title}: ${m.rolls.success ? "применено" : "провал"}`,
  );
  finishMission(g);
  if (r.cardChoice && !r.cardChoice.cards.length) r.cardChoice = undefined;
}
export function chooseCard(g: Game, s: Seat, p: any) {
  const r = g.rules!,
    choice = r.cardChoice!;
  need(
    choice?.seat === s && choice.cards.includes(p.catalogId),
    "CARD_CHOICE_REQUIRED",
  );
  const others = choice.cards.filter((id) => id !== p.catalogId);
  if (choice.kind === "reorder") {
    r.decks.objective.unshift(p.catalogId);
    r.decks.objective.push(...others);
  } else {
    giveCard(g, s, p.catalogId);
    r.decks[choice.kind === "objective" ? "objective" : "project"].push(
      ...others,
    );
  }
  r.cardChoice = undefined;
  event(g, s, "rules:cardChoice", "Закрытый выбор карты завершён");
}

function componentAvailable(g: Game, type: string) {
  return (
    g.digital!.units.filter((u) => u.type === type).length +
      g.digital!.queue.filter((q) => q.type === type).length <
    (UNIT_TYPES[type].max ?? Infinity)
  );
}
