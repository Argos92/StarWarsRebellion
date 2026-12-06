import type { Game, Seat } from "../server/types";
import { SYSTEMS, UNIT_TYPES } from "./catalog";
export const setupSystemName = (id: string) =>
  id === "base"
    ? "База Альянса"
    : (SYSTEMS.find((s) => s[0] === id)?.[1] ?? id);
export function setupDestinations(g: Game, seat: Seat): string[] {
  const d = g.digital!;
  if (!g.rules)
    return [
      ...(seat === "rebels" ? ["base"] : []),
      ...SYSTEMS.map((s) => s[0]),
    ];
  if (seat === "empire") return g.rules.startingImperial;
  return [
    "base",
    ...SYSTEMS.map((s) => s[0]).filter(
      (id) =>
        !d.units.some(
          (u) => u.system === id && UNIT_TYPES[u.type].seat === "empire",
        ),
    ),
  ];
}
export function baseCandidates(g: Game): string[] {
  const d = g.digital!,
    reserved = g.rules?.startingImperial ?? [];
  return SYSTEMS.map((s) => s[0]).filter(
    (id) =>
      !reserved.includes(id) &&
      d.loyalty[id] !== "empire" &&
      !d.units.some(
        (u) => u.system === id && UNIT_TYPES[u.type].seat === "empire",
      ) &&
      (!g.rules || !g.rules.destroyedSystems.includes(id)),
  );
}
export function setupUnitLocked(g: Game, id: string) {
  if (!g.rules) return false;
  const u = g.digital!.units.find((u) => u.id === id);
  if (!u) return true;
  const construction = g.digital!.units.find((u) => u.type === "unfinished");
  return (
    u.type === "unfinished" ||
    (UNIT_TYPES[u.type].seat === "empire" && u.system === construction?.system)
  );
}
export function setupIssues(
  g: Game,
  seat: Seat,
): { code: string; text: string }[] {
  const d = g.digital!,
    r = g.rules;
  if (!r) return [];
  const issues: { code: string; text: string }[] = [];
  if (seat === "empire") {
    const empty = r.startingImperial.filter(
      (id) => !d.units.some((u) => u.system === id && u.type === "storm"),
    );
    if (empty.length)
      issues.push({
        code: "IMPERIAL_GARRISON_REQUIRED",
        text:
          "Оставьте хотя бы одного штурмовика в каждой стартовой системе: " +
          empty.map(setupSystemName).join(", "),
      });
  } else {
    if (!d.base)
      issues.push({ code: "BASE_REQUIRED", text: "Выберите тайную базу." });
    else if (!baseCandidates(g).includes(d.base))
      issues.push({
        code: "BASE_UNAVAILABLE",
        text: "Выбранная база недоступна. Выберите другую систему.",
      });
    const outside = [
      ...new Set(
        d.units
          .filter(
            (u) => UNIT_TYPES[u.type].seat === "rebels" && u.system !== "base",
          )
          .map((u) => u.system),
      ),
    ];
    if (outside.length > 1)
      issues.push({
        code: "ONE_REBEL_START_SYSTEM",
        text: "Разместите внешние силы Альянса в одной системе; остальные отряды оставьте на ячейке базы.",
      });
    if (
      outside.some((id) =>
        d.units.some(
          (u) => u.system === id && UNIT_TYPES[u.type].seat === "empire",
        ),
      )
    )
      issues.push({
        code: "ENEMY_IN_START_SYSTEM",
        text: "Стартовые силы Альянса не могут находиться в системе с имперскими отрядами.",
      });
  }
  return issues;
}
