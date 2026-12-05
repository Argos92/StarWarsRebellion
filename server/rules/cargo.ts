import type { Game, Seat } from "../types";
import { UNIT_TYPES } from "../../shared/catalog";
import { need, event } from "../game";
import { checkVictory, control, owner, unitsAt } from "./util";
export function overflow(g: Game, s: Seat) {
  const d = g.digital!,
    r = g.rules!,
    zones = [
      ...new Set(d.units.filter((u) => owner(u) === s).map((u) => u.system)),
    ];
  return zones
    .map((system) => {
      const units = d.units.filter(
          (u) => owner(u) === s && u.system === system,
        ),
        capacity = units.reduce((n, u) => n + UNIT_TYPES[u.type].capacity, 0),
        cargo = units.filter(
          (u) =>
            UNIT_TYPES[u.type].carry && r.destroyedSystems.includes(system),
        );
      return {
        system,
        excess: Math.max(0, cargo.length - capacity),
        units: cargo.map((u) => u.id),
      };
    })
    .filter((x) => x.excess > 0);
}
export function loseCargo(g: Game, s: Seat, p: any) {
  const shortages = overflow(g, s);
  need(
    shortages.length &&
      Array.isArray(p.units) &&
      new Set(p.units).size === p.units.length,
    "CARGO_CHOICE_REQUIRED",
  );
  need(
    p.units.length === shortages.reduce((n, x) => n + x.excess, 0),
    "EXCESS_CARGO_COUNT",
  );
  for (const shortage of shortages)
    need(
      p.units.filter((id: string) => shortage.units.includes(id)).length ===
        shortage.excess,
      "CARGO_PER_SYSTEM",
    );
  g.digital!.units = g.digital!.units.filter((u) => !p.units.includes(u.id));
  control(g);
  checkVictory(g);
  event(
    g,
    s,
    "rules:cargoLoss",
    "Убраны отряды сверх транспортной вместимости",
    { count: p.units.length },
  );
}
