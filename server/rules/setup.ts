import { CARD_CATALOG, cardById } from "../../shared/components";
import { SYSTEMS } from "../../shared/catalog";
import { event, need } from "../game";
import type { Game, Seat } from "../types";
import { newDigital } from "../digital";
import type { RuleState, DeckKey } from "./model";
import { shuffle, spawn, giveCard, drawCard } from "./util";
import { sourceId, SYSTEM_DATA } from "./data";
const replaced = new Set([
  "SABOTAGE",
  "GOOD INTEL",
  "SON OF SKYWALKER",
  "CONSTRUCT SUPER STAR DESTROYER",
]);
const GAME_CARDS = CARD_CATALOG.filter(
  (c) => !(c.expansion === "Base" && replaced.has(c.title)),
);
export function prepare(g: Game) {
  need(g.status === "setup" && !g.rules, "PREPARATION_UNAVAILABLE");
  const d = newDigital();
  d.rulesMode = "rules";
  d.units = [];
  d.queue = [];
  d.cards = [];
  d.loyalty = Object.fromEntries(SYSTEMS.map((s) => [s[0], null]));
  d.loyalty.coruscant = "empire";
  const r: RuleState = {
    version: 1,
    setupDone: false,
    decks: {
      empireMission: [],
      rebelsMission: [],
      empireAction: [],
      rebelsAction: [],
      objective: [],
      project: [],
    },
    discards: {
      empireMission: [],
      rebelsMission: [],
      empireAction: [],
      rebelsAction: [],
      objective: [],
      project: [],
    },
    assignments: { empire: [], rebels: [] },
    subjugated: [],
    sabotaged: [],
    destroyedSystems: [],
    captured: {},
    eliminatedLeaders: [],
    tacticDiscard: {},
    scoredObjectives: [],
    objectivePlayedThisCombat: false,
    startingImperial: [],
    startingRebel: [],
    setupReady: [],
    history: [],
  };
  g.digital = d;
  g.rules = r;
  const probes = shuffle(CARD_CATALOG.filter((c) => c.kind === "Зонд"));
  for (const c of probes) {
    const id = sourceId(c.title);
    if (c.tags.includes("Imperial") && r.startingImperial.length < 5) {
      r.startingImperial.push(id);
      if (r.startingImperial.length <= 2) r.subjugated.push(id);
      else d.loyalty[id] = "empire";
    }
    if (c.tags.includes("Rebel") && r.startingRebel.length < 3) {
      r.startingRebel.push(id);
      d.loyalty[id] = "rebels";
    }
  }
  need(
    r.startingImperial.length === 5 && r.startingRebel.length === 3,
    "SETUP_DATA_INCOMPLETE",
  );
  r.startingImperial.push("coruscant");
  const remote = shuffle(
    SYSTEMS.filter((s) => s[4] === "outer").map((s) => s[0]),
  )[0];
  d.probeDeck = shuffle(
    SYSTEMS.map((s) => s[0]).filter(
      (id) => !r.startingImperial.includes(id) && id !== remote,
    ),
  );
  d.probes = [];
  r.startingImperial.forEach((id, i) => {
    spawn(g, "storm", id);
    if (i < 3) {
      spawn(g, "destroyer", id);
      spawn(g, "assault", id);
    }
  });
  for (let i = 0; i < 6; i++) spawn(g, "storm", r.startingImperial[i]);
  for (let i = 0; i < 8; i++) spawn(g, "tie", r.startingImperial[i % 3]);
  for (let i = 0; i < 4; i++) spawn(g, "atst", r.startingImperial[i % 3]);
  for (let i = 0; i < 2; i++) {
    spawn(g, "tank", r.startingImperial[i]);
    spawn(g, "striker", r.startingImperial[i]);
  }
  spawn(g, "atat", r.startingImperial[0]);
  spawn(g, "unfinished", remote);
  spawn(g, "storm", remote);
  for (let i = 0; i < 4; i++) spawn(g, "tie", remote);
  d.queue.push({
    id: crypto.randomUUID(),
    type: "deathstar",
    seat: "empire",
    remaining: 3,
  });
  for (const [type, n] of Object.entries({
    xwing: 1,
    ywing: 1,
    uwing: 1,
    transport: 1,
    corvette: 1,
    trooper: 5,
    speeder: 2,
    vanguard: 1,
  }))
    for (let i = 0; i < n; i++) spawn(g, type, "base");
  for (const seat of ["empire", "rebels"] as Seat[]) {
    const missions = GAME_CARDS.filter(
      (c) => c.seat === seat && c.kind === "Задание",
    );
    const starting = missions.filter((c) => c.tags.includes("Starting"));
    for (const c of starting) giveCard(g, seat, c.id);
    need(starting.length === 4, "STARTING_MISSIONS_INVALID");
    r.decks[`${seat}Mission`] = shuffle(
      missions
        .filter(
          (c) =>
            !c.tags.includes("Starting") &&
            (c.tags.includes("VaderIcon") ||
              c.tags.some((t) => t.startsWith("Leader:"))),
        )
        .map((c) => c.id),
    );
    const actions = GAME_CARDS.filter(
      (c) => c.seat === seat && c.kind === "Действие",
    );
    for (const c of shuffle(
      actions.filter((c) => c.tags.includes("Starting")),
    ).slice(0, 2))
      giveCard(g, seat, c.id);
    r.decks[`${seat}Action`] = shuffle(
      actions.filter((c) => !c.tags.includes("Starting")).map((c) => c.id),
    );
    for (let i = 0; i < 2; i++) drawCard(g, `${seat}Mission`, seat);
  }
  r.decks.project = shuffle(
    GAME_CARDS.filter((c) => c.kind === "Проект").map((c) => c.id),
  );
  for (const stage of ["I", "II", "III"]) {
    const cards = CARD_CATALOG.filter(
      (c) => c.kind === "Цель" && c.tags.includes(stage),
    );
    const plans = cards.find(
      (c) => c.title.toUpperCase() === "DEATH STAR PLANS",
    );
    const selected = shuffle(cards.filter((c) => c !== plans)).slice(
      0,
      plans && stage !== "I" ? 4 : 5,
    );
    if (plans && stage !== "I") selected.push(plans);
    need(selected.length === 5, "OBJECTIVE_DECK_INVALID");
    r.decks.objective.push(...shuffle(selected).map((c) => c.id));
  }
  drawCard(g, "objective", "rebels");
  g.settings = {
    ...g.settings,
    forces: "Рассвет Империи",
    missions: "Набор с символом Вейдера и портретами командиров",
    combat: "Кинематографический",
    preparation:
      "Автоматическая подготовка по справочнику и дополнению. Проверьте дислокацию, Альянс выбирает тайную базу.",
    version: g.settings.version + 1,
    approvals: [],
  };
  event(
    g,
    "rebels",
    "rules:prepared",
    "Подготовлены стороны, закрытые колоды, начальные силы и руки",
  );
}
export function validateSetup(g: Game) {
  const d = g.digital!,
    r = g.rules!;
  need(d.base && d.probeDeck.includes(d.base), "BASE_UNAVAILABLE");
  for (const id of r.startingImperial)
    need(
      d.units.some((u) => u.system === id && u.type === "storm"),
      "IMPERIAL_GARRISON_REQUIRED",
    );
  const outside = [
    ...new Set(
      d.units
        .filter(
          (u) =>
            u.system !== "base" &&
            [
              "trooper",
              "speeder",
              "vanguard",
              "xwing",
              "ywing",
              "uwing",
              "transport",
              "corvette",
            ].includes(u.type),
        )
        .map((u) => u.system),
    ),
  ];
  need(outside.length <= 1, "ONE_REBEL_START_SYSTEM");
  need(
    outside.every(
      (id) =>
        !d.units.some(
          (u) =>
            u.system === id &&
            ["storm", "tie", "destroyer", "assault"].includes(u.type),
        ),
    ),
    "ENEMY_IN_START_SYSTEM",
  );
  d.probeDeck = d.probeDeck.filter((id) => id !== d.base);
  r.setupDone = true;
}
