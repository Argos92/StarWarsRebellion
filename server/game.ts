import { applyRule, ruleActions, rulesView } from "./rules/index";
import {
  newDigital,
  digitalActions,
  applyDigital,
  digitalView,
} from "./digital.ts";
import { randomUUID } from "node:crypto";
import { type Game, type Seat, type Command, other, seats } from "./types.ts";
export class Problem extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
export function need(ok: unknown, code = "INVALID_ACTION"): asserts ok {
  if (!ok) throw new Problem(code);
}
export function text(v: unknown, max = 6000): string {
  need(
    typeof v === "string" && v.trim().length > 0 && v.length <= max,
    "INVALID_TEXT",
  );
  return v;
}
export function seat(v: unknown): Seat {
  need(seats.includes(v as Seat), "INVALID_SEAT");
  return v as Seat;
}
export function initial(): Game {
  return {
    digital: newDigital(),
    id: randomUUID(),
    revision: 0,
    status: "waiting",
    joined: [],
    settings: {
      edition: "FAQ EN v2.0 → справочник → правила; правила дополнения",
      forces: "Рассвет Империи (шаблон прототипа)",
      missions: "С дополнением",
      combat: "Кинематографический",
      preparation: "",
      approvals: [],
      version: 1,
    },
    turn: "rebels",
    round: 1,
    checkpoints: [],
    windows: [],
    events: [],
    markers: [],
    rulings: [],
    effects: [],
    movements: [],
    lastSeen: {},
  };
}
export function event(
  g: Game,
  s: Seat,
  kind: string,
  value: string,
  data?: Record<string, unknown>,
) {
  const e = {
    id: g.events.length + 1,
    at: new Date().toISOString(),
    actor: s,
    kind,
    text: value,
    data,
  };
  g.events.push(e);
  return e.id;
}
export function baseActions(g: Game, s: Seat): string[] {
  if (g.status === "finished") return [];
  if (g.status === "waiting") return [];
  if (g.status === "setup")
    return [
      "settings",
      "approveSettings",
      ...(g.settings.approvals.length === 2 ? ["start"] : []),
    ];
  const a = ["note", "ruling", "approveRuling", "marker", "closeMarker"];
  if (g.window?.status === "open") return [...a, "choice", "cancelChoice"];
  if (g.turn !== s) return a;
  if (g.window?.status === "resolution") return [...a, "resolution"];
  return [
    ...a,
    "checkpoint",
    "openChoice",
    "round",
    "effect",
    "updateEffect",
    "movement",
    "reviewMovement",
    "proposeResult",
    ...(g.result && g.result.proposer !== s
      ? ["confirmResult", "rejectResult"]
      : []),
  ];
}
export function actions(g: Game, s: Seat): string[] {
  if (g.rules)
    return [
      ...(g.status === "finished"
        ? []
        : ["note", "ruling", "approveRuling", "marker", "closeMarker"]),
      ...ruleActions(g, s),
    ];
  return [
    ...baseActions(g, s).filter((a) => !g.digital || a !== "round"),
    ...(g.digital ? digitalActions(g, s) : []),
    ...(g.status === "setup" ? ["rulesPrepare"] : []),
  ];
}
export function apply(g: Game, s: Seat, c: Command) {
  if (c.type === "rulesPrepare" || (g.rules && c.type.startsWith("rules"))) {
    need(actions(g, s).includes(c.type), "ACTION_UNAVAILABLE");
    return applyRule(g, s, c);
  }
  if (g.rules) need(actions(g, s).includes(c.type), "ACTION_UNAVAILABLE");
  if (g.digital && digitalActions(g, s).includes(c.type))
    return applyDigital(g, s, c);
  const p = c.payload;
  need(actions(g, s).includes(c.type), "ACTION_UNAVAILABLE");
  switch (c.type) {
    case "settings":
      g.settings = {
        edition: text(p.edition, 1000),
        forces: text(p.forces, 1000),
        missions: text(p.missions, 1000),
        combat: text(p.combat, 1000),
        preparation: text(p.preparation),
        version: g.settings.version + 1,
        approvals: [],
      };
      event(g, s, "settings", "Предложена новая редакция подготовки", {
        version: g.settings.version,
      });
      break;
    case "approveSettings":
      need(g.settings.preparation.trim(), "PREPARATION_REQUIRED");
      need(p.version === g.settings.version, "SETTINGS_VERSION");
      need(!g.settings.approvals.includes(s), "ALREADY_CONFIRMED");
      g.settings.approvals.push(s);
      event(g, s, "settings", "Подготовка подтверждена", {
        version: g.settings.version,
      });
      break;
    case "start":
      need(g.digital?.base, "BASE_REQUIRED");
      need(g.settings.approvals.length === 2, "SETUP_NOT_APPROVED");
      g.status = "active";
      g.turn = seat(p.next ?? "rebels");
      event(g, s, "start", "Подготовка завершена. Партия началась.");
      break;
    case "checkpoint": {
      need(
        !g.checkpoints.some((x) => !x.closed && x.parentId),
        "CHILD_CHECKPOINT_OPEN",
      );
      if (p.parentId)
        need(
          g.checkpoints.some((x) => x.id === p.parentId && !x.closed),
          "PARENT_NOT_OPEN",
        );
      if (!p.parentId) g.checkpoints.forEach((x) => (x.closed = true));
      const cp = {
        id: randomUUID(),
        phase: text(p.phase, 200),
        text: text(p.text),
        parentId: p.parentId,
        closed: false,
      };
      g.checkpoints.push(cp);
      g.turn = seat(p.next);
      event(g, s, "checkpoint", cp.text, {
        phase: cp.phase,
        checkpointId: cp.id,
        next: g.turn,
      });
      break;
    }
    case "openChoice": {
      const cp = g.checkpoints.findLast((x) => !x.closed);
      need(cp, "CHECKPOINT_REQUIRED");
      g.window = {
        id: randomUUID(),
        title: text(p.title, 200),
        checkpointId: cp.id,
        author: s,
        resolver: seat(p.resolver),
        returnTurn: g.turn,
        values: {},
        cancel: [],
        status: "open",
      };
      event(g, s, "choiceOpened", g.window.title, { windowId: g.window.id });
      break;
    }
    case "choice": {
      const w = g.window;
      need(w?.status === "open" && p.windowId === w.id, "WINDOW_CLOSED");
      need(!w.values[s], "CHOICE_LOCKED");
      w.values[s] = text(p.value, 1000);
      w.cancel = [];
      event(g, s, "choiceSubmitted", "Закрытый выбор подтверждён", {
        windowId: w.id,
      });
      if (w.values.empire && w.values.rebels) {
        w.status = "resolution";
        g.turn = w.resolver;
        event(
          g,
          s,
          "choicesRevealed",
          "Оба выбора раскрыты. Требуется разрешение.",
          { windowId: w.id, empire: w.values.empire, rebels: w.values.rebels },
        );
      }
      break;
    }
    case "cancelChoice": {
      const w = g.window;
      need(w?.status === "open" && p.windowId === w.id, "WINDOW_CLOSED");
      need(!w.cancel.includes(s), "ALREADY_CONFIRMED");
      w.cancel.push(s);
      if (
        (Object.keys(w.values).length === 0 && s === w.author) ||
        w.cancel.length === 2
      ) {
        w.status = "cancelled";
        g.windows.push(w);
        g.turn = w.returnTurn;
        g.window = undefined;
        event(g, s, "choiceCancelled", "Окно отменено без раскрытия", {
          windowId: w.id,
        });
      } else
        event(g, s, "cancelRequested", "Запрошена отмена окна", {
          windowId: w.id,
        });
      break;
    }
    case "resolution": {
      const w = g.window;
      need(w?.status === "resolution" && w.id === p.windowId, "WINDOW_CLOSED");
      event(g, s, "resolution", text(p.text), {
        windowId: w.id,
        ability: p.ability ? text(p.ability, 1000) : "",
        complete: !!p.complete,
      });
      if (p.complete) {
        w.status = "resolved";
        g.windows.push(w);
        g.window = undefined;
        g.turn = w.returnTurn;
        const cp = g.checkpoints.find((x) => x.id === w.checkpointId);
        if (cp?.parentId) cp.closed = true;
      } else g.turn = seat(p.next);
      break;
    }
    case "round":
      need(
        !g.checkpoints.some((x) => x.parentId && !x.closed),
        "CHILD_CHECKPOINT_OPEN",
      );
      g.round++;
      g.turn = seat(p.next);
      event(g, s, "round", `Начат раунд ${g.round}`);
      break;
    case "note":
      event(
        g,
        s,
        "note",
        text(p.text),
        p.roll
          ? {
              roll: {
                original: text(p.roll.original, 500),
                adjustment: text(p.roll.adjustment, 500),
                total: text(p.roll.total, 500),
                reason: text(p.roll.reason, 1000),
              },
            }
          : undefined,
      );
      break;
    case "marker": {
      const id = randomUUID();
      const eid = event(g, s, "marker", text(p.title, 200), {
        markerId: id,
        location: text(p.location, 200),
      });
      g.markers.push({
        id,
        title: p.title,
        location: p.location,
        active: true,
        createdEvent: eid,
      });
      break;
    }
    case "closeMarker": {
      const m = g.markers.find((x) => x.id === p.id && x.active);
      need(m, "NOT_FOUND");
      need(!g.rules || !m.sourceCardId, "USE_TARGET_REMOVAL");
      m.active = false;
      m.closedEvent = event(
        g,
        s,
        "markerClosed",
        `Закрыта отметка: ${m.title}`,
        { markerId: m.id },
      );
      break;
    }
    case "ruling": {
      if (p.supersedes)
        need(
          g.rulings.some((x) => x.id === p.supersedes),
          "NOT_FOUND",
        );
      const r = {
        id: randomUUID(),
        text: text(p.text),
        source: text(p.source, 1000),
        edition: text(p.edition, 300),
        page: text(p.page, 50),
        quote: text(p.quote),
        alternative: text(p.alternative),
        conclusion: text(p.conclusion),
        supersedes: p.supersedes,
        approvals: [s],
      };
      g.rulings.push(r);
      event(g, s, "ruling", r.text, { ...r, rulingId: r.id });
      break;
    }
    case "approveRuling": {
      const r = g.rulings.find((x) => x.id === p.id);
      need(r, "NOT_FOUND");
      need(!r.approvals.includes(s), "ALREADY_CONFIRMED");
      r.approvals.push(s);
      event(g, s, "rulingApproved", "Трактовка согласована", {
        rulingId: r.id,
      });
      break;
    }
    case "effect": {
      const e = {
        id: randomUUID(),
        cards: text(p.cards, 1000),
        phase: text(p.phase, 200),
        trigger: text(p.trigger),
        ability: text(p.ability),
        target: text(p.target, 200),
        timing: text(p.timing, 1000),
        result: text(p.result),
        status: "Заявлено",
        returnPhase: p.returnPhase ? text(p.returnPhase, 200) : "",
        round: g.round,
      };
      g.effects.push(e);
      event(g, s, "effect", e.ability, { effectId: e.id });
      break;
    }
    case "updateEffect": {
      const e = g.effects.find((x) => x.id === p.id);
      need(e, "NOT_FOUND");
      need(
        [
          "Заявлено",
          "Ожидает ответ",
          "Применено",
          "Отменено",
          "Отложено",
        ].includes(p.status),
        "INVALID_STATUS",
      );
      if (p.status === "Отложено") e.returnPhase = text(p.returnPhase, 200);
      e.status = p.status;
      e.result = text(p.result);
      event(g, s, "effectUpdated", e.result, {
        effectId: e.id,
        status: e.status,
      });
      break;
    }
    case "movement": {
      need(
        Array.isArray(p.sources) &&
          p.sources.length > 0 &&
          p.sources.length <= 20,
        "SOURCES_REQUIRED",
      );
      const sources = p.sources.map((x: any) => {
        for (const key of ["adjacency", "leader", "transport", "capacity"])
          need(
            ["Проверено", "Требует согласования", "Не применяется"].includes(
              x.checks?.[key],
            ),
            "CHECK_REQUIRED",
          );
        return {
          system: text(x.system, 200),
          units: text(x.units, 1000),
          cargo: text(x.cargo, 1000),
          leaders: text(x.leaders, 500),
          checks: x.checks,
          secret: !!x.secret,
          status: "Заявлено",
        };
      });
      need(
        ["Перемещение", "Отступление", "Размещение", "Эффект"].includes(p.kind),
        "INVALID_KIND",
      );
      const m = {
        id: randomUUID(),
        kind: p.kind,
        target: text(p.target, 200),
        reason: text(p.reason),
        exception: typeof p.exception === "string" ? p.exception : "",
        sources,
        consequences: text(p.consequences),
        author: s,
      };
      g.movements.push(m);
      event(g, s, "movement", "Заявлено движение", { movementId: m.id });
      break;
    }
    case "reviewMovement": {
      const m = g.movements.find((x) => x.id === p.id);
      need(m && m.author !== s, "NOT_FOUND");
      need(
        Number.isInteger(p.index) &&
          m.sources[p.index] &&
          !m.sources[p.index].secret,
        "NOT_FOUND",
      );
      need(m.sources[p.index].status === "Заявлено", "ALREADY_REVIEWED");
      need(["Подтверждено", "Отклонено"].includes(p.status), "INVALID_STATUS");
      m.sources[p.index].status = p.status;
      event(g, s, "movementReviewed", text(p.text), {
        movementId: m.id,
        index: p.index,
        status: p.status,
      });
      break;
    }
    case "proposeResult":
      need(
        !g.movements.some((m) =>
          m.sources.some((x) => x.status === "Заявлено" && !x.secret),
        ) &&
          !g.rulings.some((r) => r.approvals.length < 2) &&
          !g.effects.some((e) => !["Применено", "Отменено"].includes(e.status)),
        "OPEN_QUESTIONS",
      );
      g.result = {
        winner: seat(p.winner),
        text: text(p.text),
        proposer: s,
        confirmed: false,
      };
      g.turn = other(s);
      event(g, s, "resultProposed", g.result.text, { winner: g.result.winner });
      break;
    case "confirmResult":
      need(g.result && g.result.proposer !== s, "INVALID_ACTION");
      g.result.confirmed = true;
      g.status = "finished";
      event(g, s, "finished", "Итог партии подтверждён", {
        winner: g.result.winner,
      });
      break;
    case "rejectResult":
      need(g.result && g.result.proposer !== s, "INVALID_ACTION");
      event(g, s, "resultRejected", text(p.text));
      g.result = undefined;
      g.turn = other(s);
      break;
    default:
      throw new Problem("UNKNOWN_COMMAND");
  }
  g.revision++;
}
export function view(g: Game, s: Seat) {
  const copy = structuredClone(g);
  if (g.rules) copy.rules = rulesView(g, s);
  if (g.digital) copy.digital = digitalView(g.digital, s);
  if (g.rules && copy.digital)
    copy.digital.leaders = copy.digital.leaders.filter(
      (l) => !g.rules!.eliminatedLeaders.includes(l.id),
    );
  const redact = (w: NonNullable<Game["window"]>) => {
    if (w.status === "open" || w.status === "cancelled") {
      const own = w.status === "open" ? w.values[s] : undefined;
      w.values = own ? { [s]: own } : {};
    }
    return w;
  };
  const statuses = g.window
    ? { empire: !!g.window.values.empire, rebels: !!g.window.values.rebels }
    : null;
  if (copy.window) redact(copy.window);
  copy.windows = copy.windows.map(redact);
  copy.movements = copy.movements.map((m) => ({
    ...m,
    sources: m.sources.filter((x) => !x.secret || m.author === s),
  }));
  return {
    ...copy,
    seat: s,
    availableActions: actions(g, s),
    submitted: statuses,
  };
}
