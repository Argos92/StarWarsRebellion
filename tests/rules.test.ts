import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Store } from "../server/store";
import { CARD_CATALOG, cardById } from "../shared/components";
import { UNIT_TYPES } from "../shared/catalog";
import { GRAPH, leaderData, SYSTEM_DATA } from "../server/rules/data";
import { beginBattle } from "../server/rules/combat";
import { success } from "../server/rules/util";
import type { Game, Seat } from "../server/types";
const cmd = (store: Store, s: Seat, type: string, payload: any = {}) =>
  store.command(s, {
    commandId: randomUUID(),
    expectedRevision: store.game().revision,
    type,
    payload,
  });
function prepared() {
  const store = new Store(":memory:");
  for (const s of ["empire", "rebels"] as Seat[]) store.redeem(store.invite(s));
  cmd(store, "rebels", "rulesPrepare");
  return store;
}
function active() {
  const store = prepared(),
    base = store
      .game()
      .digital!.probeDeck.find(
        (id) =>
          !store
            .game()
            .digital!.units.some(
              (u) => u.system === id && UNIT_TYPES[u.type].seat === "empire",
            ),
      )!;
  cmd(store, "rebels", "rulesBase", { system: base });
  cmd(store, "rebels", "rulesSetupConfirm");
  cmd(store, "empire", "rulesSetupConfirm");
  cmd(store, "rebels", "rulesStart");
  return store;
}
function commandPhase(store: Store) {
  cmd(store, "rebels", "rulesReady");
  cmd(store, "empire", "rulesReady");
}
const save = (s: Store, fn: (g: Game) => void) => {
  const g = s.game();
  fn(g);
  s.save(g);
};
test("rules setup uses real component counts, closed initial hands and fifteen objectives", () => {
  const s = prepared(),
    g = s.game(),
    r = g.rules!,
    d = g.digital!;
  assert.equal(d.units.filter((u) => u.type === "storm").length, 13);
  assert.equal(d.units.filter((u) => u.type === "tie").length, 12);
  assert.equal(r.startingImperial.length, 6);
  assert.equal(r.startingRebel.length, 3);
  assert.equal(r.subjugated.length, 2);
  assert.equal(
    d.units.filter((u) => UNIT_TYPES[u.type].seat === "rebels").length,
    13,
  );
  for (const seat of ["empire", "rebels"] as Seat[]) {
    const cards = d.cards.filter((c) => c.seat === seat);
    assert.equal(cards.filter((c) => c.kind === "Задание").length, 6);
    assert.equal(cards.filter((c) => c.kind === "Действие").length, 2);
    assert.equal(s.snapshot(seat).rules!.assignments[seat].length, 0);
    assert.equal(s.snapshot(seat).rules!.decks.objective.length, 0);
  }
  assert.equal(r.decks.objective.length, 14);
  assert.equal(d.cards.filter((c) => c.kind === "Цель").length, 1);
  s.db.close();
});
test("base card is removed from probe deck at start; old raw commands are unavailable", () => {
  const s = active(),
    g = s.game();
  assert.ok(g.digital!.base);
  assert.ok(!g.digital!.probeDeck.includes(g.digital!.base!));
  assert.equal(s.snapshot("empire").digital!.base, null);
  assert.throws(
    () => cmd(s, "rebels", "loyalty", { system: "naboo", loyalty: "rebels" }),
    /ACTION_UNAVAILABLE/,
  );
  assert.throws(
    () => cmd(s, "rebels", "addCatalogCard", { catalogId: "whatever" }),
    /ACTION_UNAVAILABLE/,
  );
  s.db.close();
});
test("symmetric adjacency excludes self-loops and impossible teleports", () => {
  for (const [a, neighbors] of Object.entries(GRAPH)) {
    assert.ok(!neighbors.includes(a));
    for (const b of neighbors) assert.ok(GRAPH[b].includes(a));
  }
  const s = active();
  commandPhase(s);
  const g = s.game(),
    leader = g.digital!.leaders.find((l) => l.name === "Лея Органа")!,
    ship = g.digital!.units.find((u) => u.type === "corvette")!,
    base = g.digital!.base!;
  const target = Object.keys(GRAPH).find(
    (id) => id !== base && !GRAPH[base].includes(id),
  )!;
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesActivate", {
        leaderId: leader.id,
        system: target,
        units: [ship.id],
      }),
    /SYSTEM_NOT_ADJACENT/,
  );
  s.db.close();
});
test("leaders with zero tactics cannot activate systems and transport is checked per origin", () => {
  const s = active();
  commandPhase(s);
  const g = s.game(),
    mothma = g.digital!.leaders.find((l) => l.name === "Мон Мотма")!,
    leia = g.digital!.leaders.find((l) => l.name === "Лея Органа")!,
    trooper = g.digital!.units.find((u) => u.type === "trooper")!;
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesActivate", {
        leaderId: mothma.id,
        system: g.digital!.base,
        units: [],
      }),
    /TACTICS_LEADER_REQUIRED/,
  );
  const target = GRAPH[g.digital!.base!][0];
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesActivate", {
        leaderId: leia.id,
        system: target,
        units: [trooper.id],
      }),
    /CAPACITY_PER_SOURCE/,
  );
  s.db.close();
});
test("a passed participant cannot resume command actions later in the phase", () => {
  const s = active();
  commandPhase(s);
  cmd(s, "rebels", "rulesPass");
  const g = s.game(),
    vader = g.digital!.leaders.find((l) => l.name === "Дарт Вейдер")!;
  cmd(s, "empire", "rulesActivate", {
    leaderId: vader.id,
    system: "coruscant",
    units: [],
  });
  assert.equal(s.game().turn, "empire");
  assert.ok(s.game().digital!.passed.includes("rebels"));
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesActivate", {
        leaderId: g.digital!.leaders.find((l) => l.name === "Лея Органа")!.id,
        system: "coruscant",
        units: [],
      }),
    /ACTION_UNAVAILABLE/,
  );
  s.db.close();
});
test("mission assignments are private and cannot reuse the same leader", () => {
  const s = active(),
    g = s.game(),
    leia = g.digital!.leaders.find((l) => l.name === "Лея Органа")!,
    alliance = g.digital!.cards.find((c) => c.title === "BUILD ALLIANCE")!,
    infiltrate = g.digital!.cards.find((c) => c.title === "INFILTRATION")!;
  cmd(s, "rebels", "rulesAssign", { cardId: alliance.id, leaders: [leia.id] });
  assert.equal(s.snapshot("rebels").rules!.assignments.rebels.length, 1);
  assert.equal(s.snapshot("empire").rules!.assignments.rebels.length, 0);
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesAssign", {
        cardId: infiltrate.id,
        leaders: [leia.id],
      }),
    /LEADER_NOT_IN_POOL/,
  );
  s.db.close();
});
test("special mission results count double; ties do not constitute a success", () => {
  assert.equal(success([0, 1, 2, 3]), 4);
  assert.equal(success([1, 3]) > success([3, 1]), false);
  assert.equal(leaderData("Лея Органа").Diplomacy, 2);
});
test("opposition and mission effect are separate persisted decisions", () => {
  const s = active();
  const g = s.game(),
    leia = g.digital!.leaders.find((l) => l.name === "Лея Органа")!,
    card = g.digital!.cards.find((c) => c.title === "BUILD ALLIANCE")!;
  cmd(s, "rebels", "rulesAssign", { cardId: card.id, leaders: [leia.id] });
  commandPhase(s);
  const target = Object.keys(GRAPH).find(
    (id) =>
      id !== "coruscant" &&
      !g.digital!.leaders.some((l) => l.seat === "empire" && l.system === id) &&
      id === "naboo",
  )!;
  cmd(s, "rebels", "rulesRevealMission", { cardId: card.id, system: target });
  assert.equal(s.game().rules!.mission!.step, "opposition");
  cmd(s, "empire", "rulesOppose", {});
  assert.equal(s.game().rules!.mission!.rolls!.success, true);
  assert.equal(s.game().rules!.mission!.step, "effect");
  const before = s.game().digital!.loyalty[target];
  cmd(s, "rebels", "rulesMissionEffect", {});
  assert.equal(s.game().rules!.mission, undefined);
  assert.equal(s.game().turn, "empire");
  assert.equal(
    s.game().digital!.cards.find((c) => c.id === card.id)!.played,
    false,
  );
  s.db.close();
});
test("cinematic tactics are secret until both submissions and need explicit ability resolution", () => {
  const s = active();
  commandPhase(s);
  save(s, (g) => {
    g.digital!.units.push(
      { id: "rebel-ship", type: "corvette", system: "coruscant", damage: 0 },
      { id: "imperial-ship", type: "assault", system: "coruscant", damage: 0 },
    );
    beginBattle(g, "coruscant", "rebels", []);
  });
  cmd(s, "rebels", "rulesBattleLeader", {});
  cmd(s, "empire", "rulesBattleLeader", {});
  assert.equal(s.game().rules!.battle!.step, "tactics");
  const empire = CARD_CATALOG.find(
      (c) => c.title === "Reinforcements" && c.kind === "Тактика",
    )!,
    rebel = CARD_CATALOG.find(
      (c) => c.title === "Escort" && c.kind === "Тактика",
    )!;
  cmd(s, "empire", "rulesTactic", { cardId: empire.id });
  assert.equal(s.snapshot("rebels").rules!.battle!.choices.empire, undefined);
  cmd(s, "rebels", "rulesTactic", { cardId: rebel.id });
  assert.equal(s.snapshot("rebels").rules!.battle!.choices.empire, empire.id);
  assert.equal(s.game().rules!.battle!.step, "abilities");
  cmd(s, "rebels", "rulesTacticAbility", { ability: "bottom" });
  cmd(s, "empire", "rulesTacticAbility", { ability: "bottom" });
  assert.equal(s.game().rules!.battle!.step, "attack");
  cmd(s, "rebels", "rulesCombatRoll");
  assert.ok(s.game().rules!.battle!.rolled);
  assert.throws(
    () => cmd(s, "rebels", "rulesCombatRoll"),
    /ACTION_UNAVAILABLE/,
  );
  s.db.close();
});
test("card effects require the opponent consent and invalid effects roll back atomically", () => {
  const s = active();
  const card = s
    .game()
    .digital!.cards.find((c) => c.seat === "rebels" && c.kind === "Действие")!;
  cmd(s, "rebels", "rulesProposeEffects", {
    cardId: card.id,
    reason: "Проверяем свойство на карте",
    operations: [
      { kind: "loyalty", system: "naboo", seat: "rebels", amount: 1 },
    ],
  });
  assert.equal(
    s.game().digital!.cards.find((c) => c.id === card.id)!.played,
    false,
  );
  assert.throws(
    () => cmd(s, "rebels", "rulesDecideEffects", { approve: true }),
    /ACTION_UNAVAILABLE/,
  );
  assert.throws(() => cmd(s, "empire", "rulesReady"), /ACTION_UNAVAILABLE/);
  cmd(s, "empire", "rulesDecideEffects", { approve: false });
  assert.equal(
    s.game().digital!.cards.find((c) => c.id === card.id)!.played,
    false,
  );
  const before = s.game();
  cmd(s, "rebels", "rulesProposeEffects", {
    cardId: card.id,
    reason: "Invalid payload",
    operations: [
      { kind: "reputation", amount: 1 },
      {
        kind: "spawn",
        unitType: "not-a-unit",
        seat: "rebels",
        system: "naboo",
        amount: 1,
      },
    ],
  });
  const revision = s.game().revision;
  assert.throws(
    () => cmd(s, "empire", "rulesDecideEffects", { approve: true }),
    /INVALID_UNIT/,
  );
  assert.equal(s.game().revision, revision);
  assert.equal(s.game().digital!.reputation, before.digital!.reputation);
  assert.ok(s.game().rules!.adjudication);
  s.db.close();
});
test("confirmed card properties apply once and publish the card to the shared discard", () => {
  const s = active(),
    card = s
      .game()
      .digital!.cards.find(
        (c) => c.seat === "rebels" && c.kind === "Действие",
      )!;
  cmd(s, "rebels", "rulesProposeEffects", {
    cardId: card.id,
    reason: "Свойство: получить солдата",
    operations: [
      {
        kind: "spawn",
        unitType: "trooper",
        seat: "rebels",
        system: "naboo",
        amount: 1,
      },
    ],
  });
  cmd(s, "empire", "rulesDecideEffects", { approve: true });
  assert.equal(s.game().rules!.adjudication, undefined);
  assert.ok(
    s
      .snapshot("empire")
      .digital!.cards.some((c) => c.id === card.id && c.played),
  );
  assert.equal(
    s
      .game()
      .digital!.units.filter(
        (u) => u.type === "trooper" && u.system === "naboo",
      ).length,
    1,
  );
  s.db.close();
});
test("hidden base choices stay hidden even during effect approval", () => {
  const s = active(),
    card = s
      .game()
      .digital!.cards.find(
        (c) => c.seat === "rebels" && c.kind === "Действие",
      )!,
    target = s
      .game()
      .digital!.probeDeck.find(
        (id) =>
          !s
            .game()
            .digital!.units.some(
              (u) => u.system === id && UNIT_TYPES[u.type].seat === "empire",
            ),
      )!;
  cmd(s, "rebels", "rulesProposeEffects", {
    cardId: card.id,
    reason: "Обустроить новую скрытую базу",
    operations: [{ kind: "base", system: target }],
  });
  assert.equal(
    s.snapshot("empire").rules!.adjudication!.operations[0].system,
    "Скрытый выбор Альянса",
  );
  cmd(s, "empire", "rulesDecideEffects", { approve: true });
  assert.equal(s.snapshot("empire").digital!.base, null);
  assert.equal(s.snapshot("rebels").digital!.base, target);
  s.db.close();
});
test("refresh draws missions before requiring discard, recruits privately, produces only on even times, and delays deployment legally", () => {
  const s = active();
  commandPhase(s);
  cmd(s, "rebels", "rulesPass");
  cmd(s, "empire", "rulesPass");
  assert.equal(s.game().rules!.refresh!.step, "objectives");
  cmd(s, "rebels", "rulesRefreshNext");
  cmd(s, "empire", "rulesRefreshNext");
  assert.equal(s.game().rules!.refresh!.step, "handLimit");
  assert.equal(s.game().digital!.time, 1);
  cmd(s, "rebels", "rulesRefreshNext");
  cmd(s, "empire", "rulesRefreshNext");
  assert.equal(s.game().digital!.time, 2);
  assert.equal(s.game().rules!.refresh!.step, "recruit");
  assert.equal(
    s.snapshot("rebels").rules!.refresh!.recruitOptions.empire.length,
    0,
  );
  for (const seat of ["rebels", "empire"] as Seat[]) {
    const id = s.game().rules!.refresh!.recruitOptions[seat][0];
    cmd(s, seat, "rulesRecruit", { catalogId: id });
  }
  assert.equal(s.game().rules!.refresh!.step, "production");
  const slot = s.game().rules!.refresh!.resources.rebels[0],
    wrong = Object.keys(UNIT_TYPES).find(
      (id) =>
        UNIT_TYPES[id].seat === "rebels" &&
        UNIT_TYPES[id].buildIcon !== slot.icon,
    )!;
  assert.throws(
    () => cmd(s, "rebels", "rulesProduce", { slot: 0, unitType: wrong }),
    /RESOURCE_MISMATCH/,
  );
  for (const seat of ["rebels", "empire"] as Seat[]) {
    for (let i = 0; i < s.game().rules!.refresh!.resources[seat].length; i++)
      cmd(s, seat, "rulesProduce", { slot: i, unitType: "" });
    cmd(s, seat, "rulesRefreshNext");
  }
  assert.equal(s.game().rules!.refresh!.step, "deployment");
  save(s, (g) =>
    g.digital!.queue.push({
      id: "delay-test",
      type: "trooper",
      seat: "rebels",
      remaining: 0,
    }),
  );
  cmd(s, "rebels", "rulesReturnToReserve", { id: "delay-test" });
  assert.equal(
    s.game().digital!.queue.find((q) => q.id === "delay-test")!.remaining,
    1,
  );
  s.db.close();
});
test("private deck/hand inspections hide identities from the other player and support a bounded choice", () => {
  const s = active(),
    card = s
      .game()
      .digital!.cards.find(
        (c) => c.seat === "rebels" && c.kind === "Действие",
      )!;
  cmd(s, "rebels", "rulesProposeEffects", {
    cardId: card.id,
    reason: "Посмотреть три задания, оставить одно",
    operations: [
      {
        kind: "inspect",
        seat: "rebels",
        deck: "rebelsMission",
        amount: 3,
        keep: 1,
      },
    ],
  });
  cmd(s, "empire", "rulesDecideEffects", { approve: true });
  const inspection = s.snapshot("rebels").rules!.inspection!;
  assert.equal(inspection.cards.length, 3);
  assert.equal(s.snapshot("empire").rules!.inspection, undefined);
  assert.throws(
    () =>
      cmd(s, "empire", "rulesInspectFinish", { ids: [inspection.cards[0].id] }),
    /ACTION_UNAVAILABLE/,
  );
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesInspectFinish", {
        ids: inspection.cards.slice(0, 2).map((c) => c.id),
      }),
    /KEEP_COUNT_REQUIRED/,
  );
  cmd(s, "rebels", "rulesInspectFinish", { ids: [inspection.cards[0].id] });
  assert.equal(s.game().rules!.inspection, undefined);
  assert.ok(
    s
      .snapshot("rebels")
      .digital!.cards.some(
        (c) => c.catalogId === inspection.cards[0].id && !c.played,
      ),
  );
  s.db.close();
});
test("complete rounds remain playable through recruitment, hand limits, production, construction and victory", () => {
  const s = active();
  let decisions = 0;
  while (s.game().status !== "finished" && decisions++ < 700) {
    const g = s.game(),
      r = g.rules!,
      d = g.digital!;
    if (d.phase === "assignment") {
      for (const seat of ["rebels", "empire"] as Seat[])
        if (!s.game().digital!.ready.includes(seat)) cmd(s, seat, "rulesReady");
      continue;
    }
    if (d.phase === "command") {
      cmd(s, g.turn, "rulesPass");
      continue;
    }
    if (r.immediate) {
      const systems = Object.entries(SYSTEM_DATA)
        .filter(([id, data]) =>
          r.immediate!.title === "Raid Outposts"
            ? data.kind === "Remote"
            : d.loyalty[id] === "rebels",
        )
        .slice(0, r.immediate.title === "Raid Outposts" ? 2 : 1)
        .map(([id]) => id);
      cmd(s, r.immediate.actor, "rulesImmediateObjective", { systems });
      continue;
    }
    const f = r.refresh!;
    for (const seat of ["rebels", "empire"] as Seat[]) {
      let now = s.game();
      if (now.status === "finished") break;
      const step = now.rules!.refresh!.step;
      if (now.rules!.refresh!.ready.includes(seat)) continue;
      if (step !== "objectives") {
        while (
          now.digital!.cards.filter(
            (c) => c.seat === seat && !c.played && c.kind === "Задание",
          ).length > 10
        ) {
          const c = now.digital!.cards.find(
            (c) =>
              c.seat === seat &&
              !c.played &&
              c.kind === "Задание" &&
              !cardById(c.catalogId!)?.tags.includes("Starting"),
          )!;
          cmd(s, seat, "rulesDiscardMission", { cardId: c.id });
          now = s.game();
        }
      }
      if (step === "recruit") {
        const id = now.rules!.refresh!.recruitOptions[seat][0];
        cmd(s, seat, "rulesRecruit", { catalogId: id });
      } else if (step === "production") {
        for (let i = 0; i < now.rules!.refresh!.resources[seat].length; i++)
          if (!s.game().rules!.refresh!.resources[seat][i].used)
            cmd(s, seat, "rulesProduce", { slot: i, unitType: "" });
        cmd(s, seat, "rulesRefreshNext");
      } else if (step === "deployment") {
        for (const q of now.digital!.queue.filter(
          (q) => q.seat === seat && q.remaining === 0,
        ))
          cmd(s, seat, "rulesReturnToReserve", { id: q.id });
        cmd(s, seat, "rulesRefreshNext");
      } else cmd(s, seat, "rulesRefreshNext");
    }
  }
  assert.equal(s.game().status, "finished");
  assert.equal(s.game().result!.winner, "rebels");
  assert.equal(s.game().digital!.time, 14);
  assert.ok(s.game().digital!.units.some((u) => u.type === "deathstar"));
  assert.ok(!s.game().digital!.units.some((u) => u.type === "unfinished"));
  s.db.close();
});

