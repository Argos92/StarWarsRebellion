import { refreshPersistentObjectives } from "./objectives";
import { randomUUID } from "node:crypto";
import type { Game, Seat } from "../types";
import { need, event } from "../game";
import { CARD_CATALOG, cardById } from "../../shared/components";
import { UNIT_TYPES } from "../../shared/catalog";
import { LEADERS, SYSTEM_DATA, RULE_DATA } from "./data";
import { checkVictory, discard, drawCard, giveCard } from "./util";
import { owner, shuffle, spawn, unitsAt } from "./util";
function advanceQueues(g: Game) {
  const d = g.digital!;
  d.queue.forEach((q) => (q.remaining = Math.max(0, q.remaining - 1)));
  const ready = d.queue.find(
    (q) => q.type === "deathstar" && q.remaining === 0,
  );
  const construction = d.units.find((u) => u.type === "unfinished");
  if (ready && construction) {
    d.queue = d.queue.filter((q) => q.id !== ready.id);
    d.units = d.units.filter((u) => u.id !== construction.id);
    spawn(g, "deathstar", construction.system);
    event(g, "empire", "rules:deathStarComplete", "Звезда Смерти достроена", {
      system: construction.system,
    });
  }
}
export function startRefresh(g: Game) {
  refreshPersistentObjectives(g);
  if (g.status === "finished") return;
  g.digital!.phase = "refresh";
  g.digital!.ready = [];
  g.rules!.objectivePlayedThisCombat = false;
  g.rules!.refresh = {
    step: "objectives",
    ready: [],
    recruitOptions: { empire: [], rebels: [] },
    resources: { empire: [], rebels: [] },
    deployments: {},
  };
  event(g, "rebels", "rules:refresh", "Начало фазы обновления: окно целей");
}
export function productionResources(g: Game, s: Seat) {
  const r = g.rules!,
    d = g.digital!,
    slots: { system: string; icon: string; queue: number; used: boolean }[] =
      [];
  for (const [id, data] of Object.entries(SYSTEM_DATA)) {
    if (
      (d.loyalty[id] !== s && !(s === "empire" && r.subjugated.includes(id))) ||
      r.sabotaged.includes(id) ||
      r.destroyedSystems.includes(id) ||
      unitsAt(g, id, s === "empire" ? "rebels" : "empire").length
    )
      continue;
    const icons =
      r.subjugated.includes(id) && d.loyalty[id] !== "empire"
        ? data.build.icons.slice(0, 1)
        : data.build.icons;
    for (const icon of icons)
      slots.push({ system: id, icon, queue: data.build.queue, used: false });
  }
  if (
    s === "rebels" &&
    d.base &&
    d.loyalty[d.base] !== "empire" &&
    !unitsAt(g, d.base, "empire").length
  )
    for (const icon of ["BT", "OT"])
      slots.push({ system: "base", icon, queue: 1, used: false });
  return slots;
}
function afterRecruit(g: Game) {
  const r = g.rules!,
    f = r.refresh!;
  if (g.digital!.time % 2 === 0) {
    f.step = "production";
    for (const s of ["empire", "rebels"] as Seat[])
      f.resources[s] = productionResources(g, s);
  } else {
    f.step = "deployment";
    advanceQueues(g);
  }
  f.ready = [];
}
export function recruitment(g: Game, s: Seat, p: any) {
  const r = g.rules!,
    f = r.refresh!;
  need(f.step === "recruit" && !f.ready.includes(s), "ACTION_UNAVAILABLE");
  need(f.recruitOptions[s].includes(p.catalogId), "RECRUIT_NOT_OFFERED");
  const c = cardById(p.catalogId)!;
  const names =
    (RULE_DATA.recruitment as Record<string, string[]>)[c.title] ?? [];
  let name =
    p.leaderName ||
    names.find((name) => !g.digital!.leaders.some((l) => l.name === name)) ||
    names[0];
  need(names.includes(name), "RECRUIT_NOT_ON_CARD");
  need(name && LEADERS[name], "RECRUIT_DATA_MISSING");
  const exists = g.digital!.leaders.some((l) => l.name === name);
  if (
    !exists &&
    g.digital!.leaders.filter(
      (l) => l.seat === s && !r.eliminatedLeaders.includes(l.id),
    ).length >= 8
  ) {
    const retire = g.digital!.leaders.find(
      (l) => l.id === p.retireLeader && l.seat === s && !r.captured[l.id],
    );
    need(retire, "RETIRE_LEADER_REQUIRED");
    r.eliminatedLeaders.push(retire.id);
  }
  if (!exists)
    g.digital!.leaders.push({ id: randomUUID(), name, seat: s, system: null });
  giveCard(g, s, c.id);
  r.decks[`${s}Action`].push(
    ...f.recruitOptions[s].filter((id) => id !== c.id),
  );
  f.recruitOptions[s] = [];
  f.ready.push(s);
  event(g, s, "rules:recruit", `Завербован командир: ${name}`);
  if (f.ready.length === 2) afterRecruit(g);
}
export function deploymentAllowed(
  g: Game,
  s: Seat,
  system: string,
  type: string,
) {
  const r = g.rules!,
    d = g.digital!,
    f = r.refresh!;
  if (
    (f.deployments[system === "base" && d.baseRevealed ? d.base! : system] ??
      0) >= 2 ||
    r.sabotaged.includes(system) ||
    r.destroyedSystems.includes(system)
  )
    return false;
  if (system === "base")
    return (
      s === "rebels" &&
      !d.baseRevealed &&
      !!d.base &&
      !unitsAt(g, d.base, "empire").length &&
      d.loyalty[d.base] !== "empire"
    );
  if (unitsAt(g, system, s === "empire" ? "rebels" : "empire").length)
    return false;
  if (
    d.loyalty[system] === s ||
    (s === "empire" && r.subjugated.includes(system))
  )
    return true;
  if (s === "empire") {
    if (type === "bunker" && unitsAt(g, system, s, "ground").length)
      return true;
    return unitsAt(g, system, s, "ground").some(
      (u) => u.type === "bunker" && (u as any).deployedRound !== g.round,
    );
  }
  return false;
}
export function refreshCommand(g: Game, s: Seat, type: string, p: any) {
  const r = g.rules!,
    f = r.refresh!,
    d = g.digital!;
  if (type === "rulesDiscardMission") {
    const c = d.cards.find(
      (c) =>
        c.id === p.cardId &&
        c.seat === s &&
        !c.played &&
        c.kind === "Задание" &&
        !cardById(c.catalogId!)?.tags.includes("Starting"),
    );
    need(c, "DISCARD_NONSTARTING_MISSION");
    discard(g, c.id, `${s}Mission`);
    event(g, s, "rules:discardMission", "Сброшено задание");
    return;
  }
  if (type === "rulesRecruit") return recruitment(g, s, p);
  if (type === "rulesProduce") {
    need(f.step === "production" && !f.ready.includes(s), "ACTION_UNAVAILABLE");
    const slot = f.resources[s][p.slot];
    need(slot && !slot.used, "RESOURCE_UNAVAILABLE");
    if (p.unitType) {
      const unit = UNIT_TYPES[p.unitType];
      need(
        unit && unit.seat === s && unit.buildIcon === slot.icon,
        "RESOURCE_MISMATCH",
      );
      need(
        d.units.filter((u) => u.type === p.unitType).length +
          d.queue.filter((q) => q.type === p.unitType).length <
          (unit.max ?? Infinity),
        "COMPONENT_LIMIT",
      );
      d.queue.push({
        id: randomUUID(),
        type: p.unitType,
        seat: s,
        remaining: slot.queue,
      });
    }
    slot.used = true;
    event(g, s, "rules:produce", "Выбран отряд производства", {
      system: slot.system,
    });
    return;
  }
  if (type === "rulesDeploy") {
    need(f.step === "deployment" && !f.ready.includes(s), "ACTION_UNAVAILABLE");
    const q = d.queue.find(
      (q) => q.id === p.id && q.seat === s && q.remaining === 0,
    );
    need(q, "UNIT_NOT_READY");
    need(deploymentAllowed(g, s, p.system, q.type), "DEPLOYMENT_NOT_ALLOWED");
    d.queue = d.queue.filter((x) => x.id !== q.id);
    const target = p.system === "base" && d.baseRevealed ? d.base! : p.system;
    const u = spawn(g, q.type, target) as any;
    u.deployedRound = g.round;
    f.deployments[target] = (f.deployments[target] ?? 0) + 1;
    event(g, s, "rules:deploy", `Дислоцирован ${UNIT_TYPES[q.type].name}`, {
      system: p.system,
    });
    return;
  }
  if (type === "rulesReturnToReserve") {
    need(f.step === "deployment", "ACTION_UNAVAILABLE");
    const q = d.queue.find(
      (q) => q.id === p.id && q.seat === s && q.remaining === 0,
    );
    need(q, "UNIT_NOT_READY");
    q.remaining = 1;
    event(
      g,
      s,
      "rules:delayDeployment",
      "Отряд оставлен на первом делении очереди",
    );
    return;
  }
  if (type === "rulesRefreshNext") {
    need(!f.ready.includes(s), "ALREADY_READY");
    if (f.step !== "objectives")
      need(
        d.cards.filter((c) => c.seat === s && !c.played && c.kind === "Задание")
          .length <= 10,
        "MISSION_HAND_LIMIT",
      );
    if (f.step === "production")
      need(
        f.resources[s].every((x) => x.used),
        "PRODUCTION_PENDING",
      );
    if (f.step === "deployment")
      need(
        !d.queue.some((q) => q.seat === s && q.remaining === 0),
        "DEPLOYMENT_PENDING",
      );
    need(f.step !== "recruit", "RECRUIT_CHOICE_REQUIRED");
    f.ready.push(s);
    if (f.ready.length < 2) return;
    if (f.step === "objectives") {
      for (const l of d.leaders) if (!r.captured[l.id]) l.system = null;
      r.assignments = { empire: [], rebels: [] };
      for (const seat of ["empire", "rebels"] as Seat[])
        for (let i = 0; i < 2; i++) drawCard(g, `${seat}Mission`, seat);
      f.step = "handLimit";
      f.ready = [];
      return;
    }
    if (f.step === "handLimit") {
      for (let i = 0; i < 2; i++) {
        const probe = d.probeDeck.shift();
        if (probe) d.probes.push(probe);
      }
      drawCard(g, "objective", "rebels");
      if (r.immediate) {
        f.step = "immediate";
        f.ready = [];
        return;
      }
      advanceRefreshTime(g);
      return;
    }
    if (f.step === "production") {
      f.step = "deployment";
      f.ready = [];
      advanceQueues(g);
      return;
    }
    if (f.step === "deployment") {
      r.refresh = undefined;
      d.phase = "assignment";
      d.ready = [];
      d.passed = [];
      g.turn = "rebels";
      event(g, s, "rules:round", `Начат раунд ${g.round}`);
    }
  }
}

export function advanceRefreshTime(g: Game) {
  const r = g.rules!,
    d = g.digital!,
    f = r.refresh!;
  d.time++;
  g.round++;
  checkVictory(g);
  if (g.status === "finished") return;
  f.ready = [];
  if (d.time <= 5) {
    f.step = "recruit";
    for (const seat of ["empire", "rebels"] as Seat[]) {
      f.recruitOptions[seat] = r.decks[`${seat}Action`].splice(0, 2);
      if (!f.recruitOptions[seat].length) f.ready.push(seat);
    }
    if (f.ready.length === 2) afterRecruit(g);
  } else afterRecruit(g);
}
