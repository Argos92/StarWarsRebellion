import { randomUUID } from "node:crypto";
import type { Game, Seat } from "../types";
import { other } from "../types";
import { need, event } from "../game";
import { cardById } from "../../shared/components";
import { UNIT_TYPES } from "../../shared/catalog";
import { adjacent, GRAPH, tacticDeck } from "./data";
import {
  aliveLeader,
  assigned,
  checkVictory,
  control,
  drawFace,
  owner,
  spawn,
  tacticValue,
  unitsAt,
} from "./util";
import type { Battle } from "./model";
const enemies = (g: Game, s: Seat) =>
  unitsAt(g, g.rules!.battle!.system, other(s), g.rules!.battle!.theater);
const own = (g: Game, s: Seat) =>
  unitsAt(g, g.rules!.battle!.system, s, g.rules!.battle!.theater);
const fighting = (g: Game, theater: "space" | "ground") =>
  !(
    theater === "ground" &&
    g.rules!.destroyedSystems.includes(g.rules!.battle!.system)
  ) &&
  unitsAt(g, g.rules!.battle!.system, "empire", theater).length > 0 &&
  unitsAt(g, g.rules!.battle!.system, "rebels", theater).length > 0;
export const TACTIC_UNITS: Record<string, string[]> = {
  "Bombing Run": ["ywing"],
  Deployment: ["uwing"],
  "Draw Their Fire": ["frigate"],
  Escort: ["transport"],
  "Fleet Logistics": ["cruiser"],
  "Ion Blast": ["ion"],
  "Outrun Them": ["corvette"],
  "Rogue Squadron Support": ["xwing"],
  "Escape Plan": ["transport"],
  "Hold Them Back": ["trooper"],
  "Planetary Shield": ["shield"],
  "Rogue One": ["uwing"],
  "Take Cover": ["turret"],
  "Take It Down": ["vanguard"],
  "Tow Cables": ["speeder"],
  "Energy Shield": ["bunker"],
  Entrapment: ["interdictor"],
  Intercept: ["striker"],
  "Overwhelming Presence": ["superdestroyer"],
  Reinforcements: ["assault"],
  "Superlaser Blast": ["deathstar"],
  "Swarm Tactics": ["tie"],
  "Tractor Beam": ["destroyer"],
  "Air Superiority": ["striker"],
  "Armored Patrol": ["tank"],
  "Armored Position": ["bunker"],
  Bombardment: ["destroyer", "superdestroyer"],
  Overrun: ["atst"],
  "Support of the 501st": ["storm"],
  "Target the Generator": ["atat"],
};
const cancelCards = [
  "Outrun Them",
  "Air Superiority",
  "Escape Plan",
  "Entrapment",
];
export function availableTactics(g: Game, s: Seat) {
  const b = g.rules!.battle!,
    key = `${s}:${b.theater}`;
  return tacticDeck(s, b.theater).filter(
    (id) => !(g.rules!.tacticDiscard[key] ?? []).includes(id),
  );
}
export function beginBattle(
  g: Game,
  system: string,
  attacker: Seat,
  origins: string[],
) {
  const r = g.rules!;
  need(!r.battle, "BATTLE_ALREADY_OPEN");
  r.objectivePlayedThisCombat = false;
  r.battle = {
    id: randomUUID(),
    system,
    attacker,
    returnTurn: other(attacker),
    originSystems: origins,
    round: 1,
    theater: "space",
    step: "reinforce",
    responded: [],
    choices: {},
    abilities: {},
    cancelled: [],
    attackOrder: [attacker, other(attacker)],
    attackIndex: 0,
    rolls: [],
    rolled: false,
    rerollDone: false,
    pendingHits: { black: 0, red: 0, direct: 0 },
    blocks: {
      empire: { black: 0, red: 0, direct: 0 },
      rebels: { black: 0, red: 0, direct: 0 },
    },
    usedTactics: { empire: [], rebels: [] },
    retreatBlocked: [],
    deadBeforeAttack: [],
    deferred: [],
    destroyed: [],
  };
  event(g, attacker, "rules:battle", "Начался бой", { system });
}
function removeUnits(g: Game, ids: string[]) {
  const b = g.rules!.battle!;
  for (const id of ids) {
    const u = g.digital!.units.find((u) => u.id === id);
    if (u?.type === "unfinished")
      g.digital!.queue = g.digital!.queue.filter((q) => q.type !== "deathstar");
    if (u)
      b.destroyed.push({
        seat: owner(u),
        type: u.type,
        health: UNIT_TYPES[u.type].health,
      });
  }
  g.digital!.units = g.digital!.units.filter((u) => !ids.includes(u.id));
}
function endBattle(g: Game) {
  const r = g.rules!,
    b = r.battle!;
  for (const u of unitsAt(g, b.system)) u.damage = 0;
  r.history.push({
    kind: "battle",
    round: g.round,
    system: b.system,
    seat: b.attacker,
    data: { destroyed: b.destroyed },
  });
  for (const effect of b.deferred) {
    if (effect.type === "eliminate" && effect.leaderId)
      r.eliminatedLeaders.push(effect.leaderId);
  }
  const next = b.returnTurn;
  r.battle = undefined;
  g.turn = g.digital!.passed.includes(next) ? other(next) : next;
  control(g);
  checkVictory(g);
  event(g, b.attacker, "rules:battleEnded", "Бой завершён", {
    system: b.system,
  });
}
function offerBattleEnd(g: Game) {
  const b = g.rules!.battle!;
  b.step = "objective";
  b.responded = [];
  control(g);
}
function enterTheater(g: Game) {
  const b = g.rules!.battle!;
  if (!fighting(g, b.theater)) {
    if (b.theater === "space") {
      b.theater = "ground";
      return enterTheater(g);
    }
    b.step = "retreat";
    b.responded = [];
    if (!fighting(g, "space") && !fighting(g, "ground")) offerBattleEnd(g);
    return;
  }
  b.step = "tactics";
  b.responded = [];
  b.choices = {};
  b.abilities = {};
  b.cancelled = [];
  b.cancelDecision = undefined;
  b.attackOrder = [b.attacker, other(b.attacker)];
  b.attackIndex = 0;
  b.blocks = {
    empire: { black: 0, red: 0, direct: 0 },
    rebels: { black: 0, red: 0, direct: 0 },
  };
}
function finishTheater(g: Game) {
  const b = g.rules!.battle!;
  removeUnits(
    g,
    unitsAt(g, b.system, undefined, b.theater)
      .filter((u) => u.damage >= UNIT_TYPES[u.type].health)
      .map((u) => u.id),
  );
  if (b.theater === "space") {
    const imperials = unitsAt(g, b.system, "empire", "space");
    if (
      imperials.length &&
      imperials.every((u) => u.type === "unfinished") &&
      unitsAt(g, b.system, "rebels", "space").length
    )
      removeUnits(
        g,
        imperials.map((u) => u.id),
      );
  }
  if (b.theater === "ground") {
    for (const s of ["empire", "rebels"] as Seat[]) {
      const units = own(g, s);
      if (
        units.length &&
        units.every((u) => UNIT_TYPES[u.type].immobile) &&
        unitsAt(g, b.system, other(s), "ground").length
      )
        removeUnits(
          g,
          units.map((u) => u.id),
        );
    }
  }
  if (b.theater === "space") {
    b.theater = "ground";
    enterTheater(g);
  } else {
    b.step = "retreat";
    b.responded = [];
    if (!fighting(g, "space") && !fighting(g, "ground")) offerBattleEnd(g);
  }
}
export function battleActions(g: Game, s: Seat) {
  const b = g.rules!.battle!;
  if (b.step === "objective") return s === "rebels" ? ["rulesEndBattle"] : [];
  if (b.step === "reinforce")
    return b.responded.includes(s) ? [] : ["rulesBattleLeader"];
  if (b.step === "tactics") return b.choices[s] ? [] : ["rulesTactic"];
  if (b.step === "abilities") {
    const defender = other(b.attacker);
    if (
      b.cancelDecision === undefined &&
      cancelCards.includes(cardById(b.choices[defender]!)?.title ?? "")
    )
      return s === defender ? ["rulesCancelTactic"] : [];
    const actor = ([b.attacker, defender] as Seat[]).find(
      (x) => !b.abilities[x] && !b.cancelled.includes(x),
    );
    return actor === s ? ["rulesTacticAbility"] : [];
  }
  if (b.step === "attack") {
    const actor = b.attackOrder[b.attackIndex];
    return actor === s
      ? [
          b.rolled ? "rulesFinishAttack" : "rulesCombatRoll",
          ...(b.rolled &&
          !b.rerollDone &&
          tacticValue(g, s, b.system, b.theater) > 0 &&
          b.rolls.some((d) => !d.rerolled)
            ? ["rulesCombatReroll"]
            : []),
          ...(b.rolled &&
          b.rolls.some(
            (d) =>
              d.face === 3 &&
              own(g, s).some(
                (u) => u.damage > 0 && UNIT_TYPES[u.type].color === d.color,
              ),
          )
            ? ["rulesCombatHeal"]
            : []),
        ]
      : [];
  }
  if (b.step === "allocate")
    return b.attackOrder[b.attackIndex] === s ? ["rulesAssignDamage"] : [];
  if (b.step === "retreat")
    return b.responded.includes(s) ? [] : ["rulesRetreat"];
  return [];
}
const consumeTactics = (g: Game) => {
  const b = g.rules!.battle!;
  for (const s of ["empire", "rebels"] as Seat[]) {
    const id = b.choices[s]!;
    if (!b.usedTactics[s].includes(id)) b.usedTactics[s].push(id);
    const key = `${s}:${b.theater}`;
    const discarded = g.rules!.tacticDiscard[key] ?? [];
    if (tacticDeck(s, b.theater).length === discarded.length + 1)
      g.rules!.tacticDiscard[key] = [id];
    else g.rules!.tacticDiscard[key] = [...discarded, id];
  }
  removeUnits(g, b.deadBeforeAttack);
  b.deadBeforeAttack = [];
  if (!fighting(g, b.theater)) {
    finishTheater(g);
    return;
  }
  b.step = "attack";
  b.attackIndex = 0;
  b.rolled = false;
  b.rerollDone = false;
  b.rolls = [];
};
function tacticDamage(
  g: Game,
  s: Seat,
  p: any,
  amount: number,
  color?: "black" | "red",
  types?: string[],
) {
  need(Array.isArray(p.targets), "TARGETS_REQUIRED");
  const capacity = enemies(g, s)
    .filter(
      (u) =>
        (!color || UNIT_TYPES[u.type].color === color) &&
        (!types || types.includes(u.type)) &&
        !["deathstar", "unfinished"].includes(u.type),
    )
    .reduce((n, u) => n + Math.max(0, UNIT_TYPES[u.type].health - u.damage), 0);
  let total = 0;
  const seen = new Set();
  for (const t of p.targets) {
    const u = enemies(g, s).find((u) => u.id === t.id);
    need(u && !seen.has(u.id), "INVALID_TARGET");
    seen.add(u.id);
    need(Number.isInteger(t.amount) && t.amount > 0, "INVALID_DAMAGE");
    need(!color || UNIT_TYPES[u.type].color === color, "DAMAGE_COLOR_MISMATCH");
    need(!types || types.includes(u.type), "INVALID_TARGET");
    need(t.amount <= UNIT_TYPES[u.type].health - u.damage, "EXCESS_DAMAGE");
    need(!["deathstar", "unfinished"].includes(u.type), "DEATH_STAR_IMMUNE");
    total += t.amount;
    u.damage += t.amount;
  }
  need(total === Math.min(amount, capacity), "DAMAGE_AMOUNT_MISMATCH");
}
function prevent(g: Game, s: Seat, black = 0, red = 0, direct = 0) {
  const blocks = g.rules!.battle!.blocks[s];
  blocks.black += black;
  blocks.red += red;
  blocks.direct += direct;
}
function applyTactic(g: Game, s: Seat, ability: "top" | "bottom", p: any) {
  const b = g.rules!.battle!,
    card = cardById(b.choices[s]!)!;
  if (ability === "top") {
    const required = TACTIC_UNITS[card.title];
    if (required)
      need(
        unitsAt(g, b.system, s).some((u) => required.includes(u.type)),
        "TACTIC_UNIT_REQUIRED",
      );
  }
  validateTactic(g, s, card.id, ability);
  const top = ability === "top";
  switch (card.title) {
    case "Bombing Run":
    case "Take It Down":
      tacticDamage(g, s, p, top ? 2 : 1, "red");
      break;
    case "Rogue Squadron Support":
      tacticDamage(g, s, p, top ? 2 : 1, "black");
      break;
    case "Tow Cables":
      if (top)
        need(
          Array.isArray(p.targets) && p.targets.length === 1,
          "SINGLE_TARGET_REQUIRED",
        );
      tacticDamage(
        g,
        s,
        p,
        top ? 4 : 1,
        undefined,
        top ? ["atat", "atst"] : undefined,
      );
      break;
    case "Escort":
      prevent(g, s, top ? 1 : 2, top ? 1 : 0, top ? 1 : 0);
      break;
    case "Fleet Logistics":
      prevent(g, s, 0, 2);
      break;
    case "Take Cover":
    case "Armored Patrol":
      prevent(g, s, top ? 2 : 1, top ? 2 : 1);
      break;
    case "Overwhelming Presence":
      prevent(g, s, 0, 2, top ? 1 : 0);
      break;
    case "Reinforcements":
      prevent(g, s, 2);
      if (top) spawn(g, "tie", b.system);
      break;
    case "Swarm Tactics":
      if (top) {
        const ownCount = unitsAt(g, b.system, s).filter((u) =>
            ["tie", "striker"].includes(u.type),
          ).length,
          enemyCount = unitsAt(g, b.system, other(s)).filter((u) =>
            ["xwing", "ywing", "uwing"].includes(u.type),
          ).length;
        need(ownCount > enemyCount, "MORE_FIGHTERS_REQUIRED");
      }
      tacticDamage(g, s, p, top ? 2 : 1, top ? undefined : "black");
      break;
    case "Bombardment":
      if (top)
        need(
          !unitsAt(g, b.system, other(s)).some((u) => u.type === "shield"),
          "SHIELD_BLOCKS_BOMBARDMENT",
        );
      tacticDamage(g, s, p, top ? 2 : 1, top ? "black" : undefined);
      break;
    case "Overrun":
      tacticDamage(g, s, p, top ? 2 : 1);
      break;
    case "Support of the 501st":
      if (top) {
        const u = enemies(g, s).find(
          (u) => u.id === p.targetId && UNIT_TYPES[u.type].color === "black",
        );
        need(u, "BLACK_GROUND_TARGET_REQUIRED");
        b.deadBeforeAttack.push(u.id);
      } else tacticDamage(g, s, p, 1, "black");
      break;
    case "Target the Generator":
      if (top) {
        const u = enemies(g, s).find(
          (u) =>
            u.id === p.targetId && ["shield", "ion", "turret"].includes(u.type),
        );
        need(u, "STRUCTURE_REQUIRED");
        b.deadBeforeAttack.push(u.id);
      } else tacticDamage(g, s, p, 1, "red");
      break;
    case "Superlaser Blast":
      if (top) {
        const u = enemies(g, s).find(
          (u) =>
            u.id === p.targetId &&
            ["transport", "corvette", "frigate", "cruiser"].includes(u.type),
        );
        need(u, "CAPITAL_SHIP_REQUIRED");
        u.damage += Math.min(
          5,
          Math.max(0, UNIT_TYPES[u.type].health - u.damage),
        );
      } else tacticDamage(g, s, p, 1);
      break;
    default:
      need(false, "TACTIC_EFFECT_NOT_IMPLEMENTED");
  }
  event(
    g,
    s,
    "rules:tacticAbility",
    `${card.title}: ${top ? "верхнее" : "нижнее"} свойство`,
  );
}
export function combatCommand(g: Game, s: Seat, type: string, p: any) {
  const b = g.rules!.battle!;
  need(battleActions(g, s).includes(type), "ACTION_UNAVAILABLE");
  if (type === "rulesEndBattle") {
    endBattle(g);
    return;
  }
  if (type === "rulesBattleLeader") {
    if (p.leaderId) {
      need(
        !g.digital!.leaders.some(
          (l) =>
            l.seat === s &&
            l.system === b.system &&
            tacticValue(g, s, b.system, b.theater) > 0,
        ),
        "LEADER_ALREADY_PRESENT",
      );
      const l = aliveLeader(g, p.leaderId, s);
      need(!l.system && !assigned(g.rules!, l.id), "LEADER_NOT_IN_POOL");
      l.system = b.system;
    }
    b.responded.push(s);
    if (b.responded.length === 2) enterTheater(g);
  }
  if (type === "rulesTactic") {
    need(availableTactics(g, s).includes(p.cardId), "TACTIC_UNAVAILABLE");
    b.choices[s] = p.cardId;
    event(g, s, "rules:tacticSubmitted", "Тактика подтверждена");
    if (b.choices.empire && b.choices.rebels) {
      b.step = "abilities";
      event(g, s, "rules:tacticsRevealed", "Тактики раскрыты", {
        empire: b.choices.empire,
        rebels: b.choices.rebels,
      });
    }
  }
  if (type === "rulesCancelTactic") {
    need(typeof p.cancel === "boolean", "INVALID_CHOICE");
    b.cancelDecision = p.cancel;
    if (p.cancel) {
      const card = cardById(b.choices[s]!)!;
      const req = TACTIC_UNITS[card.title];
      need(
        !req || unitsAt(g, b.system, s).some((u) => req.includes(u.type)),
        "TACTIC_UNIT_REQUIRED",
      );
      if (card.title === "Escape Plan") retreatNow(g, s, p);
      b.abilities[s] = "top";
      b.cancelled.push(other(s));
      consumeTactics(g);
    }
  }
  if (type === "rulesTacticAbility") {
    need(p.ability === "top" || p.ability === "bottom", "INVALID_ABILITY");
    applyTactic(g, s, p.ability, p);
    b.abilities[s] = p.ability;
    if (
      ["empire", "rebels"].every(
        (x) => b.abilities[x as Seat] || b.cancelled.includes(x as Seat),
      )
    )
      consumeTactics(g);
  }
  if (type === "rulesCombatRoll") {
    b.rolls = [];
    for (const color of ["black", "red", "green"] as const) {
      let count = own(g, s).reduce((n, u) => n + UNIT_TYPES[u.type][color], 0);
      if (color === "red" && s === "empire" && b.theater === "space")
        count = Math.max(
          0,
          count -
            unitsAt(g, b.system, "rebels", "ground").filter(
              (u) => u.type === "ion",
            ).length *
              2,
        );
      for (let i = 0; i < Math.min(color === "green" ? 3 : 5, count); i++)
        b.rolls.push({
          id: randomUUID(),
          color,
          face: drawFace(color),
          rerolled: false,
        });
    }
    b.rolled = true;
    b.rerollDone = false;
    event(g, s, "rules:combatRoll", "Бросок атаки", {
      battleId: b.id,
      theater: b.theater,
      rolls: b.rolls,
    });
  }
  if (type === "rulesCombatReroll") {
    need(
      !b.rerollDone &&
        Array.isArray(p.dice) &&
        new Set(p.dice).size === p.dice.length &&
        p.dice.length <= tacticValue(g, s, b.system, b.theater),
      "REROLL_LIMIT",
    );
    for (const id of p.dice) {
      const die = b.rolls.find((d) => d.id === id && !d.rerolled);
      need(die, "INVALID_DIE");
      die.face = drawFace(die.color);
      die.rerolled = true;
    }
    b.rerollDone = true;
    event(g, s, "rules:reroll", "Кубики переброшены", { rolls: b.rolls });
  }
  if (type === "rulesCombatHeal") {
    const die = b.rolls.find((d) => d.id === p.dieId && d.face === 3),
      u = own(g, s).find((u) => u.id === p.unitId);
    need(
      die && u && u.damage > 0 && UNIT_TYPES[u.type].color === die.color,
      "INVALID_HEAL",
    );
    die.face = 0;
    die.rerolled = true;
    u.damage--;
    event(g, s, "rules:combatHeal", "Снят урон", { unitId: u.id });
  }
  if (type === "rulesFinishAttack") {
    b.pendingHits = { black: 0, red: 0, direct: 0 };
    for (const die of b.rolls) {
      if (die.face === 2) b.pendingHits.direct++;
      if (die.face === 1 && die.color !== "green") b.pendingHits[die.color]++;
    }
    for (const color of ["black", "red", "direct"] as const)
      b.pendingHits[color] = Math.max(
        0,
        b.pendingHits[color] - b.blocks[other(s)][color],
      );
    b.step = "allocate";
  }
  if (type === "rulesAssignDamage") {
    need(Array.isArray(p.targets), "TARGETS_REQUIRED");
    const spent = { black: 0, red: 0, direct: 0 },
      seen = new Set();
    for (const target of p.targets) {
      const u = enemies(g, s).find((u) => u.id === target.id);
      need(u && !seen.has(u.id), "INVALID_TARGET");
      seen.add(u.id);
      let total = 0;
      for (const color of ["black", "red", "direct"] as const) {
        const n = target[color] ?? 0;
        need(Number.isInteger(n) && n >= 0, "INVALID_DAMAGE");
        need(
          color === "direct" || n === 0 || color === UNIT_TYPES[u.type].color,
          "DAMAGE_COLOR_MISMATCH",
        );
        spent[color] += n;
        total += n;
      }
      need(
        total <= Math.max(0, UNIT_TYPES[u.type].health - u.damage),
        "EXCESS_DAMAGE",
      );
      need(
        !["deathstar", "unfinished"].includes(u.type) || total === 0,
        "DEATH_STAR_IMMUNE",
      );
      u.damage += total;
    }
    for (const color of ["black", "red", "direct"] as const) {
      need(spent[color] <= b.pendingHits[color], "NOT_ENOUGH_HITS");
      const compatible = enemies(g, s).some(
        (u) =>
          !["deathstar", "unfinished"].includes(u.type) &&
          u.damage < UNIT_TYPES[u.type].health &&
          (color === "direct" || UNIT_TYPES[u.type].color === color),
      );
      need(
        spent[color] === b.pendingHits[color] || !compatible,
        "UNASSIGNED_HITS",
      );
    }
    b.attackIndex++;
    b.rolled = false;
    b.rolls = [];
    b.step = "attack";
    if (b.attackIndex >= b.attackOrder.length) finishTheater(g);
  }
  if (type === "rulesRetreat") {
    if (p.system) {
      retreatNow(g, s, p);
    }
    b.responded.push(s);
    if (b.responded.length === 2) {
      if (!fighting(g, "space") && !fighting(g, "ground")) offerBattleEnd(g);
      else {
        b.round++;
        b.theater = "space";
        enterTheater(g);
      }
    }
  }
}