test("lethally damaged ships still attack before cleanup and combat waits for the objective window", () => {
  const s = active();
  commandPhase(s);
  save(s, (g) => {
    g.digital!.units = [
      { id: "r", type: "corvette", system: "coruscant", damage: 0 },
      { id: "e", type: "assault", system: "coruscant", damage: 0 },
    ];
    beginBattle(g, "coruscant", "rebels", []);
  });
  for (const seat of ["rebels", "empire"] as Seat[])
    cmd(s, seat, "rulesBattleLeader");
  for (const [seat, title] of [
    ["rebels", "Escort"],
    ["empire", "Reinforcements"],
  ] as const)
    cmd(s, seat, "rulesTactic", {
      cardId: CARD_CATALOG.find(
        (c) => c.title === title && c.kind === "Тактика",
      )!.id,
    });
  for (const seat of ["rebels", "empire"] as Seat[])
    cmd(s, seat, "rulesTacticAbility", { ability: "bottom" });
  for (const [seat, target] of [
    ["rebels", "e"],
    ["empire", "r"],
  ] as const) {
    cmd(s, seat, "rulesCombatRoll");
    save(s, (g) => {
      g.rules!.battle!.rolls = [
        { id: "d1", color: "red", face: 2, rerolled: false },
        { id: "d2", color: "red", face: 2, rerolled: false },
      ];
    });
    cmd(s, seat, "rulesFinishAttack");
    cmd(s, seat, "rulesAssignDamage", { targets: [{ id: target, direct: 2 }] });
    if (seat === "rebels")
      assert.ok(
        s.game().digital!.units.some((u) => u.id === "e" && u.damage === 2),
      );
  }
  assert.equal(s.game().digital!.units.length, 0);
  assert.equal(s.game().rules!.battle!.step, "objective");
  cmd(s, "rebels", "rulesEndBattle");
  assert.equal(s.game().rules!.battle, undefined);
  assert.equal(s.game().turn, "empire");
  assert.equal(s.game().rules!.history.at(-1)!.kind, "battle");
  s.db.close();
});

