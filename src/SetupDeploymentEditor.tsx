import { useEffect, useState } from "react";
import type { Game, Seat } from "../server/types";
import { UNIT_TYPES } from "../shared/catalog";
import {
  setupDestinations,
  setupUnitLocked,
  setupSystemName,
} from "../shared/setup-flow";
export function SetupDeploymentEditor({
  g,
  seat,
  selected,
  busy,
  move,
}: {
  g: Game;
  seat: Seat;
  selected: string;
  busy: boolean;
  move: (p: { units: string[]; system: string }) => Promise<unknown>;
}) {
  const own = g.digital!.units.filter((u) => UNIT_TYPES[u.type].seat === seat);
  const editable = own.filter((u) => !setupUnitLocked(g, u.id));
  const sources = [...new Set(editable.map((u) => u.system))].sort((a, b) =>
    setupSystemName(a).localeCompare(setupSystemName(b), "ru"),
  );
  const [source, setSource] = useState(() =>
    sources.includes("base") ? "base" : (sources[0] ?? ""),
  );
  const destinations = setupDestinations(g, seat);
  const [target, setTarget] = useState(() =>
    destinations.includes(selected) && selected !== source
      ? selected
      : (destinations.find((id) => id !== source) ?? ""),
  );
  const [counts, setCounts] = useState<Record<string, number>>({}),
    [notice, setNotice] = useState("");
  useEffect(() => {
    if (destinations.includes(selected) && selected !== source)
      setTarget(selected);
  }, [selected]);
  const group = editable.filter((u) => u.system === source);
  const types = [...new Set(group.map((u) => u.type))].sort((a, b) =>
    UNIT_TYPES[a].name.localeCompare(UNIT_TYPES[b].name, "ru"),
  );
  const picked = types.flatMap((type) =>
    group
      .filter((u) => u.type === type)
      .slice(0, Math.max(0, counts[type] ?? 0))
      .map((u) => u.id),
  );
  const remainingOutside = new Set(
    own
      .filter((u) => !picked.includes(u.id) && u.system !== "base")
      .map((u) => u.system),
  );
  const validTargets = destinations.filter(
    (id) =>
      id !== source &&
      (!g.rules ||
        seat !== "rebels" ||
        id === "base" ||
        !remainingOutside.size ||
        (remainingOutside.size === 1 && remainingOutside.has(id))),
  );
  const valid = validTargets.includes(target);
  function changeSource(id: string) {
    setSource(id);
    setCounts({});
    setNotice("");
    if (target === id) setTarget(destinations.find((d) => d !== id) ?? "");
  }
  return (
    <div className="setup-editor">
      <p className="muted">
        Выберите исходную систему, количество отрядов каждого типа и пункт
        назначения. Все выбранные фигуры переместятся одним действием.
      </p>
      <fieldset>
        <legend>1. Откуда взять отряды</legend>
        <div className="setup-source-grid">
          {sources.map((id) => (
            <button
              type="button"
              className={"setup-source " + (source === id ? "selected" : "")}
              aria-pressed={source === id}
              key={id}
              disabled={busy}
              onClick={() => changeSource(id)}
            >
              <strong>{setupSystemName(id)}</strong>
              <span>
                Отрядов: {editable.filter((u) => u.system === id).length}
              </span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>2. Сколько переместить</legend>
        <div className="row-between">
          <button
            type="button"
            className="small-button"
            disabled={busy || !group.length}
            onClick={() =>
              setCounts(
                Object.fromEntries(
                  types.map((t) => [
                    t,
                    group.filter((u) => u.type === t).length,
                  ]),
                ),
              )
            }
          >
            Выбрать все в системе
          </button>
          <button
            type="button"
            className="small-button"
            disabled={busy || !picked.length}
            onClick={() => setCounts({})}
          >
            Снять выбор
          </button>
        </div>
        {types.map((type) => {
          const max = group.filter((u) => u.type === type).length,
            n = Math.min(counts[type] ?? 0, max);
          return (
            <div className="setup-unit-row" key={type}>
              {UNIT_TYPES[type].icon && (
                <img src={UNIT_TYPES[type].icon} alt="" />
              )}
              <div>
                <strong>{UNIT_TYPES[type].name}</strong>
                <small>Доступно: {max}</small>
              </div>
              <div className="quantity-control">
                <button
                  type="button"
                  aria-label={"Уменьшить: " + UNIT_TYPES[type].name}
                  disabled={busy || n === 0}
                  onClick={() => setCounts({ ...counts, [type]: n - 1 })}
                >
                  −
                </button>
                <input
                  type="number"
                  aria-label={"Количество: " + UNIT_TYPES[type].name}
                  min={0}
                  max={max}
                  value={n}
                  disabled={busy}
                  onChange={(e) =>
                    setCounts({
                      ...counts,
                      [type]: Math.min(
                        max,
                        Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  aria-label={"Увеличить: " + UNIT_TYPES[type].name}
                  disabled={busy || n === max}
                  onClick={() => setCounts({ ...counts, [type]: n + 1 })}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
        {!group.length && (
          <p>В этой системе нет доступных для перемещения отрядов.</p>
        )}
      </fieldset>
      <label>
        3. Куда переместить
        <select
          aria-label="Пункт назначения расстановки"
          value={valid ? target : ""}
          disabled={busy}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="">Выберите систему</option>
          {validTargets.map((id) => (
            <option value={id} key={id}>
              {setupSystemName(id)}
            </option>
          ))}
        </select>
      </label>
      {g.rules && (
        <p className="muted">
          {seat === "rebels"
            ? "Внешние силы Альянса размещаются в одной системе. Остальные отряды остаются на ячейке базы."
            : "Каждой стартовой системе нужен хотя бы один штурмовик. Группа строящейся Звезды Смерти закреплена и не перемещается."}
        </p>
      )}
      {own.length !== editable.length && (
        <p className="setup-fixed">
          Закреплённая стартовая группа: {own.length - editable.length} фигур.
          Они остаются у строящейся Звезды Смерти.
        </p>
      )}
      <div className="setup-move-footer">
        <div className="setup-move-summary" aria-live="polite">
          Выбрано: <strong>{picked.length}</strong> · {setupSystemName(source)}{" "}
          → {valid ? setupSystemName(target) : "выберите пункт назначения"}
        </div>
        <button
          type="button"
          className="button primary full"
          disabled={busy || !picked.length || !valid}
          onClick={async () => {
            const amount = picked.length,
              to = target;
            const result = await move({ units: picked, system: target });
            if (result === true) {
              setCounts({});
              setNotice(`Перемещено: ${amount} · ${setupSystemName(to)}`);
            }
          }}
        >
          Переместить выбранные отряды
        </button>
      </div>
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
    </div>
  );
}
