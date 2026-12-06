import { cardById } from "../shared/components.ts";
import { randomInt, randomUUID } from "node:crypto";
import type { Game, Seat, Command } from "./types.ts";
import { other } from "./types.ts";
import { need, text, event } from "./game.ts";
import { SYSTEMS, UNIT_TYPES } from "../shared/catalog.ts";
export { SYSTEMS, UNIT_TYPES } from "../shared/catalog.ts";
export type Unit = { id: string; type: string; system: string; damage: number };
export type Leader = {
  id: string;
  name: string;
  seat: Seat;
  system: string | null;
  mission?: string;
};
export type Digital = {
  phase: "assignment" | "command" | "refresh";
  time: number;
  reputation: number;
  base: string | null;
  baseRevealed: boolean;
  units: Unit[];
  leaders: Leader[];
  loyalty: Record<string, Seat | null>;
  passed: Seat[];
  ready: Seat[];
  probes: string[];
  probeDeck: string[];
  queue: { id: string; type: string; seat: Seat; remaining: number }[];
  dice: {
    id: string;
    seat: Seat;
    label: string;
    red: string[];
    black: string[];
    green: string[];
  }[];
  cards: {
    id: string;
    seat: Seat;
    title: string;
    text: string;
    kind: string;
    played: boolean;
    catalogId?: string;
  }[];
  rulesMode: "sandbox" | "rules";
};
export function newDigital(): Digital {
  const d: Digital = {
    phase: "assignment",
    time: 1,
    reputation: 14,
    base: null,
    baseRevealed: false,
    units: [],
    leaders: [],
    loyalty: {},
    passed: [],
    ready: [],
    probes: [],
    probeDeck: [],
    queue: [],
    dice: [],
    cards: [],
    rulesMode: "sandbox",
  };
  for (const [id] of SYSTEMS) d.loyalty[id] = null;
  for (const id of [
    "coruscant",
    "corellia",
    "mandalore",
    "saleucami",
    "nalhutta",
  ])
    d.loyalty[id] = "empire";
  for (const id of ["moncalamari", "ryloth", "naboo"]) d.loyalty[id] = "rebels";
  const spawn = (type: string, system: string, n: number) => {
    for (let i = 0; i < n; i++)
      d.units.push({ id: randomUUID(), type, system, damage: 0 });
  };
  const positions = ["coruscant", "corellia", "mandalore"];
  positions.forEach((s, i) => {
    spawn("destroyer", s, 1);
    spawn("assault", s, 1);
    spawn("storm", s, 4);
    spawn("tie", s, i === 0 ? 4 : 2);
    spawn("atst", s, i === 0 ? 2 : 1);
  });
  spawn("tank", "coruscant", 2);
  spawn("atat", "corellia", 1);
  spawn("striker", "mandalore", 2);
  spawn("unfinished", "endor", 1);
  spawn("storm", "endor", 1);
  spawn("tie", "endor", 4);
  d.queue.push({
    id: randomUUID(),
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
    spawn(type, "base", n);
  for (const [s, names] of Object.entries({
    empire: [
      "Дарт Вейдер",
      "Император Палпатин",
      "Гранд-мофф Таркин",
      "Генерал Тагге",
    ],
    rebels: ["Мон Мотма", "Лея Органа", "Джан Додонна", "Генерал Риекан"],
  }))
    for (const name of names)
      d.leaders.push({ id: randomUUID(), name, seat: s as Seat, system: null });
  d.probeDeck = SYSTEMS.map((x) => x[0]).filter(
    (x) => d.loyalty[x] !== "empire" && x !== "endor",
  );
  for (let i = d.probeDeck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [d.probeDeck[i], d.probeDeck[j]] = [d.probeDeck[j], d.probeDeck[i]];
  }
  return d;
}
const system = (x: unknown) => {
  need(x === "base" || SYSTEMS.some((s) => s[0] === x), "INVALID_SYSTEM");
  return x as string;
};
const ownLeader = (d: Digital, s: Seat, id: string) => {
  const l = d.leaders.find((l) => l.id === id && l.seat === s);
  need(l, "LEADER_NOT_FOUND");
  return l;
};
export function digitalActions(g: Game, s: Seat) {
  if (g.status === "setup")
    return [
      ...(s === "rebels" ? ["setBase"] : []),
      "setupUnit",
      "addCatalogCard",
    ];
  if (g.status !== "active") return [];
  const d = g.digital!;
  const a = ["rollDice", "addCard", "addCatalogCard", "playCard"];
  if (d.phase === "assignment" && !d.ready.includes(s))
    a.push("assignLeader", "ready");
  if (d.phase === "command" && g.turn === s && !g.window)
    a.push(
      "activate",
      "pass",
      "loyalty",
      "queueUnit",
      "damageUnit",
      ...(s === "rebels" ? ["relocateBase"] : []),
      "adjustTracks",
      ...(s === "empire" ? ["drawProbe"] : []),
      "deployUnit",
    );
  if (d.phase === "refresh" && !d.ready.includes(s)) a.push("refreshReady");
  return a;
}
export function applyDigital(g: Game, s: Seat, c: Command) {
  need(digitalActions(g, s).includes(c.type), "ACTION_UNAVAILABLE");
  const d = g.digital!,
    p = c.payload;
  let log = "";
  let publicData: Record<string, unknown> | undefined;
  switch (c.type) {
    case "setBase":
      need(s === "rebels", "FORBIDDEN");
      {
        const target = system(p.system);
        need(
          target !== "base" &&
            !d.units.some(
              (u) =>
                u.system === target && UNIT_TYPES[u.type].seat === "empire",
            ),
          "BASE_UNAVAILABLE",
        );
        d.base = target;
        log = "Альянс выбрал расположение тайной базы";
        g.settings.approvals = [];
      }
      break;
    case "setupUnit": {
      const ids = p.units ?? [p.id];
      need(
        Array.isArray(ids) &&
          ids.length > 0 &&
          ids.length <= 100 &&
          new Set(ids).size === ids.length,
        "INVALID_UNITS",
      );
      const selected = ids.map((id: string) => {
        const u = d.units.find((x) => x.id === id);
        need(u && UNIT_TYPES[u.type].seat === s, "UNIT_NOT_FOUND");
        return u;
      });
      const target = system(p.system);
      need(target !== "base" || s === "rebels", "INVALID_SYSTEM");
      for (const u of selected) u.system = target;
      g.settings.approvals = [];
      log = "Изменена стартовая дислокация";
      break;
    }
    case "assignLeader": {
      const l = ownLeader(d, s, p.leaderId);
      need(!l.system, "LEADER_USED");
      l.mission = p.mission ? text(p.mission, 1000) : undefined;
      log = "Распределение командиров обновлено";
      break;
    }
    case "ready":
      need(s !== "rebels" || d.base, "BASE_REQUIRED");
      d.ready.push(s);
      log = "Распределение завершено";
      if (d.ready.length === 2) {
        d.phase = "command";
        d.ready = [];
        g.turn = "rebels";
        log = "Началась фаза приказов";
      }
      break;
    case "activate": {
      const l = ownLeader(d, s, p.leaderId);
      need(!l.system, "LEADER_USED");
      const target = system(p.system);
      need(target !== "base" || s === "rebels", "INVALID_SYSTEM");
      need(
        Array.isArray(p.units) && new Set(p.units).size === p.units.length,
        "INVALID_UNITS",
      );
      const moved = p.units.map((id: string) => {
        const u = d.units.find(
          (x) => x.id === id && UNIT_TYPES[x.type].seat === s,
        );
        need(u, "UNIT_NOT_FOUND");
        need(
          !d.leaders.some((x) => x.seat === s && x.system === u.system),
          "SOURCE_HAS_LEADER",
        );
        need(!UNIT_TYPES[u.type].immobile, "IMMOBILE_UNIT");
        return u;
      });
      // This is explicitly a free-placement simulator: topology is not used as a rules oracle.
      const capacity = moved.reduce(
          (n: number, u: Unit) => n + UNIT_TYPES[u.type].capacity,
          0,
        ),
        cargo = moved.filter((u: Unit) => UNIT_TYPES[u.type].carry).length;
      need(cargo <= capacity, "CAPACITY_EXCEEDED");
      moved.forEach((u: Unit) => (u.system = target));
      l.system = target;
      l.mission = undefined;
      d.passed = [];
      g.turn = other(s);
      log = `${l.name}: активация ${target === "base" ? "базы Альянса" : SYSTEMS.find((x) => x[0] === target)?.[1]}`;
      publicData = { system: target, count: moved.length };
      if (
        s === "empire" &&
        target === d.base &&
        moved.some((u: Unit) => UNIT_TYPES[u.type].theater === "ground")
      ) {
        d.baseRevealed = true;
        event(g, s, "baseRevealed", "База Альянса обнаружена", {
          system: target,
        });
      }
      break;
    }
    case "pass":
      need(!d.passed.includes(s), "ALREADY_PASSED");
      d.passed.push(s);
      g.turn = other(s);
      log = "Пас";
      if (d.passed.length === 2) {
        d.phase = "refresh";
        d.ready = [];
        log = "Оба игрока спасовали. Фаза обновления.";
      }
      break;
    case "refreshReady":
      d.ready.push(s);
      log = "Обновление подтверждено";
      if (d.ready.length === 2) {
        d.time++;
        g.round++;
        d.phase = "assignment";
        d.ready = [];
        d.passed = [];
        for (const l of d.leaders) {
          l.system = null;
          l.mission = undefined;
        }
        d.queue.forEach((q) => (q.remaining = Math.max(0, q.remaining - 1)));
        for (let i = 0; i < 2; i++) {
          const probe = d.probeDeck.pop();
          if (probe) d.probes.push(probe);
        }
        log = `Раунд ${g.round}: командиры возвращены, производство продвинуто, Империя получила зонды`;
        if (d.time >= d.reputation) {
          g.status = "finished";
          g.result = {
            winner: "rebels",
            text: "Маркер времени достиг репутации Альянса",
            proposer: s,
            confirmed: true,
          };
        }
      }
      break;
    case "loyalty": {
      const target = system(p.system);
      need(target !== "base", "INVALID_SYSTEM");
      need(
        p.loyalty === null || p.loyalty === "empire" || p.loyalty === "rebels",
        "INVALID_SEAT",
      );
      d.loyalty[target] = p.loyalty;
      log = `Лояльность системы изменена: ${SYSTEMS.find((x) => x[0] === target)?.[1]}`;
      break;
    }
    case "queueUnit": {
      const type = UNIT_TYPES[p.unitType];
      need(type && type.seat === s, "INVALID_UNIT");
      d.queue.push({
        id: randomUUID(),
        type: p.unitType,
        seat: s,
        remaining: type.build,
      });
      log = `В производство: ${type.name}`;
      break;
    }
    case "deployUnit": {
      const q = d.queue.find(
        (x) => x.id === p.id && x.seat === s && x.remaining === 0,
      );
      need(q, "NOT_READY");
      const target = system(p.system);
      need(
        d.loyalty[target] === s || (s === "rebels" && target === "base"),
        "LOYAL_SYSTEM_REQUIRED",
      );
      need(
        !d.units.some(
          (x) => x.system === target && UNIT_TYPES[x.type].seat !== s,
        ),
        "ENEMY_PRESENT",
      );
      d.units.push({
        id: randomUUID(),
        type: q.type,
        system: target,
        damage: 0,
      });
      d.queue = d.queue.filter((x) => x.id !== q.id);
      log = `Дислоцирован: ${UNIT_TYPES[q.type].name}`;
      break;
    }
    case "damageUnit": {
      const u = d.units.find(
        (x) => x.id === p.id && UNIT_TYPES[x.type].seat === s,
      );
      need(u, "UNIT_NOT_FOUND");
      need(
        Number.isInteger(p.damage) && p.damage >= 0 && p.damage <= 99,
        "INVALID_DAMAGE",
      );
      u.damage = p.damage;
      if (u.damage >= UNIT_TYPES[u.type].health) {
        d.units = d.units.filter((x) => x.id !== u.id);
        log = `Уничтожен: ${UNIT_TYPES[u.type].name}`;
      } else log = `Урон: ${UNIT_TYPES[u.type].name} — ${u.damage}`;
      if (u.system === "base" && !d.baseRevealed)
        log = "Альянс обновил состояние скрытых отрядов";
      break;
    }
    case "relocateBase":
      need(s === "rebels", "FORBIDDEN");
      {
        const target = system(p.system);
        need(
          target !== "base" &&
            !d.units.some(
              (u) =>
                u.system === target && UNIT_TYPES[u.type].seat === "empire",
            ),
          "BASE_UNAVAILABLE",
        );
        d.base = target;
        d.baseRevealed = false;
        log = "Альянс переместил тайную базу";
      }
      break;
    case "adjustTracks":
      need(
        Number.isInteger(p.time) &&
          p.time >= 1 &&
          p.time <= 16 &&
          Number.isInteger(p.reputation) &&
          p.reputation >= 1 &&
          p.reputation <= 16,
        "INVALID_TRACK",
      );
      d.time = p.time;
      d.reputation = p.reputation;
      log = text(p.reason);
      break;
    case "drawProbe":
      need(s === "empire", "FORBIDDEN");
      {
        const probe = d.probeDeck.pop();
        need(probe, "DECK_EMPTY");
        d.probes.push(probe);
        log = "Империя получила карту зонда";
      }
      break;
    case "rollDice": {
      const roll = (n: any, color: string) => {
        need(
          Number.isInteger(n) && n >= 0 && n <= (color === "green" ? 3 : 5),
          "INVALID_DICE",
        );
        const faces =
          color === "green"
            ? ["·", "·", "·", "·", "✦", "✦"]
            : ["·", "·", "●", "●", "✦", "◆"];
        return Array.from({ length: n }, () => faces[randomInt(6)]);
      };
      const dice = {
        id: randomUUID(),
        seat: s,
        label: text(p.label, 200),
        red: roll(p.red, "red"),
        black: roll(p.black, "black"),
        green: roll(p.green, "green"),
      };
      need(
        dice.red.length + dice.black.length + dice.green.length > 0,
        "NO_DICE",
      );
      d.dice.push(dice);
      if (d.dice.length > 50) d.dice.shift();
      log = `Бросок: ${dice.label}`;
      publicData = dice;
      break;
    }
    case "addCatalogCard": {
      const card = cardById(p.catalogId);
      need(
        card && card.seat === s && card.kind !== "Зонд",
        "CARD_NOT_AVAILABLE",
      );
      need(!d.cards.some((c) => c.catalogId === card.id), "CARD_ALREADY_TAKEN");
      d.cards.push({
        id: randomUUID(),
        catalogId: card.id,
        seat: s,
        title: card.title,
        text: "Текст и свойства — на оригинальном изображении карты. Применение эффекта вручную.",
        kind: card.kind,
        played: false,
      });
      log = "В личную руку добавлена карта из каталога";
      break;
    }
    case "addCard":
      need(
        ["Задание", "Цель", "Действие", "Тактика", "Проект"].includes(p.kind),
        "INVALID_KIND",
      );
      d.cards.push({
        id: randomUUID(),
        seat: s,
        title: text(p.title, 200),
        text: text(p.text),
        kind: p.kind,
        played: false,
      });
      log = "В личную руку добавлена карта";
      break;
    case "playCard": {
      const card = d.cards.find(
        (x) => x.id === p.id && x.seat === s && !x.played,
      );
      need(card, "CARD_NOT_FOUND");
      card.played = true;
      log = `${card.kind}: ${card.title}`;
      publicData = { text: card.text };
      break;
    }
  }
  event(g, s, `digital:${c.type}`, log, publicData);
  g.revision++;
}
export function digitalView(d: Digital, s: Seat) {
  const copy = structuredClone(d);
  if (s !== "rebels" && !d.baseRevealed) copy.base = null;
  if (s !== "empire") {
    copy.probes = [];
    copy.probeDeck = [];
  } else copy.probeDeck = [];
  copy.units = copy.units.filter(
    (u) => u.system !== "base" || s === "rebels" || d.baseRevealed,
  );
  if (d.baseRevealed && d.base)
    copy.units = copy.units.map((u) =>
      u.system === "base" ? { ...u, system: d.base! } : u,
    );
  copy.cards = copy.cards.filter((c) => c.seat === s || c.played);
  copy.leaders = copy.leaders.map((l) =>
    l.seat === s ? l : { ...l, mission: undefined },
  );
  return copy;
}