export function completeManualTactic(
  g: Game,
  s: Seat,
  ability: "top" | "bottom",
) {
  const b = g.rules!.battle!;
  b.abilities[s] = ability;
  if (
    ["empire", "rebels"].every(
      (x) => b.abilities[x as Seat] || b.cancelled.includes(x as Seat),
    )
  )
    consumeTactics(g);
}

export function completeExtraTactic(g: Game, s: Seat, id: string) {
  const b = g.rules!.battle!;
  if (b.usedTactics[s].includes(id)) return;
  b.usedTactics[s].push(id);
  const key = `${s}:${b.theater}`;
  need(availableTactics(g, s).includes(id), "TACTIC_UNAVAILABLE");
  const discard = g.rules!.tacticDiscard[key] ?? [];
  g.rules!.tacticDiscard[key] =
    discard.length + 1 === tacticDeck(s, b.theater).length
      ? [id]
      : [...discard, id];
}

function retreatNow(g: Game, s: Seat, p: any) {
  const b = g.rules!.battle!;
  need(p.system, "RETREAT_DESTINATION_REQUIRED");
  need(
    !(
      s === "empire" &&
      unitsAt(g, b.system, "empire").some((u) =>
        ["deathstar", "unfinished"].includes(u.type),
      )
    ) &&
      !b.retreatBlocked.includes(s) &&
      !(
        s === "rebels" &&
        unitsAt(g, b.system, "empire").some((u) => u.type === "interdictor")
      ),
    "RETREAT_BLOCKED",
  );
  need(
    adjacent(b.system, p.system) &&
      !b.originSystems.includes(p.system) &&
      !unitsAt(g, p.system, other(s)).length,
    "INVALID_RETREAT_SYSTEM",
  );
  need(
    g.digital!.leaders.some(
      (l) => l.seat === s && l.system === b.system && !g.rules!.captured[l.id],
    ),
    "RETREAT_LEADER_REQUIRED",
  );
  const preferred = GRAPH[b.system].filter(
    (id) =>
      !unitsAt(g, id, other(s)).length &&
      !b.originSystems.includes(id) &&
      (unitsAt(g, id, s).length || g.digital!.loyalty[id] === s),
  );
  need(
    !preferred.length || preferred.includes(p.system),
    "RETREAT_TO_FRIENDLY_REQUIRED",
  );
  need(
    Array.isArray(p.units) &&
      new Set(p.units).size === p.units.length &&
      p.units.length > 0,
    "INVALID_UNITS",
  );
  const selected = p.units.map((id: string) => {
    const u = unitsAt(g, b.system, s).find(
      (u) => u.id === id && !UNIT_TYPES[u.type].immobile,
    );
    need(u, "INVALID_UNIT");
    return u;
  });
  need(
    unitsAt(g, b.system, s, "space")
      .filter((u) => !UNIT_TYPES[u.type].immobile)
      .every((u) => p.units.includes(u.id)),
    "ALL_SHIPS_MUST_RETREAT",
  );
  need(
    selected.filter((u: any) => UNIT_TYPES[u.type].carry).length <=
      selected.reduce(
        (n: number, u: any) => n + UNIT_TYPES[u.type].capacity,
        0,
      ),
    "CAPACITY_EXCEEDED",
  );
  for (const u of selected) u.system = p.system;
  for (const l of g.digital!.leaders)
    if (l.seat === s && l.system === b.system && !g.rules!.captured[l.id])
      l.system = p.system;
  event(g, s, "rules:retreat", "Отступление", { system: p.system });
}