test("additional missions enforce target systems before moving leaders", () => {
  const s = active(),
    g = s.game(),
    leia = g.digital!.leaders.find((l) => l.name === "Лея Органа")!;
  const def = CARD_CATALOG.find((c) => c.title === "BASE DEFENSE")!;
  save(s, (g) => {
    g.digital!.cards.push({
      id: "defense",
      catalogId: def.id,
      seat: "rebels",
      title: def.title,
      kind: "Задание",
      text: "",
      played: false,
    });
    g.rules!.assignments.rebels.push({ cardId: "defense", leaders: [leia.id] });
  });
  commandPhase(s);
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesRevealMission", {
        cardId: "defense",
        system: "coruscant",
      }),
    /REBEL_LOYALTY_REQUIRED/,
  );
  assert.equal(
    s.game().digital!.leaders.find((l) => l.id === leia.id)!.system,
    null,
  );
  s.db.close();
});
function successfulMission(
  title: string,
  seat: Seat = "rebels",
  system = "naboo",
) {
  const s = active();
  commandPhase(s);
  const def = CARD_CATALOG.find((c) => c.title === title)!;
  save(s, (g) => {
    g.digital!.cards.push({
      id: "additional-mission",
      catalogId: def.id,
      title,
      seat,
      kind: "Задание",
      text: "",
      played: false,
    });
    g.rules!.mission = {
      cardId: "additional-mission",
      actor: seat,
      system,
      leaders: [],
      opposition: [],
      step: "effect",
      rolls: { actor: [], defender: [], success: true },
      payload: {},
    };
  });
  return s;
}
test("secret research draws two projects, and one-use missions go to the correct discard", () => {
  const s = successfulMission("SECRET WEAPONS RESEARCH", "empire", "coruscant"),
    before = s.game().rules!.decks.project.length;
  cmd(s, "empire", "rulesMissionEffect");
  assert.equal(s.game().rules!.decks.project.length, before - 2);
  assert.equal(
    s.game().digital!.cards.filter((c) => c.kind === "Проект" && !c.played)
      .length,
    2,
  );
  assert.ok(
    s
      .game()
      .rules!.discards.empireMission.includes(
        s.game().digital!.cards.find((c) => c.id === "additional-mission")!
          .catalogId!,
      ),
  );
  s.db.close();
});
test("hit and run uses printed health rather than remaining health and cannot destroy a Death Star", () => {
  const s = successfulMission("HIT AND RUN");
  save(s, (g) => {
    g.digital!.units.push(
      { id: "walker", type: "atat", system: "naboo", damage: 3 },
      { id: "station", type: "deathstar", system: "naboo", damage: 0 },
      { id: "soldier", type: "storm", system: "naboo", damage: 0 },
    );
  });
  assert.throws(
    () => cmd(s, "rebels", "rulesMissionEffect", { units: ["walker"] }),
    /DESTRUCTION_LIMIT/,
  );
  assert.throws(
    () => cmd(s, "rebels", "rulesMissionEffect", { units: ["station"] }),
    /INVALID_TARGET/,
  );
  cmd(s, "rebels", "rulesMissionEffect", { units: ["soldier"] });
  assert.ok(!s.game().digital!.units.some((u) => u.id === "soldier"));
  assert.ok(s.game().digital!.units.some((u) => u.id === "walker"));
  s.db.close();
});
test("base defense receives physical structures, rescue returns a captive to the base, and Mon Calamari offers a cruiser", () => {
  const a = successfulMission("BASE DEFENSE");
  cmd(a, "rebels", "rulesMissionEffect");
  for (const type of ["ion", "shield"])
    assert.ok(
      a
        .game()
        .digital!.units.some((u) => u.system === "base" && u.type === type),
    );
  a.db.close();
  const b = successfulMission("DARING RESCUE");
  const leader = b.game().digital!.leaders.find((l) => l.seat === "rebels")!;
  save(b, (g) => {
    g.rules!.captured[leader.id] = "empire";
    g.digital!.leaders.find((l) => l.id === leader.id)!.system = "naboo";
  });
  cmd(b, "rebels", "rulesMissionEffect", { targetLeader: leader.id });
  assert.ok(!b.game().rules!.captured[leader.id]);
  assert.equal(
    b.game().digital!.leaders.find((l) => l.id === leader.id)!.system,
    "base",
  );
  b.db.close();
  const c = successfulMission(
    "SUPPORT OF THE MON CALAMARI",
    "rebels",
    "moncalamari",
  );
  cmd(c, "rebels", "rulesMissionEffect", { option: "cruiser" });
  assert.ok(
    c
      .game()
      .digital!.queue.some((q) => q.type === "cruiser" && q.remaining === 3),
  );
  c.db.close();
});
test("covert operation keeps one objective privately and an immediate objective opens its placement window", () => {
  const s = successfulMission("COVERT OPERATION");
  const immediate = CARD_CATALOG.find((c) => c.title === "Raid Outposts")!,
    regular = CARD_CATALOG.find(
      (c) =>
        c.kind === "Цель" &&
        c.title !== "Raid Outposts" &&
        c.title !== "Rebel Cell",
    )!;
  save(s, (g) => {
    g.rules!.decks.objective = [
      immediate.id,
      regular.id,
      ...g.rules!.decks.objective.filter(
        (id) => ![immediate.id, regular.id].includes(id),
      ),
    ];
  });
  cmd(s, "rebels", "rulesMissionEffect");
  assert.equal(s.snapshot("empire").rules!.cardChoice, undefined);
  cmd(s, "rebels", "rulesChooseCard", { catalogId: immediate.id });
  assert.equal(s.game().rules!.decks.objective.at(-1), regular.id);
  assert.equal(s.game().rules!.immediate!.actor, "empire");
  s.db.close();
});

