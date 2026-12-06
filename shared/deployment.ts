import type { Game, Seat } from "../server/types";
import { UNIT_TYPES } from "./catalog";
const unitsAt = (g: Game, id: string, seat: Seat, theater?: string) =>
  g.digital!.units.filter(
    (u) =>
      (u.system === id ||
        (u.system === "base" &&
          g.digital!.baseRevealed &&
          g.digital!.base === id)) &&
      UNIT_TYPES[u.type].seat === seat &&
      (!theater || UNIT_TYPES[u.type].theater === theater),
  );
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
