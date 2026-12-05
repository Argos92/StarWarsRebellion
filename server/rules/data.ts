import imported from "../../shared/rules-data.json" with { type: "json" };
import { COMPONENTS, CARD_CATALOG } from "../../shared/components";
export const RULE_DATA = imported;
export const sourceId = (name: string) =>
  ({ "CATO NEIMOIDIA": "cato", TOYDARIA: "toyda" })[name] ??
  name.toLowerCase().replaceAll(" ", "");
export const GRAPH: Record<string, string[]> = Object.fromEntries(
  Object.entries(imported.adjacency).map(([name, n]) => [
    sourceId(name),
    n.map(sourceId),
  ]),
);
export const adjacent = (a: string, b: string) =>
  GRAPH[a]?.includes(b) ?? false;
export const SYSTEM_DATA = Object.fromEntries(
  COMPONENTS.systems.map((s) => [sourceId(s.name), s]),
);
export type LeaderData = {
  Faction: string;
  Starting: boolean;
  SpaceTactic: number;
  GroundTactic: number;
  Diplomacy: number;
  Intel: number;
  SpecOps: number;
  Logistics: number;
  MinorDiplomacy: number;
  MinorIntel: number;
  MinorSpecOps: number;
  Game: string;
};
export const LEADERS = imported.leaders as unknown as Record<
  string,
  LeaderData
>;
const aliases: Record<string, string> = {
  "Лея Органа": "Princess Leia",
  "Мон Мотма": "Mon Mothma",
  "Джан Додонна": "Jan Dodonna",
  "Генерал Риекан": "General Rieekan",
  "Дарт Вейдер": "Darth Vader",
  "Император Палпатин": "Emperor Palpatine",
  "Гранд-мофф Таркин": "Grand Moff Tarkin",
  "Генерал Тагге": "General Tagge",
};
export const leaderData = (name: string) => LEADERS[aliases[name] ?? name];
export const skillName = (s: string) =>
  ({
    "Spec Ops": "SpecOps",
    Diplomacy: "Diplomacy",
    Intel: "Intel",
    Logistics: "Logistics",
  })[s] ?? s;
export const MISSION_DEFINITIONS: Record<
  string,
  { skill: string; level: number; attempt: boolean; effect: string }
> = {
  "TRADE NEGOTIATIONS": {
    skill: "Diplomacy",
    level: 2,
    attempt: true,
    effect: "loyalty",
  },
  "SECRET WEAPONS RESEARCH": {
    skill: "Logistics",
    level: 1,
    attempt: false,
    effect: "projects",
  },
  "DARING RESCUE": {
    skill: "Intel",
    level: 2,
    attempt: true,
    effect: "rescue",
  },
  "BASE DEFENSE": {
    skill: "Diplomacy",
    level: 1,
    attempt: true,
    effect: "defense",
  },
  "HIT AND RUN": {
    skill: "SpecOps",
    level: 2,
    attempt: true,
    effect: "destroy",
  },
  "SUPPORT OF THE MON CALAMARI": {
    skill: "Diplomacy",
    level: 2,
    attempt: true,
    effect: "support",
  },
  "WOOKIEE UPRISING": {
    skill: "SpecOps",
    level: 3,
    attempt: true,
    effect: "uprising",
  },
  "COVERT OPERATION": {
    skill: "Intel",
    level: 3,
    attempt: true,
    effect: "objectiveChoice",
  },
  "BUILD ALLIANCE": {
    skill: "Diplomacy",
    level: 1,
    attempt: true,
    effect: "loyalty",
  },
  SABOTAGE: { skill: "SpecOps", level: 1, attempt: true, effect: "sabotage" },
  INFILTRATION: {
    skill: "Intel",
    level: 1,
    attempt: true,
    effect: "objective",
  },
  "RAPID MOBILIZATION": {
    skill: "Logistics",
    level: 1,
    attempt: false,
    effect: "mobilize",
  },
  "RULE BY FEAR": {
    skill: "Diplomacy",
    level: 1,
    attempt: true,
    effect: "loyalty",
  },
  "GATHER INTEL": { skill: "Intel", level: 1, attempt: true, effect: "probe" },
  "RESEARCH AND DEVELOPMENT": {
    skill: "Logistics",
    level: 1,
    attempt: false,
    effect: "project",
  },
  "CAPTURE REBEL OPERATIVE": {
    skill: "SpecOps",
    level: 1,
    attempt: true,
    effect: "capture",
  },
};
export function missionDefinition(title: string) {
  return MISSION_DEFINITIONS[title];
}
export const tacticDeck = (seat: string, theater: string) =>
  CARD_CATALOG.filter(
    (c) =>
      c.kind === "Тактика" &&
      c.seat === seat &&
      c.tags.includes(theater === "space" ? "Space" : "Ground"),
  ).map((c) => c.id);