function refreshObjective(title: string) {
  const s = active();
  commandPhase(s);
  cmd(s, "rebels", "rulesPass");
  cmd(s, "empire", "rulesPass");
  const def = CARD_CATALOG.find((c) => c.title === title && c.kind === "Цель")!;
  save(s, (g) => {
    g.rules!.immediate = undefined;
    g.digital!.cards.push({
      id: "tested-goal",
      catalogId: def.id,
      title,
      seat: "rebels",
      kind: "Цель",
      text: "",
      played: false,
    });
  });
  return s;
}
test("popular support checks the threshold, scores once, and cannot be played by the Empire", () => {
  const s = refreshObjective("Popular Support");
  save(s, (g) => {
    for (const id of Object.keys(g.digital!.loyalty))
      g.digital!.loyalty[id] = null;
    for (const id of ["naboo", "sullust", "alderaan", "ryloth", "endor"])
      g.digital!.loyalty[id] = "rebels";
  });
  assert.throws(
    () => cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" }),
    /OBJECTIVE_CONDITION_NOT_MET/,
  );
  assert.throws(
    () => cmd(s, "empire", "rulesScoreObjective", { cardId: "tested-goal" }),
    /ACTION_UNAVAILABLE/,
  );
  save(s, (g) => {
    g.digital!.loyalty.moncalamari = "rebels";
  });
  const before = s.game().digital!.reputation;
  cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" });
  assert.equal(s.game().digital!.reputation, before - 1);
  assert.throws(
    () => cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" }),
    /ACTION_UNAVAILABLE/,
  );
  s.db.close();
});
test("outposts exclude the hidden base area and count systems rather than figures", () => {
  const s = refreshObjective("Establish Outposts");
  save(s, (g) => {
    g.digital!.units = g.digital!.units.filter(
      (u) => UNIT_TYPES[u.type].seat === "empire",
    );
    for (const [i, system] of [
      "naboo",
      "sullust",
      "alderaan",
      "ryloth",
    ].entries())
      g.digital!.units.push({
        id: "outpost-" + i,
        type: "trooper",
        system,
        damage: 0,
      });
    g.digital!.units.push(
      { id: "hidden", type: "trooper", system: "base", damage: 0 },
      { id: "extra", type: "trooper", system: "naboo", damage: 0 },
    );
  });
  assert.throws(
    () => cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" }),
    /OBJECTIVE_CONDITION_NOT_MET/,
  );
  save(s, (g) => {
    g.digital!.units.find((u) => u.id === "extra")!.system = "endor";
  });
  cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" });
  s.db.close();
});
test("defensive position requires three structures in one system, and hidden base structures do not qualify", () => {
  const s = refreshObjective("Defensive Position");
  save(s, (g) => {
    g.digital!.units = g.digital!.units.filter(
      (u) => UNIT_TYPES[u.type].seat === "empire",
    );
    for (const [i, type] of ["ion", "shield", "turret"].entries())
      g.digital!.units.push({
        id: "structure-" + i,
        type,
        system: "base",
        damage: 0,
      });
  });
  assert.throws(
    () => cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" }),
    /OBJECTIVE_CONDITION_NOT_MET/,
  );
  save(s, (g) => {
    for (const u of g.digital!.units)
      if (u.id.startsWith("structure-")) u.system = "naboo";
  });
  cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" });
  s.db.close();
});
test("the long war discards two distinct other objectives atomically", () => {
  const s = refreshObjective("The Long War");
  save(s, (g) => {
    for (const [i, title] of [
      "Popular Support",
      "Establish Outposts",
    ].entries()) {
      const def = CARD_CATALOG.find((c) => c.title === title)!;
      g.digital!.cards.push({
        id: "payment-" + i,
        catalogId: def.id,
        title,
        seat: "rebels",
        kind: "Цель",
        text: "",
        played: false,
      });
    }
  });
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesScoreObjective", {
        cardId: "tested-goal",
        discardIds: ["payment-0", "bad"],
      }),
    /CARD_NOT_IN_HAND/,
  );
  assert.equal(
    s.game().digital!.cards.find((c) => c.id === "payment-0")!.played,
    false,
  );
  cmd(s, "rebels", "rulesScoreObjective", {
    cardId: "tested-goal",
    discardIds: ["payment-0", "payment-1"],
  });
  for (const id of ["tested-goal", "payment-0", "payment-1"])
    assert.equal(
      s.game().digital!.cards.find((c) => c.id === id)!.played,
      true,
    );
  s.db.close();
});
test("heart of the Empire returns to hand and inspire sympathy counts destroyed systems", () => {
  const s = refreshObjective("Heart of the Empire");
  save(s, (g) => {
    g.digital!.units = g.digital!.units.filter((u) => u.system !== "coruscant");
    g.digital!.units.push({
      id: "occupier",
      type: "trooper",
      system: "coruscant",
      damage: 0,
    });
  });
  const rep = s.game().digital!.reputation;
  cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" });
  assert.equal(s.game().digital!.reputation, rep - 2);
  assert.equal(
    s.game().digital!.cards.find((c) => c.id === "tested-goal")!.played,
    false,
  );
  s.db.close();
  const t = refreshObjective("Inspire Sympathy");
  save(t, (g) => {
    g.rules!.destroyedSystems = ["alderaan", "naboo"];
  });
  const start = t.game().digital!.reputation;
  cmd(t, "rebels", "rulesScoreObjective", { cardId: "tested-goal" });
  assert.equal(t.game().digital!.reputation, start - 2);
  t.db.close();
});