export function validateTactic(
  g: Game,
  s: Seat,
  id: string,
  ability: "top" | "bottom",
) {
  if (ability !== "top") return;
  const b = g.rules!.battle!,
    card = cardById(id);
  need(card, "TACTIC_UNAVAILABLE");
  const required = TACTIC_UNITS[card.title];
  if (required)
    need(
      unitsAt(g, b.system, s).some((u) => required.includes(u.type)),
      "TACTIC_UNIT_REQUIRED",
    );
  if (card.title === "Tow Cables")
    need(
      unitsAt(g, b.system, other(s)).some((u) =>
        ["atat", "atst"].includes(u.type),
      ),
      "WALKER_REQUIRED",
    );
  if (card.title === "Bombardment")
    need(
      !unitsAt(g, b.system, other(s)).some((u) => u.type === "shield"),
      "SHIELD_BLOCKS_BOMBARDMENT",
    );
  if (card.title === "Target the Generator")
    need(
      unitsAt(g, b.system, other(s)).some((u) =>
        ["shield", "ion", "turret"].includes(u.type),
      ),
      "STRUCTURE_REQUIRED",
    );
  if (card.title === "Superlaser Blast")
    need(
      unitsAt(g, b.system, other(s), "space").some((u) =>
        ["transport", "corvette", "frigate", "cruiser"].includes(u.type),
      ),
      "CAPITAL_SHIP_REQUIRED",
    );
}
