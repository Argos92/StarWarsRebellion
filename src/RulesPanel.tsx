import { deploymentAllowed } from "../shared/deployment";
import { SetupDeploymentEditor } from "./SetupDeploymentEditor";
import { baseCandidates, setupIssues } from "../shared/setup-flow";
import { useState, useEffect, useRef } from "react";
import type { Game, Seat } from "../server/types";
import type { RuleState } from "../server/rules/model";
import {
  CARD_CATALOG,
  cardById,
  type CardDefinition,
} from "../shared/components";
import { SYSTEMS, UNIT_TYPES } from "../shared/catalog";
import rulesData from "../shared/rules-data.json" with { type: "json" };
import { CardArt } from "./ComponentLibrary";
type State = Game & { seat: Seat; availableActions: string[] };
type R = RuleState & {
  deckCounts: Record<string, number>;
  submitted?: Record<Seat, boolean>;
  availableTactics: string[];
  sourceDefinition?: CardDefinition;
};
const seats = [
  { value: "rebels", label: "Альянс" },
  { value: "empire", label: "Империя" },
];
const labels: Record<string, string> = {
  rulesBase: "Выбрать тайную базу",
  rulesSetupMove: "Стартовая дислокация",
  rulesUnassign: "Отменить назначение задания",
  rulesAssign: "Назначить задание",
  rulesActivate: "Активировать систему",
  rulesRevealMission: "Раскрыть задание",
  rulesOppose: "Ответить на задание",
  rulesScoreObjective: "Выполнить цель с проверкой условий",
  rulesMissionEffect: "Завершить задание",
  rulesChooseCard: "Выбрать карту",
  rulesBattleLeader: "Добавить командира в бой",
  rulesTactic: "Выбрать тактику",
  rulesTacticAbility: "Применить способность",
  rulesCancelTactic: "Отменить тактику соперника",
  rulesCombatReroll: "Перебросить кубики",
  rulesCombatHeal: "Снять урон спецсвойством",
  rulesAssignDamage: "Назначить урон",
  rulesRetreat: "Решение об отступлении",
  rulesRecruit: "Завербовать командира",
  rulesProduce: "Произвести отряд",
  rulesDeploy: "Дислоцировать отряд",
  rulesDiscardMission: "Сбросить задание",
  rulesProposeEffects: "Применить свойства карты",
  rulesMobilize: "Быстрая мобилизация",
  rulesCargoLoss: "Выбрать потери сверх вместимости",
  rulesInspectFinish: "Завершить просмотр карт",
  rulesReturnToReserve: "Оставить отряд в очереди",
  rulesRollDice: "Бросить кубики для свойства",
  rulesImmediateObjective: "Разместить немедленную цель",
  rulesRemoveTarget: "Убрать мишень",
};
const effectNames: Record<string, string> = {
  inspect: "Посмотреть карты колоды и выбрать",
  inspectHand: "Посмотреть руку соперника",
  leaderSide: "Изменить сторону командира",
  convert: "Заменить отряд другим типом",
  loyalty: "Увеличить лояльность",
  sabotage: "Поместить саботаж",
  removeSabotage: "Убрать саботаж",
  move: "Переместить отряд по свойству",
  spawn: "Получить отряды",
  destroy: "Уничтожить отряд",
  damage: "Установить урон / вылечить",
  capture: "Захватить командира",
  free: "Освободить командира",
  eliminate: "Устранить командира",
  recruit: "Получить командира",
  placeLeader: "Переместить командира",
  draw: "Взять карты",
  discard: "Сбросить карту с руки",
  reputation: "Увеличить репутацию",
  queue: "Поставить отряды в производство",
  destroySystem: "Уничтожить систему",
  marker: "Поместить мишень",
  removeMarker: "Убрать мишень",
  base: "Обустройство новой тайной базы",
  tacticCancel: "Отменить тактику соперника",
  tacticPrevent: "Предотвратить попадания",
  tacticDelay: "Атаковать после соперника",
  blockRetreat: "Запретить отступление",
};
export function RulesPanel({
  g,
  selected,
  busy,
  send,
  cardRequest,
  error,
  actionRequest,
}: {
  actionRequest?: { type: string; at: number } | null;
  error?: string;
  g: State;
  selected: string;
  busy: boolean;
  cardRequest?: { id: string; at: number } | null;
  send: (type: string, p: Record<string, any>) => Promise<unknown>;
}) {
  const [recruitCard, setRecruitCard] = useState(""),
    [productionSlot, setProductionSlot] = useState(""),
    [productionType, setProductionType] = useState(""),
    [deployId, setDeployId] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState<string | null>(null),
    [operations, setOperations] = useState<Record<string, any>[]>([]),
    [source, setSource] = useState("context");
  useEffect(() => {
    if (!form) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setForm(null);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [form, busy]);
  useEffect(() => {
    if (actionRequest) {
      setForm(actionRequest.type);
      setOperations([]);
      setSource("context");
    }
  }, [actionRequest?.at]);
  useEffect(() => {
    if (cardRequest) {
      sessionStorage.removeItem(
        `draft:${g.id}:${g.seat}:rules:rulesProposeEffects`,
      );
      setForm("rulesProposeEffects");
      setOperations([]);
      setSource("hand:" + cardRequest.id);
    }
  }, [cardRequest?.at]);
  useEffect(() => {
    if (form) {
      const key = `draft:${g.id}:${g.seat}:rules:${form}`;
      const raw = sessionStorage.getItem(key);
      if (raw) {
        try {
          const d = JSON.parse(raw);
          setOperations(d.operations ?? []);
          setSource(d.source ?? "context");
          if (formRef.current)
            for (const [name, value] of Object.entries(d.fields ?? {})) {
              const input = formRef.current.elements.namedItem(
                name,
              ) as HTMLInputElement;
              if (input && input.type !== "hidden" && typeof value === "string")
                input.value = value;
            }
        } catch {}
      }
    }
  }, [form]);
  if (!g.rules)
    return g.status === "setup" ? (
      <section className="panel rules-banner">
        <div>
          <h2>Партия с проверкой правил</h2>
          <p>
            Подготовьте колоды и силы автоматически. После переключения текущая
            стартовая расстановка и руки будут заменены.
          </p>
        </div>
        <button
          className="button primary"
          disabled={busy || !g.availableActions.includes("rulesPrepare")}
          onClick={() => send("rulesPrepare", {})}
        >
          Подготовить партию
        </button>
      </section>
    ) : null;
  const r = g.rules as R,
    d = g.digital!,
    s = g.seat,
    allowed = (a: string) => !busy && g.availableActions.includes(a),
    systemName = (id: string) =>
      id === "base"
        ? "База Альянса"
        : (SYSTEMS.find((x) => x[0] === id)?.[1] ?? id);
  const open = (a: string) => {
    setForm(a);
    setOperations([]);
    setSource("context");
  };
  const act = (a: string, p: Record<string, any> = {}) => send(a, p);
  const available = g.availableActions.filter((a) => a.startsWith("rules"));
  const systems = [
    ...(s === "rebels" ? [{ value: "base", label: "База Альянса" }] : []),
    ...SYSTEMS.map((x) => ({ value: x[0], label: x[1] })),
  ];
  const allUnits = d.units.map((u) => ({
    value: u.id,
    label: `${UNIT_TYPES[u.type].name} · ${systemName(u.system)} · урон ${u.damage}`,
  }));
  const leaders = d.leaders
    .filter((l) => !r.eliminatedLeaders.includes(l.id))
    .map((l) => ({
      value: l.id,
      label: `${l.name}${l.system ? " · " + systemName(l.system) : ""}`,
    }));
  const ownLeaders = d.leaders.filter(
    (l) =>
      l.seat === s &&
      !r.captured[l.id] &&
      !r.eliminatedLeaders.includes(l.id) &&
      !l.system,
  );
  const ownCards = d.cards.filter((c) => c.seat === s && !c.played);
  const refreshBlocked =
    r.refresh?.step === "handLimit"
      ? ownCards.filter((c) => c.kind === "Задание").length > 10
      : r.refresh?.step === "production"
        ? r.refresh.resources[s].some((x) => !x.used)
        : r.refresh?.step === "deployment"
          ? d.queue.some((q) => q.seat === s && q.remaining === 0)
          : false;
  const selectedCard = r.mission
    ? d.cards.find((c) => c.id === r.mission!.cardId)
    : undefined;
  const b = r.battle;
  const field = (
    name: string,
    label: string,
    def = "",
    kind = "text",
    required = true,
  ) => (
    <label key={name}>
      {label}
      {kind === "textarea" ? (
        <textarea
          name={name}
          required={required}
          defaultValue={def}
          rows={3}
          maxLength={4000}
        />
      ) : (
        <input
          name={name}
          required={required}
          type={kind}
          defaultValue={def}
          min={0}
          max={kind === "number" ? 99 : undefined}
        />
      )}
    </label>
  );
  const select = (
    name: string,
    label: string,
    opts: { value: string; label: string }[],
    def?: string,
  ) => (
    <label key={name}>
      {label}
      <select name={name} defaultValue={def}>
        {opts.map((o, i) => (
          <option key={o.value + ":" + i} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const choices = (
    name: string,
    label: string,
    opts: { value: string; label: string }[],
  ) => (
    <fieldset>
      <legend>{label}</legend>
      <div className="unit-checkboxes">
        {opts.map((o) => (
          <label className="checkbox" key={o.value}>
            <input type="checkbox" name={name} value={o.value} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
  function effectInput(
    op: Record<string, any>,
    i: number,
    name: string,
    label: string,
    options?: { value: string; label: string }[],
    kind = "text",
  ) {
    const change = (value: string) =>
      setOperations((items) =>
        items.map((x, j) =>
          j === i
            ? { ...x, [name]: kind === "number" ? Number(value) : value }
            : x,
        ),
      );
    return (
      <label key={name}>
        {label}
        {options ? (
          <select
            value={op[name] ?? ""}
            onChange={(e) => change(e.target.value)}
          >
            <option value="">Выберите…</option>
            {options.map((o, j) => (
              <option key={o.value + ":" + j} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            required
            value={op[name] ?? ""}
            type={kind}
            min={0}
            max={99}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </label>
    );
  }
  const showEffect = (op: Record<string, any>, i: number) => (
    <div className="effect-editor" key={i}>
      <div className="row-between">
        <select
          aria-label={`Эффект ${i + 1}`}
          value={op.kind}
          onChange={(e) =>
            setOperations((items) =>
              items.map((x, j) => (j === i ? { kind: e.target.value } : x)),
            )
          }
        >
          {Object.entries(effectNames).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="text-button"
          onClick={() => setOperations((a) => a.filter((_, j) => j !== i))}
        >
          Убрать
        </button>
      </div>
      {[
        "loyalty",
        "spawn",
        "queue",
        "draw",
        "inspect",
        "inspectHand",
        "leaderSide",
        "convert",
        "tacticPrevent",
        "tacticDelay",
        "blockRetreat",
        "recruit",
      ].includes(op.kind) && effectInput(op, i, "seat", "Сторона", seats)}
      {[
        "loyalty",
        "sabotage",
        "removeSabotage",
        "move",
        "spawn",
        "destroySystem",
        "marker",
        "base",
      ].includes(op.kind) && effectInput(op, i, "system", "Система", systems)}
      {["spawn", "queue", "convert"].includes(op.kind) &&
        effectInput(
          op,
          i,
          "unitType",
          "Тип отряда",
          Object.entries(UNIT_TYPES).map(([value, x]) => ({
            value,
            label: x.name,
          })),
        )}
      {[
        "loyalty",
        "spawn",
        "reputation",
        "queue",
        "draw",
        "inspect",
        "damage",
        "tacticPrevent",
      ].includes(op.kind) &&
        effectInput(
          op,
          i,
          "amount",
          op.kind === "damage" ? "Итоговый урон на фигурке" : "Количество",
          undefined,
          "number",
        )}
      {["destroy", "move", "damage", "convert"].includes(op.kind) &&
        effectInput(op, i, "id", "Отряд", allUnits)}
      {["capture", "free", "eliminate", "placeLeader", "leaderSide"].includes(
        op.kind,
      ) && effectInput(op, i, "id", "Командир", leaders)}
      {op.kind === "placeLeader" &&
        effectInput(op, i, "system", "Куда", [
          { value: "pool", label: "Пул командиров" },
          ...systems,
        ])}
      {op.kind === "recruit" &&
        effectInput(
          op,
          i,
          "name",
          "Командир",
          Object.keys(rulesData.leaders).map((name) => ({
            value: name,
            label: name,
          })),
        )}
      {op.kind === "queue" &&
        effectInput(
          op,
          i,
          "remaining",
          "Деление очереди (0–3)",
          undefined,
          "number",
        )}
      {["draw", "inspect"].includes(op.kind) &&
        effectInput(op, i, "deck", "Колода", [
          { value: "empireMission", label: "Задания Империи" },
          { value: "rebelsMission", label: "Задания Альянса" },
          { value: "objective", label: "Цели" },
          { value: "project", label: "Проекты" },
          { value: "probe", label: "Зонды" },
          { value: "empireAction", label: "Действия Империи" },
          { value: "rebelsAction", label: "Действия Альянса" },
        ])}
      {op.kind === "inspect" &&
        effectInput(op, i, "keep", "Сколько взять в руку", undefined, "number")}
      {op.kind === "inspectHand" &&
        effectInput(op, i, "targetSeat", "Чью руку посмотреть", seats)}
      {op.kind === "inspectHand" &&
        effectInput(
          op,
          i,
          "discardLimit",
          "Сколько карт можно сбросить",
          undefined,
          "number",
        )}
      {op.kind === "discard" &&
        effectInput(
          op,
          i,
          "id",
          "Карта",
          ownCards.map((c) => ({ value: c.id, label: c.title })),
        )}
      {op.kind === "marker" && effectInput(op, i, "title", "Название мишени")}
      {op.kind === "removeMarker" &&
        effectInput(
          op,
          i,
          "id",
          "Мишень",
          g.markers
            .filter((m) => m.active)
            .map((m) => ({ value: m.id, label: `${m.title} · ${m.location}` })),
        )}
      {op.kind === "tacticPrevent" &&
        effectInput(op, i, "color", "Результат", [
          { value: "black", label: "Чёрное попадание" },
          { value: "red", label: "Красное попадание" },
          { value: "direct", label: "Прямое попадание" },
        ])}
    </div>
  );
  let fields: React.ReactNode = null;
  let formCanSubmit = true;
  if (form === "rulesBase")
    fields = select(
      "system",
      "Тайная система",
      systems.filter((x) => baseCandidates(g).includes(x.value)),
      d.base ?? selected,
    );
  if (form === "rulesSetupMove")
    fields = (
      <SetupDeploymentEditor
        g={g}
        seat={s}
        selected={selected}
        busy={busy}
        move={(p) => send("rulesSetupMove", p)}
      />
    );
  if (form === "rulesAssign")
    fields = (
      <>
        {select(
          "cardId",
          "Задание",
          ownCards
            .filter((c) => c.kind === "Задание")
            .map((c) => ({ value: c.id, label: c.title })),
        )}
        {choices(
          "leaders",
          "Один или два командира",
          ownLeaders.map((l) => ({ value: l.id, label: l.name })),
        )}
        <details>
          <summary>
            Параметры задания для карт без автоматического обработчика
          </summary>
          <p className="muted">
            Перенесите значки с оригинальной карты. Параметры раскроются
            сопернику вместе с заданием.
          </p>
          {select("skill", "Навык", [
            { value: "Diplomacy", label: "Дипломатия" },
            { value: "Intel", label: "Разведка" },
            { value: "SpecOps", label: "Спецоперации" },
            { value: "Logistics", label: "Логистика" },
          ])}
          {field("level", "Требуемые значки", "1", "number")}
          {select("attempt", "Тип", [
            { value: "true", label: "Отправиться (возможны помехи)" },
            { value: "false", label: "Выполнить (без помех)" },
          ])}
        </details>
      </>
    );
  if (form === "rulesUnassign")
    fields = select(
      "cardId",
      "Назначение",
      r.assignments[s].map((a) => ({
        value: a.cardId,
        label: ownCards.find((c) => c.id === a.cardId)?.title ?? a.cardId,
      })),
    );
  if (form === "rulesRevealMission")
    fields = (
      <>
        {select(
          "cardId",
          "Назначенное задание",
          r.assignments[s].map((a) => ({
            value: a.cardId,
            label: ownCards.find((c) => c.id === a.cardId)?.title ?? a.cardId,
          })),
        )}
        {select("system", "Система задания", systems, selected)}
        {select("targetLeader", "Цель для захвата", [
          { value: "", label: "Не требуется" },
          ...leaders,
        ])}
      </>
    );
  if (form === "rulesOppose" || form === "rulesBattleLeader")
    fields = select(
      "leaderId",
      form === "rulesOppose"
        ? "Помешать командиром из пула"
        : "Добавить командира из пула",
      [
        { value: "", label: "Не добавлять командира" },
        ...ownLeaders
          .filter(
            (l) => !r.assignments[s].some((a) => a.leaders.includes(l.id)),
          )
          .map((l) => ({ value: l.id, label: l.name })),
      ],
    );
  if (form === "rulesActivate")
    fields = (
      <>
        {select(
          "leaderId",
          "Командир для активации",
          ownLeaders
            .filter(
              (l) => !r.assignments[s].some((a) => a.leaders.includes(l.id)),
            )
            .map((l) => ({ value: l.id, label: l.name })),
        )}
        {select("system", "Целевая система", systems, selected)}
        {choices(
          "units",
          "Перемещаемые отряды (можно 0)",
          allUnits.filter((x) =>
            d.units.some(
              (u) => u.id === x.value && UNIT_TYPES[u.type].seat === s,
            ),
          ),
        )}
      </>
    );
  if (form === "rulesScoreObjective")
    fields = (
      <>
        {select(
          "cardId",
          "Цель",
          ownCards
            .filter((c) => c.kind === "Цель")
            .map((c) => ({ value: c.id, label: c.title })),
        )}
        {choices(
          "discardIds",
          "Для «Затяжной войны»: две другие цели",
          ownCards
            .filter((c) => c.kind === "Цель")
            .map((c) => ({ value: c.id, label: c.title })),
        )}
      </>
    );
  if (form === "rulesMissionEffect")
    fields = (
      <>
        <p>
          {selectedCard?.title} ·{" "}
          {r.mission?.rolls?.success ? "Успех" : "Провал"}
        </p>
        {selectedCard?.title === "SABOTAGE" && (
          <label className="checkbox">
            <input type="checkbox" name="destroyBunker" />
            Уничтожить командный бункер вместо жетона
          </label>
        )}
        {selectedCard?.title === "RESEARCH AND DEVELOPMENT" && (
          <label className="checkbox">
            <input type="checkbox" name="removeSabotage" />
            Убрать саботаж и взять один проект
          </label>
        )}
        {selectedCard?.title === "DARING RESCUE" &&
          select(
            "targetLeader",
            "Спасаемый командир",
            leaders.filter((l) => r.captured[l.value]),
          )}
        {selectedCard?.title === "SUPPORT OF THE MON CALAMARI" &&
          select("option", "Результат задания", [
            { value: "loyalty", label: "Увеличить лояльность на 2" },
            { value: "cruiser", label: "Крейсер на третье деление очереди" },
          ])}
        {["HIT AND RUN", "WOOKIEE UPRISING"].includes(
          selectedCard?.title ?? "",
        ) &&
          choices(
            "units",
            "Уничтожаемые имперские отряды (по сумме прочности)",
            allUnits.filter((x) =>
              d.units.some(
                (u) =>
                  u.id === x.value &&
                  u.system === r.mission?.system &&
                  UNIT_TYPES[u.type].seat === "empire",
              ),
            ),
          )}
      </>
    );
  if (form === "rulesChooseCard")
    fields = (
      <>
        <div className="choice-art-grid">
          {r.cardChoice?.cards.map((id) => (
            <label key={id}>
              <input type="radio" name="catalogId" value={id} required />
              <CardArt
                art={cardById(id)?.art}
                title={cardById(id)?.title ?? id}
              />
              <small>{cardById(id)?.title}</small>
            </label>
          ))}
        </div>
        <p className="muted">
          Для «Проникновения» выбранная карта останется наверху, другая уйдёт
          под низ. Для исследований выбранный проект попадёт в руку. Для
          скрытной операции выбранная цель попадёт в руку.
        </p>
      </>
    );
  if (form === "rulesTactic")
    fields = (
      <div className="choice-art-grid">
        {r.availableTactics.map((id) => (
          <label key={id}>
            <input type="radio" name="cardId" required value={id} />
            <CardArt
              art={cardById(id)?.art}
              title={cardById(id)?.title ?? id}
            />
            <small>{cardById(id)?.title}</small>
          </label>
        ))}
      </div>
    );
  if (form === "rulesTacticAbility")
    fields = (
      <>
        {select("ability", "Способность", [
          { value: "bottom", label: "Нижняя" },
          { value: "top", label: "Верхняя (требует указанного отряда)" },
        ])}
        <p className="muted">
          Для простых свойств укажите цели урона ниже. Сложные свойства
          применяются через «Применить свойства карты» с подтверждением
          соперника.
        </p>
        {select("targetId", "Цель уничтожения", [
          { value: "", label: "Не требуется" },
          ...allUnits,
        ])}
        {d.units
          .filter(
            (u) => b && u.system === b.system && UNIT_TYPES[u.type].seat !== s,
          )
          .map((u) =>
            field(
              "tacticDamage:" + u.id,
              `${UNIT_TYPES[u.type].name} · урон`,
              "0",
              "number",
            ),
          )}
      </>
    );
  if (form === "rulesCancelTactic")
    fields = (
      <>
        {select("cancel", "Использовать отмену", [
          {
            value: "false",
            label: "Нет, разрешить сопернику выбрать способность",
          },
          { value: "true", label: "Да, применить отменяющую способность" },
        ])}
        {cardById(b?.choices[s] ?? "")?.title === "Escape Plan" && (
          <>
            {select(
              "system",
              "Куда отступить по «Плану побега»",
              systems.filter((x) => x.value !== "base"),
              selected,
            )}
            {choices(
              "units",
              "Отступающие отряды",
              allUnits.filter((x) =>
                d.units.some(
                  (u) =>
                    u.id === x.value &&
                    u.system === b!.system &&
                    UNIT_TYPES[u.type].seat === s &&
                    !UNIT_TYPES[u.type].immobile,
                ),
              ),
            )}
          </>
        )}
      </>
    );
  if (form === "rulesCombatReroll")
    fields = choices(
      "dice",
      "Кубики для однократного переброса",
      b!.rolls
        .filter((die) => !die.rerolled)
        .map((die, i) => ({
          value: die.id,
          label: `${i + 1}: ${die.color} · ${["Пусто", "Попадание", "Прямое", "Спецсвойство"][die.face]}`,
        })),
    );
  if (form === "rulesCombatHeal")
    fields = (
      <>
        {select(
          "dieId",
          "Кубик со спецсвойством",
          b!.rolls
            .filter((d) => d.face === 3)
            .map((d) => ({ value: d.id, label: d.color })),
        )}
        {select(
          "unitId",
          "Повреждённый свой отряд",
          allUnits.filter((x) =>
            d.units.some(
              (u) =>
                u.id === x.value &&
                UNIT_TYPES[u.type].seat === s &&
                u.system === b?.system &&
                UNIT_TYPES[u.type].theater === b?.theater &&
                u.damage > 0,
            ),
          ),
        )}
      </>
    );
  if (form === "rulesAssignDamage")
    fields = (
      <>
        <p>
          Доступно: чёрных {b!.pendingHits.black}, красных {b!.pendingHits.red},
          прямых {b!.pendingHits.direct}. Назначьте все возможные попадания.
        </p>
        {d.units
          .filter(
            (u) =>
              b &&
              u.system === b.system &&
              UNIT_TYPES[u.type].seat !== s &&
              UNIT_TYPES[u.type].theater === b.theater,
          )
          .map((u) => (
            <fieldset key={u.id}>
              <legend>
                {UNIT_TYPES[u.type].name} · {u.damage}/
                {UNIT_TYPES[u.type].health}
              </legend>
              <div className="form-three">
                {field(u.id + ":black", "Чёрные", "0", "number")}
                {field(u.id + ":red", "Красные", "0", "number")}
                {field(u.id + ":direct", "Прямые", "0", "number")}
              </div>
            </fieldset>
          ))}
      </>
    );
  if (form === "rulesRetreat")
    fields = (
      <>
        {select("system", "Отступление", [
          { value: "", label: "Не отступать" },
          ...systems.filter((x) => x.value !== "base"),
        ])}
        {choices(
          "units",
          "Отступающие отряды",
          allUnits.filter((x) =>
            d.units.some(
              (u) =>
                u.id === x.value &&
                u.system === b!.system &&
                UNIT_TYPES[u.type].seat === s &&
                !UNIT_TYPES[u.type].immobile,
            ),
          ),
        )}
      </>
    );
  if (form === "rulesRecruit") {
    const chosen = r.refresh!.recruitOptions[s].includes(recruitCard)
      ? recruitCard
      : "";
    const names =
      (rulesData.recruitment as Record<string, string[]>)[
        cardById(chosen)?.title ?? ""
      ] ?? [];
    fields = (
      <>
        <div className="choice-art-grid">
          {r.refresh!.recruitOptions[s].map((id) => (
            <label key={id}>
              <input
                type="radio"
                name="catalogId"
                value={id}
                checked={chosen === id}
                onChange={() => setRecruitCard(id)}
                required
              />
              <CardArt
                art={cardById(id)?.art}
                title={cardById(id)?.title ?? id}
              />
              <small>{cardById(id)?.title}</small>
            </label>
          ))}
        </div>
        <div key={chosen}>
          {select("leaderName", "Один из изображённых командиров", [
            { value: "", label: "Первый доступный с выбранной карты" },
            ...names.map((name) => ({
              value: name,
              label:
                name +
                (d.leaders.some((l) => l.name === name)
                  ? " · уже завербован"
                  : ""),
            })),
          ])}
        </div>
        {d.leaders.filter((l) => l.seat === s).length >= 8 &&
          select(
            "retireLeader",
            "Кого убрать, если новый командир превысит предел 8",
            [
              { value: "", label: "Выберите командира при необходимости" },
              ...leaders.filter((l) =>
                d.leaders.some(
                  (x) => x.id === l.value && x.seat === s && !r.captured[x.id],
                ),
              ),
            ],
          )}
        {!chosen && (
          <p className="muted">
            Сначала выберите карту: появятся только изображённые на ней
            командиры.
          </p>
        )}
      </>
    );
  }
  if (form === "rulesProduce") {
    const slots = r
      .refresh!.resources[s].map((slot, i) => ({ slot, i }))
      .filter((x) => !x.slot.used);
    const index = slots.some((x) => String(x.i) === productionSlot)
      ? Number(productionSlot)
      : slots[0]?.i;
    const slot =
      index === undefined ? undefined : r.refresh!.resources[s][index];
    const units = Object.entries(UNIT_TYPES).filter(
      ([id, u]) =>
        u.seat === s &&
        u.buildIcon === slot?.icon &&
        d.units.filter((x) => x.type === id).length +
          d.queue.filter((q) => q.type === id).length <
          (u.max ?? Infinity),
    );
    fields = (
      <>
        <label>
          Ресурс системы
          <select
            name="slot"
            value={index ?? ""}
            onChange={(e) => {
              setProductionSlot(e.target.value);
              setProductionType("");
            }}
          >
            {slots.map(({ slot, i }) => (
              <option value={i} key={i}>
                {systemName(slot.system)} · {slot.icon} · очередь {slot.queue}
              </option>
            ))}
          </select>
        </label>
        <label>
          Отряд для этого ресурса
          <select
            name="unitType"
            value={
              units.some(([id]) => id === productionType) ? productionType : ""
            }
            onChange={(e) => setProductionType(e.target.value)}
          >
            <option value="">Пропустить этот ресурс</option>
            {units.map(([id, u]) => (
              <option key={id} value={id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">
          Показаны только отряды вашей стороны с нужным символом ресурса и
          доступными компонентами.
        </p>
      </>
    );
  }
  if (form === "rulesReturnToReserve")
    fields = select(
      "id",
      "Отряд, который останется на первом делении",
      d.queue
        .filter((q) => q.seat === s && q.remaining === 0)
        .map((q) => ({ value: q.id, label: UNIT_TYPES[q.type].name })),
    );
  if (form === "rulesRollDice")
    fields = (
      <>
        {field("label", "Причина броска", "Свойство карты")}
        <div className="form-three">
          {field("red", "Красные", "0", "number")}
          {field("black", "Чёрные", "0", "number")}
          {field("green", "Зелёные", "0", "number")}
        </div>
      </>
    );
  if (form === "rulesMobilize")
    fields =
      r.mobilization?.stage === "option" ? (
        <>
          {select("option", "Вариант быстрой мобилизации", [
            { value: "relocate", label: "Взять карты для новой базы" },
            {
              value: "reinforce",
              label: "Передвинуть до 5 отрядов на скрытую базу",
            },
            { value: "skip", label: "Не применять свойство" },
          ])}
          {choices(
            "units",
            "До 5 отрядов из одной системы (для подкрепления)",
            allUnits.filter((x) =>
              d.units.some(
                (u) =>
                  u.id === x.value &&
                  UNIT_TYPES[u.type].seat === s &&
                  u.system !== "base",
              ),
            ),
          )}
        </>
      ) : (
        select("system", "Новая база", [
          { value: "", label: "Не менять расположение" },
          ...(r.mobilization?.cards ?? []).map((id) => ({
            value: id,
            label: systemName(id),
          })),
        ])
      );
  if (form === "rulesImmediateObjective")
    fields = (
      <>
        {r.immediate && (
          <CardArt
            art={cardById(r.immediate.catalogId)?.art}
            title={r.immediate.title}
          />
        )}
        <p>
          {r.immediate?.title === "Raid Outposts"
            ? "Империя выбирает две отдалённые системы"
            : "Альянс выбирает одну свою лояльную систему"}
          .
        </p>
        {choices(
          "systems",
          "Где разместить мишени",
          systems.filter(
            (x) =>
              x.value !== "base" &&
              !r.destroyedSystems.includes(x.value) &&
              (r.immediate?.title === "Raid Outposts"
                ? SYSTEMS.find((s) => s[0] === x.value)?.[4] === "outer"
                : d.loyalty[x.value] === "rebels"),
          ),
        )}
      </>
    );
  if (form === "rulesRemoveTarget")
    fields = select(
      "id",
      "Мишень в системе с вашим наземным контролем",
      g.markers
        .filter((m) => m.active && m.sourceCardId)
        .map((m) => ({
          value: m.id,
          label: `${m.title} · ${systemName(m.location)}`,
        })),
    );
  if (form === "rulesCargoLoss")
    fields = choices(
      "units",
      "Уберите лишние перевозимые отряды из уничтоженных систем",
      allUnits.filter((x) =>
        d.units.some(
          (u) =>
            u.id === x.value &&
            UNIT_TYPES[u.type].seat === s &&
            r.destroyedSystems.includes(u.system) &&
            UNIT_TYPES[u.type].carry,
        ),
      ),
    );
  if (form === "rulesInspectFinish")
    fields = (
      <>
        <p>
          Выберите{" "}
          {r.inspection?.kind === "deck"
            ? `ровно ${r.inspection.keep} карт в руку`
            : `до ${r.inspection?.discardLimit} карт для сброса`}
          . Остальные карты колоды уйдут под низ.
        </p>
        <div className="choice-art-grid">
          {r.inspection?.cards.map((c) => (
            <label key={c.id}>
              <input type="checkbox" name="ids" value={c.id} />
              <CardArt art={cardById(c.catalogId)?.art} title={c.title} />
              <small>{c.title}</small>
            </label>
          ))}
        </div>
      </>
    );
  if (form === "rulesDeploy") {
    const queue = d.queue.filter((q) => q.seat === s && q.remaining === 0),
      chosen = queue.find((q) => q.id === deployId) ?? queue[0];
    const destinations = chosen
      ? systems.filter((x) => deploymentAllowed(g, s, x.value, chosen.type))
      : [];
    formCanSubmit = destinations.length > 0;
    fields = (
      <>
        <label>
          Готовый отряд
          <select
            name="id"
            value={chosen?.id ?? ""}
            onChange={(e) => setDeployId(e.target.value)}
          >
            {queue.map((q) => (
              <option value={q.id} key={q.id}>
                {UNIT_TYPES[q.type].name}
              </option>
            ))}
          </select>
        </label>
        <div key={chosen?.id}>
          {select(
            "system",
            "Система дислокации",
            destinations,
            destinations.some((x) => x.value === selected)
              ? selected
              : destinations[0]?.value,
          )}
        </div>
        {!destinations.length && (
          <p className="setup-warning">
            Нет допустимой системы. Закройте форму и оставьте отряд на первом
            делении очереди.
          </p>
        )}
      </>
    );
  }
  if (form === "rulesDiscardMission")
    fields = select(
      "cardId",
      "Сбросить задание",
      ownCards
        .filter(
          (c) =>
            c.kind === "Задание" &&
            !cardById(c.catalogId!)?.tags.includes("Starting"),
        )
        .map((c) => ({ value: c.id, label: c.title })),
    );
  if (form === "rulesProposeEffects")
    fields = (
      <>
        <p className="muted">
          Перенесите результат выбранного свойства. Соперник увидит оригинальную
          карту и изменения, затем подтвердит их одним действием. Это
          согласованное разрешение карты, а не автоматическая проверка её
          условий.
        </p>
        <label>
          Источник свойства
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="context">Текущее задание / тактика</option>
            {ownCards
              .filter((c) => ["Действие", "Цель", "Проект"].includes(c.kind))
              .map((c) => (
                <option value={"hand:" + c.id} key={c.id}>
                  {c.kind}: {c.title}
                </option>
              ))}
            {b &&
              CARD_CATALOG.filter(
                (c) =>
                  c.kind === "Тактика" &&
                  c.seat === s &&
                  c.tags.includes(b.theater === "space" ? "Space" : "Ground"),
              ).map((c) => (
                <option key={c.id} value={"tactic:" + c.id}>
                  Тактика / дополнительная: {c.title}
                </option>
              ))}
            {g.markers
              .filter((m) => m.active && m.sourceCardId)
              .map((m) => (
                <option value={"marker:" + m.id} key={m.id}>
                  Мишень: {m.title}
                </option>
              ))}
          </select>
        </label>
        {select("ability", "Способность тактики", [
          { value: "bottom", label: "Нижняя" },
          { value: "top", label: "Верхняя" },
        ])}
        {field("reason", "Какое свойство и условие сработали", "", "textarea")}
        {operations.map(showEffect)}
        <button
          type="button"
          className="button subtle"
          onClick={() =>
            setOperations((a) => [
              ...a,
              { kind: "loyalty", seat: s, system: selected, amount: 1 },
            ])
          }
        >
          + Добавить изменение
        </button>
        <p className="muted footnote">
          Обычные очки карты цели начисляются по её метаданным автоматически.
          «Репутация» здесь нужна только для дополнительных/переменных эффектов.
        </p>
      </>
    );
  return (
    <section className="panel rule-panel">
      <div className="row-between">
        <h2>Управление партией</h2>
        <span className="pill">
          {g.status === "setup"
            ? "Подготовка"
            : b
              ? `Бой · ${b.theater === "space" ? "космос" : "поверхность"} · ${b.round}`
              : r.mission
                ? "Задание"
                : d.phase === "assignment"
                  ? "Назначение"
                  : d.phase === "refresh"
                    ? "Обновление"
                    : "Командование"}
        </span>
      </div>
      <p className="muted">
        Основные ограничения хода проверяются сервером. Индивидуальные свойства
        карт доступны через согласованное применение эффектов.
      </p>
      {r.adjudication ? (
        <>
          <h3>Применение свойства карты</h3>
          {r.sourceDefinition && (
            <div className="rule-source-card">
              <CardArt
                art={r.sourceDefinition.art}
                title={r.sourceDefinition.title}
              />
              <strong>{r.sourceDefinition.title}</strong>
            </div>
          )}
          <p className="rule-quote">{r.adjudication.reason}</p>
          <ol className="effect-summary">
            {r.adjudication.operations.map((op, i) => (
              <li key={i}>
                {effectNames[op.kind] ?? op.kind}
                {op.targetName ? ` · ${op.targetName}` : ""}
                {op.system ? ` · ${systemName(String(op.system))}` : ""}
                {op.deck ? ` · ${op.deck}` : ""}
                {op.keep !== undefined ? ` · в руку: ${op.keep}` : ""}
                {op.discardLimit !== undefined
                  ? ` · сбросить до: ${op.discardLimit}`
                  : ""}
                {op.amount !== undefined ? ` · ${op.amount}` : ""}
                {op.unitType
                  ? ` · ${UNIT_TYPES[String(op.unitType)]?.name ?? op.unitType}`
                  : ""}
              </li>
            ))}
          </ol>
          {r.adjudication.actor === s ? (
            <button
              className="button subtle"
              disabled={!allowed("rulesCancelEffects")}
              onClick={() => act("rulesCancelEffects")}
            >
              Отозвать предложение
            </button>
          ) : (
            <div className="action-row">
              <button
                className="button primary"
                disabled={!allowed("rulesDecideEffects")}
                onClick={() => act("rulesDecideEffects", { approve: true })}
              >
                Подтвердить изменения
              </button>
              <button
                className="button subtle"
                disabled={!allowed("rulesDecideEffects")}
                onClick={() => act("rulesDecideEffects", { approve: false })}
              >
                Отклонить
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          {g.status === "setup" && (
            <div className="notice">
              Настройки подготовлены автоматически. Альянс выбирает базу, затем
              обе стороны подтверждают дислокацию. Империя не видит положение
              базы.{" "}
              {s === "rebels" && (
                <strong>
                  Текущая база: {d.base ? systemName(d.base) : "не выбрана"}
                </strong>
              )}
            </div>
          )}
          {g.status === "setup" && (
            <>
              <ol className="setup-steps">
                <li>
                  {s === "rebels"
                    ? d.base
                      ? "Тайная база выбрана"
                      : "Выберите тайную базу"
                    : "Тайную базу выбирает только Альянс; её положение вам недоступно"}
                </li>
                <li>Распределите свои стартовые силы</li>
                <li>Подтвердите свою подготовку и дождитесь соперника</li>
              </ol>
              {setupIssues(g, s).map((issue) => (
                <p key={issue.code} className="setup-warning">
                  {issue.text}
                </p>
              ))}
              {g.settings.approvals.includes(s) && (
                <p className="notice">
                  Ваша подготовка подтверждена. Изменение базы или расстановки
                  снимет подтверждения обеих сторон.
                </p>
              )}
            </>
          )}
          {d.phase === "assignment" && g.status === "active" && (
            <div className="assignment-list">
              {r.assignments[s].map((a) => (
                <div className="marker" key={a.cardId}>
                  <div>
                    <strong>
                      {ownCards.find((c) => c.id === a.cardId)?.title}
                    </strong>
                    <small>
                      {a.leaders
                        .map((id) => d.leaders.find((l) => l.id === id)?.name)
                        .join(", ")}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          )}
          {g.status === "active" &&
            d.phase === "assignment" &&
            d.ready.includes(s) && (
              <p className="notice">
                Назначения завершены. Ждём готовности соперника.
              </p>
            )}
          {r.refresh?.ready.includes(s) && (
            <p className="notice">
              Вы завершили этот шаг обновления. Ждём соперника.
            </p>
          )}
          {refreshBlocked && (
            <p className="setup-warning">
              {r.refresh?.step === "production"
                ? "Выберите производство или пропуск для каждого ресурса."
                : r.refresh?.step === "deployment"
                  ? "Дислоцируйте готовые отряды или оставьте их в очереди."
                  : "Сбросьте лишние задания: на руке должно остаться не больше 10."}
            </p>
          )}
          {r.mission && (
            <div className="notice">
              <strong>{selectedCard?.title ?? "Раскрытое задание"}</strong> ·{" "}
              {systemName(r.mission.system)}
              <p>
                {r.mission.step === "opposition"
                  ? "Ожидается решение о помехах"
                  : r.mission.rolls?.success
                    ? "Успех: примените свойство карты"
                    : "Провал: завершите задание без эффекта"}
              </p>
              {r.mission.declaration && (
                <small>
                  Заявлено по карте: {r.mission.declaration.skill},{" "}
                  {r.mission.declaration.level} значков,{" "}
                  {r.mission.declaration.attempt ? "попытка" : "выполнение"}.
                </small>
              )}
            </div>
          )}
          {b && (
            <>
              <p>
                {systemName(b.system)} · шаг:{" "}
                {
                  (
                    {
                      reinforce: "добавить командира",
                      tactics: "закрытые тактики",
                      abilities: "применить способности",
                      attack: "атака",
                      allocate: "назначить урон",
                      retreat: "отступление",
                      objective: "цели после боя",
                    } as Record<string, string>
                  )[b.step]
                }
              </p>
              <div className="choice-seats">
                {(["empire", "rebels"] as Seat[]).map((seat) => (
                  <div className={"choice-card " + seat} key={seat}>
                    <strong>{seat === "empire" ? "Империя" : "Альянс"}</strong>
                    {b.choices[seat] ? (
                      <CardArt
                        art={cardById(b.choices[seat]!)?.art}
                        title={cardById(b.choices[seat]!)?.title ?? "Тактика"}
                      />
                    ) : (
                      <p>
                        {r.submitted?.[seat]
                          ? "Выбор подтверждён"
                          : "Ожидаем выбор"}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              {b.rolls.length > 0 && (
                <div className="dice-line">
                  {b.rolls.map((d) => (
                    <span className={"die " + d.color} key={d.id}>
                      {["·", "●", "✦", "◆"][d.face]}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
          {r.refresh && (
            <p className="notice">
              Шаг обновления:{" "}
              {
                (
                  {
                    objectives: "цели в начале фазы",
                    immediate: "размещение немедленной цели",
                    handLimit:
                      "новые задания: сбросьте лишние, если на руке больше 10",
                    recruit: "вербовка",
                    production: "производство по ресурсам",
                    deployment: "дислокация готовых отрядов",
                  } as Record<string, string>
                )[r.refresh.step]
              }
              .
            </p>
          )}
          <div className="rule-actions">
            {available
              .filter(
                (a) =>
                  !["rulesDecideEffects", "rulesCancelEffects"].includes(a),
              )
              .map((a) => {
                const direct: Record<string, string> = {
                  rulesSetupConfirm: g.settings.approvals.includes(s)
                    ? "Подготовка подтверждена"
                    : "Подтвердить подготовку",
                  rulesStart: "Начать партию",
                  rulesReady: d.ready.includes(s)
                    ? "Готовность подтверждена"
                    : "Завершить назначения",
                  rulesPass: "Спасовать до конца фазы",
                  rulesRevealBase: "Раскрыть свою базу",
                  rulesCombatRoll: "Бросить кубики атаки",
                  rulesFinishAttack: "Завершить боевые действия",
                  rulesRefreshNext: "Завершить шаг обновления",
                  rulesEndBattle: "Закончить бой после целей",
                };
                return (
                  <button
                    key={a}
                    className={
                      "button " +
                      (a === "rulesProposeEffects" ? "subtle" : "primary")
                    }
                    disabled={
                      busy ||
                      (a === "rulesRefreshNext" && refreshBlocked) ||
                      (a === "rulesSetupConfirm" &&
                        (g.settings.approvals.includes(s) ||
                          setupIssues(g, s).length > 0))
                    }
                    onClick={() => (direct[a] ? act(a) : open(a))}
                  >
                    {direct[a] ?? labels[a] ?? a}
                  </button>
                );
              })}
          </div>
          {available.length === 0 && (
            <div className="notice">
              Ожидаем решение соперника. Тайм-аута нет.
            </div>
          )}
          <details className="deck-counts">
            <summary>Колоды и закрытые сведения</summary>
            <div className="deck-count-grid">
              {Object.entries(r.deckCounts ?? {}).map(([key, count]) => (
                <span key={key}>
                  {
                    (
                      {
                        empireMission: "Задания Империи",
                        rebelsMission: "Задания Альянса",
                        empireAction: "Действия Империи",
                        rebelsAction: "Действия Альянса",
                        objective: "Цели",
                        project: "Проекты",
                      } as any
                    )[key]
                  }
                  : {count}
                </span>
              ))}
            </div>
          </details>
        </>
      )}
      {form && (
        <div className="modal-backdrop">
          <section
            className="modal rule-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={labels[form] ?? form}
          >
            <button
              className="close-modal"
              aria-label="Закрыть"
              onClick={() => setForm(null)}
            >
              ×
            </button>
            <h2>{labels[form] ?? form}</h2>
            <form
              ref={formRef}
              onChange={() => {
                if (formRef.current)
                  sessionStorage.setItem(
                    `draft:${g.id}:${s}:rules:${form}`,
                    JSON.stringify({
                      fields: Object.fromEntries(new FormData(formRef.current)),
                      source,
                      operations,
                    }),
                  );
              }}
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget),
                  p: Record<string, any> = Object.fromEntries(f);
                if (
                  [
                    "rulesAssign",
                    "rulesActivate",
                    "rulesRetreat",
                    "rulesCombatReroll",
                    "rulesCargoLoss",
                    "rulesInspectFinish",
                    "rulesMobilize",
                    "rulesImmediateObjective",
                    "rulesCancelTactic",
                  ].includes(form)
                ) {
                  for (const key of [
                    "leaders",
                    "units",
                    "dice",
                    "ids",
                    "systems",
                  ])
                    p[key] = f.getAll(key);
                }
                if (form === "rulesScoreObjective")
                  p.discardIds = f.getAll("discardIds");
                if (form === "rulesAssign")
                  p.declaration = {
                    skill: p.skill,
                    level: Number(p.level),
                    attempt: p.attempt === "true",
                  };
                if (form === "rulesCancelTactic")
                  p.cancel = p.cancel === "true";
                if (form === "rulesMissionEffect") {
                  p.units = f.getAll("units");
                  p.destroyBunker = f.has("destroyBunker");
                  p.removeSabotage = f.has("removeSabotage");
                }
                if (form === "rulesProduce") p.slot = Number(p.slot);
                if (form === "rulesRollDice")
                  for (const color of ["red", "black", "green"])
                    p[color] = Number(p[color]);
                if (form === "rulesTacticAbility")
                  p.targets = Array.from(f.entries())
                    .filter(
                      ([key, value]) =>
                        key.startsWith("tacticDamage:") && Number(value) > 0,
                    )
                    .map(([key, value]) => ({
                      id: key.slice("tacticDamage:".length),
                      amount: Number(value),
                    }));
                if (form === "rulesAssignDamage")
                  p.targets = d.units
                    .filter(
                      (u) =>
                        b &&
                        u.system === b.system &&
                        UNIT_TYPES[u.type].seat !== s,
                    )
                    .map((u) => ({
                      id: u.id,
                      black: Number(f.get(u.id + ":black") ?? 0),
                      red: Number(f.get(u.id + ":red") ?? 0),
                      direct: Number(f.get(u.id + ":direct") ?? 0),
                    }))
                    .filter((t) => t.black + t.red + t.direct > 0);
                if (form === "rulesProposeEffects") {
                  p.operations = operations;
                  if (source.startsWith("hand:")) p.cardId = source.slice(5);
                  if (source.startsWith("tactic:"))
                    p.catalogId = source.slice(7);
                  if (source.startsWith("marker:"))
                    p.markerId = source.slice(7);
                }
                const result = await send(form, p);
                if (result === true) {
                  sessionStorage.removeItem(`draft:${g.id}:${s}:rules:${form}`);
                  setForm(null);
                }
              }}
            >
              {error && (
                <div className="alert" role="alert">
                  {error}
                </div>
              )}
              {fields}
              <button
                type="submit"
                hidden={form === "rulesSetupMove"}
                className="button primary full"
                disabled={
                  busy ||
                  !formCanSubmit ||
                  (form === "rulesProposeEffects" && !operations.length)
                }
              >
                {busy ? "Сохраняем…" : "Подтвердить"}
              </button>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