test("combat objectives require the Rebels to have initiated the battle and use recorded casualties", () => {
  const s = active();
  commandPhase(s);
  const def = CARD_CATALOG.find((c) => c.title === "Major Victory")!;
  save(s, (g) => {
    g.digital!.cards.push({
      id: "combat-goal",
      catalogId: def.id,
      title: def.title,
      kind: "Цель",
      seat: "rebels",
      text: "",
      played: false,
    });
    beginBattle(g, "naboo", "empire", []);
    g.rules!.battle!.step = "objective";
    g.rules!.battle!.destroyed = [
      { type: "destroyer", seat: "empire", health: 4 },
    ];
  });
  assert.throws(
    () => cmd(s, "rebels", "rulesScoreObjective", { cardId: "combat-goal" }),
    /OBJECTIVE_CONDITION_NOT_MET/,
  );
  save(s, (g) => {
    g.rules!.battle!.attacker = "rebels";
    g.rules!.battle!.destroyed = [
      { type: "trooper", seat: "rebels", health: 1 },
      { type: "assault", seat: "empire", health: 2 },
    ];
  });
  assert.throws(
    () => cmd(s, "rebels", "rulesScoreObjective", { cardId: "combat-goal" }),
    /OBJECTIVE_CONDITION_NOT_MET/,
  );
  save(s, (g) => {
    g.rules!.battle!.destroyed.push({ type: "tie", seat: "empire", health: 1 });
  });
  const rep = s.game().digital!.reputation;
  cmd(s, "rebels", "rulesScoreObjective", { cardId: "combat-goal" });
  assert.equal(s.game().digital!.reputation, rep - 1);
  assert.equal(s.game().rules!.battle!.step, "objective");
  cmd(s, "rebels", "rulesEndBattle");
  s.db.close();
});
test("threaten the core counts neighboring systems but not a hidden base; captured leaders block leave no one behind", () => {
  const s = refreshObjective("Threaten the Core");
  save(s, (g) => {
    g.digital!.units = g.digital!.units.filter(
      (u) => UNIT_TYPES[u.type].seat === "empire",
    );
    for (let i = 0; i < 4; i++)
      g.digital!.units.push({
        id: "threat-" + i,
        type: "trooper",
        system: GRAPH.coruscant[0],
        damage: 0,
      });
    g.digital!.units.push({
      id: "fifth",
      type: "trooper",
      system: "base",
      damage: 0,
    });
  });
  assert.throws(
    () => cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" }),
    /OBJECTIVE_CONDITION_NOT_MET/,
  );
  save(s, (g) => {
    g.digital!.units.find((u) => u.id === "fifth")!.system = "coruscant";
  });
  cmd(s, "rebels", "rulesScoreObjective", { cardId: "tested-goal" });
  s.db.close();
  const t = refreshObjective("Leave No One Behind"),
    leader = t.game().digital!.leaders.find((l) => l.seat === "rebels")!;
  save(t, (g) => {
    g.rules!.captured[leader.id] = "empire";
  });
  assert.throws(
    () => cmd(t, "rebels", "rulesScoreObjective", { cardId: "tested-goal" }),
    /OBJECTIVE_CONDITION_NOT_MET/,
  );
  save(t, (g) => {
    delete g.rules!.captured[leader.id];
  });
  cmd(t, "rebels", "rulesScoreObjective", { cardId: "tested-goal" });
  t.db.close();
});

test("setup actions match each faction and guessed base commands cannot be used by the Empire", () => {
  const s = prepared();
  assert.ok(!s.snapshot("empire").availableActions.includes("rulesBase"));
  assert.ok(s.snapshot("rebels").availableActions.includes("rulesBase"));
  const before = s.game().revision;
  assert.throws(
    () => cmd(s, "empire", "rulesBase", { system: "hoth" }),
    /ACTION_UNAVAILABLE/,
  );
  assert.equal(s.game().revision, before);
  assert.equal(s.snapshot("empire").digital!.base, null);
  s.db.close();
});
test("batch setup moves only owned figures atomically and invalidates both confirmations", () => {
  const s = prepared(),
    g = s.game(),
    base = g.digital!.probeDeck[0];
  cmd(s, "rebels", "rulesBase", { system: base });
  cmd(s, "rebels", "rulesSetupConfirm");
  cmd(s, "empire", "rulesSetupConfirm");
  const units = s
      .game()
      .digital!.units.filter((u) => UNIT_TYPES[u.type].seat === "rebels")
      .slice(0, 3)
      .map((u) => u.id),
    enemy = s.game().digital!.units.find((u) => u.type === "storm")!;
  const target = Object.keys(SYSTEM_DATA).find(
    (id) =>
      !s
        .game()
        .digital!.units.some(
          (u) => u.system === id && UNIT_TYPES[u.type].seat === "empire",
        ),
  )!;
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesSetupMove", {
        units: [...units, enemy.id],
        system: target,
      }),
    /UNIT_NOT_FOUND/,
  );
  assert.deepEqual(s.game().settings.approvals, ["rebels", "empire"]);
  assert.ok(
    s
      .game()
      .digital!.units.filter((u) => units.includes(u.id))
      .every((u) => u.system === "base"),
  );
  cmd(s, "rebels", "rulesSetupMove", { units, system: target });
  assert.ok(
    s
      .game()
      .digital!.units.filter((u) => units.includes(u.id))
      .every((u) => u.system === target),
  );
  assert.deepEqual(s.game().settings.approvals, []);
  assert.equal(s.snapshot("empire").digital!.base, null);
  const remaining = s
    .game()
    .digital!.units.find(
      (u) => UNIT_TYPES[u.type].seat === "rebels" && u.system === "base",
    )!;
  const other = Object.keys(SYSTEM_DATA).find(
    (id) =>
      id !== target &&
      !s
        .game()
        .digital!.units.some(
          (u) => u.system === id && UNIT_TYPES[u.type].seat === "empire",
        ),
  )!;
  assert.throws(
    () =>
      cmd(s, "rebels", "rulesSetupMove", {
        units: [remaining.id],
        system: other,
      }),
    /ONE_REBEL_START_SYSTEM/,
  );
  s.db.close();
});
test("fixed construction group cannot move and an empty imperial garrison blocks confirmation", () => {
  const s = prepared(),
    g = s.game(),
    construction = g.digital!.units.find((u) => u.type === "unfinished")!;
  assert.throws(
    () =>
      cmd(s, "empire", "rulesSetupMove", {
        units: [construction.id],
        system: g.rules!.startingImperial[0],
      }),
    /FIXED_START_GROUP/,
  );
  const from = g.rules!.startingImperial[0],
    to = g.rules!.startingImperial[1],
    troops = g
      .digital!.units.filter((u) => u.type === "storm" && u.system === from)
      .map((u) => u.id);
  cmd(s, "empire", "rulesSetupMove", { units: troops, system: to });
  assert.throws(
    () => cmd(s, "empire", "rulesSetupConfirm"),
    /IMPERIAL_GARRISON_REQUIRED/,
  );
  cmd(s, "empire", "rulesSetupMove", { units: [troops[0]], system: from });
  cmd(s, "empire", "rulesSetupConfirm");
  assert.deepEqual(s.game().settings.approvals, ["empire"]);
  s.db.close();
});
test("sandbox also hides faction-exclusive actions and accepts bulk setup", () => {
  const s = new Store(":memory:");
  for (const seat of ["empire", "rebels"] as Seat[]) s.redeem(s.invite(seat));
  assert.ok(!s.snapshot("empire").availableActions.includes("setBase"));
  assert.ok(s.snapshot("rebels").availableActions.includes("setBase"));
  const ids = s
    .game()
    .digital!.units.filter((u) => UNIT_TYPES[u.type].seat === "rebels")
    .slice(0, 2)
    .map((u) => u.id);
  cmd(s, "rebels", "setupUnit", { units: ids, system: "hoth" });
  assert.ok(
    s
      .game()
      .digital!.units.filter((u) => ids.includes(u.id))
      .every((u) => u.system === "hoth"),
  );
  s.db.close();
});

test("combat offers healing and rerolls only when they can be used; healing consumes the die", () => {
  const s = active();
  commandPhase(s);
  save(s, (g) => {
    g.digital!.units = [
      { id: "hurt", type: "corvette", system: "naboo", damage: 1 },
      { id: "enemy", type: "assault", system: "naboo", damage: 0 },
    ];
    beginBattle(g, "naboo", "rebels", []);
    const b = g.rules!.battle!;
    b.step = "attack";
    b.rolled = true;
    b.rolls = [{ id: "special", face: 0, color: "red", rerolled: false }];
  });
  assert.ok(!s.snapshot("rebels").availableActions.includes("rulesCombatHeal"));
  assert.ok(
    !s.snapshot("rebels").availableActions.includes("rulesCombatReroll"),
  );
  save(s, (g) => {
    g.rules!.battle!.rolls[0].face = 3;
    g.digital!.leaders.find((l) => l.name === "Лея Органа")!.system = "naboo";
  });
  assert.ok(s.snapshot("rebels").availableActions.includes("rulesCombatHeal"));
  assert.ok(
    s.snapshot("rebels").availableActions.includes("rulesCombatReroll"),
  );
  cmd(s, "rebels", "rulesCombatHeal", { dieId: "special", unitId: "hurt" });
  assert.equal(s.game().digital!.units.find((u) => u.id === "hurt")!.damage, 0);
  assert.ok(!s.snapshot("rebels").availableActions.includes("rulesCombatHeal"));
  assert.ok(
    !s.snapshot("rebels").availableActions.includes("rulesCombatReroll"),
  );
  s.db.close();
});
