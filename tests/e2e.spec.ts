import { UNIT_TYPES } from "../shared/catalog";
import { setupSystemName } from "../shared/setup-flow";
import { test, expect } from "@playwright/test";
import { CARD_CATALOG } from "../shared/components";
import { randomUUID as ruleCommandId } from "node:crypto";
import { initial } from "../server/game";
import { Store } from "../server/store";
import { randomUUID } from "node:crypto";
let store: Store;
test.beforeAll(() => {
  store = new Store("/tmp/rebellion-browser-test.sqlite");
  store.db.exec(
    "DELETE FROM game;DELETE FROM invitations;DELETE FROM sessions;DELETE FROM receipts;DELETE FROM notes;",
  );
  store.db.close();
  store = new Store("/tmp/rebellion-browser-test.sqlite");
});
test.afterAll(() => store.db.close());
test("desktop demo navigation, system selection and mobile layout", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Галактика в огне" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Корусант, отрядов/ }).click();
  await expect(page.locator(".system-info h2")).toHaveText("Корусант");
  await page.screenshot({ path: "/tmp/rebellion-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Боевой штаб", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Кинематографический бой" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Галактика", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Галактика в огне" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({ path: "/tmp/rebellion-mobile.png", fullPage: true });
  await page.getByLabel("Раздел приложения").selectOption("notes");
  await expect(
    page.getByRole("heading", { name: "Секретный канал" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("two independent players connect, prepare, persist a closed tactic and reveal", async ({
  browser,
}) => {
  const empire = await browser.newContext(),
    rebels = await browser.newContext();
  const ep = await empire.newPage(),
    rp = await rebels.newPage();
  try {
    const enter = async (page: typeof ep, seat: "empire" | "rebels") => {
      const token = store.invite(seat);
      await page.goto(`/#invite=${token}`);
      await expect(
        page.getByRole("heading", { name: "Занять место" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Подтвердить вход" }).click();
      await expect(
        page.getByRole("heading", { name: "Перед первым выстрелом" }),
      ).toBeVisible();
    };
    await enter(ep, "empire");
    await enter(rp, "rebels");
    await rp
      .getByRole("button", { name: "Выбрать тайную базу", exact: true })
      .click();
    await rp.locator(".modal select[name=system]").selectOption("hoth");
    await rp
      .locator(".modal")
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    await expect(rp.locator(".modal")).toHaveCount(0);
    await rp.getByRole("button", { name: "Изменить", exact: true }).click();
    await rp
      .locator("textarea[name=preparation]")
      .fill("Проверка цифрового стола");
    await rp
      .locator(".modal")
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    await expect(rp.locator(".modal")).toHaveCount(0);
    await rp.getByRole("button", { name: "Подтвердить редакцию" }).click();
    await ep.reload();
    await ep.getByRole("button", { name: "Подготовка", exact: true }).click();
    await ep.getByRole("button", { name: "Подтвердить редакцию" }).click();
    await expect(
      ep.getByRole("button", { name: "Начать партию" }),
    ).toBeVisible();
    await ep.getByRole("button", { name: "Начать партию" }).click();
    // Use real HTTP commands to arrange the battle; browser checks the information boundary.
    async function cmd(context: typeof empire, type: string, payload: any) {
      const state = await (await context.request.get("/api/game")).json();
      const r = await context.request.post("/api/game/commands", {
        headers: { Origin: "http://localhost:3001" },
        data: {
          commandId: randomUUID(),
          expectedRevision: state.revision,
          type,
          payload,
        },
      });
      expect(r.ok()).toBeTruthy();
    }
    await cmd(rebels, "checkpoint", {
      phase: "Космический бой",
      text: "Бой у Явина",
      next: "rebels",
    });
    await cmd(rebels, "openChoice", {
      title: "Явин · космос · 1",
      resolver: "empire",
    });
    await rp.reload();
    await rp.getByRole("button", { name: "Боевой штаб", exact: true }).click();
    await rp.getByRole("button", { name: "Подтвердить тактику" }).click();
    await rp.locator("textarea[name=value]").fill("SECRET_BROWSER_TACTIC");
    await rp
      .getByRole("button", { name: "Зафиксировать закрытый выбор" })
      .click();
    await expect(rp.locator(".modal")).toHaveCount(0);
    await ep.reload();
    await ep.getByRole("button", { name: "Боевой штаб", exact: true }).click();
    await expect(
      ep.getByText("SECRET_BROWSER_TACTIC", { exact: true }),
    ).toHaveCount(0);
    await expect(
      ep.getByText("Выбор зафиксирован", { exact: true }),
    ).toBeVisible();
    await rp.reload();
    await rp.getByRole("button", { name: "Боевой штаб", exact: true }).click();
    await expect(
      rp.getByText("SECRET_BROWSER_TACTIC", { exact: true }),
    ).toBeVisible();
    await ep.getByRole("button", { name: "Подтвердить тактику" }).click();
    await ep.locator("textarea[name=value]").fill("Имперская тактика");
    await ep
      .getByRole("button", { name: "Зафиксировать закрытый выбор" })
      .click();
    await expect(
      ep.getByText("SECRET_BROWSER_TACTIC", { exact: true }),
    ).toBeVisible();
    await expect(
      ep.getByText("Требуется разрешение", { exact: true }),
    ).toBeVisible();
    await ep.getByRole("button", { name: "Разрешить эффекты" }).click();
    await ep
      .locator("textarea[name=text]")
      .fill("Эффекты применены, раунд сражения завершён");
    await ep.locator("input[name=complete]").check();
    await ep
      .locator(".modal")
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    await expect(
      ep.getByRole("heading", { name: "Бой не объявлен" }),
    ).toBeVisible();
    await rp.reload();
    await rp
      .getByRole("navigation")
      .getByRole("button", { name: "Мои карты", exact: true })
      .click();
    await rp.getByLabel("Поиск карт").fill("EARLY PROMOTION");
    // This is an imperial card; use the empire's own catalog to take it.
    await ep
      .getByRole("navigation")
      .getByRole("button", { name: "Мои карты", exact: true })
      .click();
    await ep.getByLabel("Поиск карт").fill("EARLY PROMOTION");
    await ep
      .locator(".catalog-card")
      .getByRole("button", { name: "Взять в руку" })
      .click();
    await expect(ep.locator(".game-card h3")).toHaveText("EARLY PROMOTION");
    await rp.reload();
    await rp
      .getByRole("navigation")
      .getByRole("button", { name: "Мои карты", exact: true })
      .click();
    await expect(rp.locator(".game-card")).toHaveCount(0);
    await ep
      .locator(".game-card")
      .getByRole("button", { name: "Разыграть", exact: true })
      .click();
    await expect(ep.locator(".game-card")).toHaveCount(0);
    await rp.reload();
    await rp
      .getByRole("navigation")
      .getByRole("button", { name: "Мои карты", exact: true })
      .click();
    await expect(
      rp.locator("details.ruling").filter({ hasText: "EARLY PROMOTION" }),
    ).toHaveCount(1);
  } finally {
    await empire.close();
    await rebels.close();
  }
});

test("original board, leader artwork, local atlas preview and searchable catalog", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Оригинальное поле" }),
  ).toBeVisible();
  await expect(page.locator(".original-board-map")).toBeVisible();
  await expect(page.locator(".original-portrait")).toHaveCount(3);
  await page.getByRole("button", { name: /Альдераан, отрядов/ }).click();
  await expect(page.locator(".system-info h2")).toHaveText("Альдераан");
  await page.getByRole("button", { name: "Схема", exact: true }).click();
  await expect(page.locator(".original-board-map")).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Мои карты", exact: true })
    .click();
  await page.getByLabel("Сторона каталога").selectOption("all");
  await page.getByLabel("Поиск карт").fill("TRACK THEM");
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Рассмотреть TRACK THEM", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const art = page.locator(".large-card-art");
  await expect(art).toBeVisible();
  const image = await art.evaluate(async (el) => {
    const url = getComputedStyle(el).backgroundImage.slice(5, -2);
    const im = new Image();
    im.src = url;
    await im.decode();
    return { width: im.naturalWidth, height: im.naturalHeight };
  });
  expect(image.width).toBeGreaterThan(1000);
  await page.screenshot({
    path: "/tmp/rebellion-original-card.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Закрыть", exact: true }).click();
  await page.getByRole("button", { name: "Галактика", exact: true }).click();
  await page.getByRole("button", { name: "Оригинал", exact: true }).click();
  await page.screenshot({
    path: "/tmp/rebellion-original-board.png",
    fullPage: true,
  });
  expect(failures).toEqual([]);
});

test("rule-guided setup, private base and command phase work in two browsers", async ({
  browser,
}) => {
  store.save(initial());
  store.db.exec(
    "DELETE FROM sessions;DELETE FROM invitations;DELETE FROM receipts;",
  );
  const empire = await browser.newContext(),
    rebels = await browser.newContext();
  const ep = await empire.newPage(),
    rp = await rebels.newPage();
  const errors: string[] = [];
  for (const p of [ep, rp]) p.on("pageerror", (e) => errors.push(e.message));
  try {
    for (const [page, seat] of [
      [ep, "empire"],
      [rp, "rebels"],
    ] as const) {
      await page.goto("/#invite=" + store.invite(seat));
      await page.getByRole("button", { name: "Подтвердить вход" }).click();
      await expect(
        page.getByRole("heading", { name: "Перед первым выстрелом" }),
      ).toBeVisible();
    }
    await rp
      .getByRole("button", { name: "Подготовить партию", exact: true })
      .click();
    await expect(rp.getByText("Текущая база: не выбрана")).toBeVisible();
    const base = store.game().digital!.probeDeck[0];

    await ep.reload();
    await expect(
      ep
        .locator(".rule-panel")
        .getByRole("button", { name: "Выбрать тайную базу", exact: true }),
    ).toHaveCount(0);
    await expect(
      rp.getByRole("button", { name: "Подтвердить подготовку", exact: true }),
    ).toBeDisabled();
    await rp
      .locator(".rule-panel")
      .getByRole("button", { name: "Стартовая дислокация", exact: true })
      .click();
    await rp
      .getByLabel("Количество: " + UNIT_TYPES.trooper.name, { exact: true })
      .fill("2");
    await rp
      .getByLabel("Количество: " + UNIT_TYPES.xwing.name, { exact: true })
      .fill("1");
    await rp.getByLabel("Пункт назначения расстановки").selectOption(base);
    await rp
      .getByRole("button", {
        name: "Переместить выбранные отряды",
        exact: true,
      })
      .click();
    await expect(rp.getByRole("status")).toHaveText(
      "Перемещено: 3 · " + setupSystemName(base),
    );
    expect(
      store
        .game()
        .digital!.units.filter(
          (u) => u.system === base && UNIT_TYPES[u.type].seat === "rebels",
        ),
    ).toHaveLength(3);
    await rp.setViewportSize({ width: 390, height: 844 });
    expect(
      await rp.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await rp.screenshot({
      path: "/tmp/rebellion-setup-mobile.png",
      fullPage: true,
    });
    await rp
      .locator(".setup-source")
      .filter({ hasText: setupSystemName(base) })
      .click();
    await rp
      .getByRole("button", { name: "Выбрать все в системе", exact: true })
      .click();
    await rp.getByLabel("Пункт назначения расстановки").selectOption("base");
    await rp
      .getByRole("button", {
        name: "Переместить выбранные отряды",
        exact: true,
      })
      .click();
    await expect(rp.getByRole("status")).toHaveText(
      "Перемещено: 3 · База Альянса",
    );
    await rp
      .locator(".rule-dialog")
      .getByRole("button", { name: "Закрыть", exact: true })
      .click();
    await rp.setViewportSize({ width: 1440, height: 1100 });
    await rp
      .locator(".rule-panel")
      .getByRole("button", { name: "Выбрать тайную базу", exact: true })
      .click();
    await rp.locator(".rule-dialog select[name=system]").selectOption(base);
    await rp.locator(".rule-dialog button[type=submit]").click();
    await expect(rp.locator(".rule-dialog")).toHaveCount(0);
    await rp
      .getByRole("button", { name: "Подтвердить подготовку", exact: true })
      .click();
    await ep.reload();
    const hidden = await (await empire.request.get("/api/game")).json();
    expect(hidden.digital.base).toBeNull();
    expect(hidden.rules.decks.objective).toEqual([]);
    await ep
      .getByRole("button", { name: "Подтвердить подготовку", exact: true })
      .click();
    await ep
      .locator(".rule-panel")
      .getByRole("button", { name: "Начать партию", exact: true })
      .click();
    await rp.reload();
    const alliance = store
      .game()
      .digital!.cards.find(
        (c) => c.seat === "rebels" && c.title === "BUILD ALLIANCE",
      )!;
    const mothma = store
      .game()
      .digital!.leaders.find((l) => l.name === "Мон Мотма")!;
    await rp
      .getByRole("button", { name: "Назначить задание", exact: true })
      .click();
    await rp
      .locator(".rule-dialog select[name=cardId]")
      .selectOption(alliance.id);
    await rp
      .locator(`.rule-dialog input[name=leaders][value="${mothma.id}"]`)
      .check();
    await rp
      .locator(".rule-dialog")
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    await expect(rp.locator(".rule-dialog")).toHaveCount(0);
    await rp
      .getByRole("button", { name: "Отменить назначение задания", exact: true })
      .click();
    await rp
      .locator(".rule-dialog select[name=cardId]")
      .selectOption(alliance.id);
    await rp
      .locator(".rule-dialog")
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    await expect(rp.locator(".rule-dialog")).toHaveCount(0);
    expect(store.game().rules!.assignments.rebels).toHaveLength(0);
    await ep.reload();
    await ep
      .getByRole("button", { name: "Завершить назначения", exact: true })
      .click();
    await rp.reload();
    await rp
      .getByRole("button", { name: "Завершить назначения", exact: true })
      .click();
    await expect(
      rp.getByRole("button", { name: "Спасовать до конца фазы" }),
    ).toBeVisible();
    await rp.setViewportSize({ width: 390, height: 844 });
    expect(
      await rp.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await rp.reload();
    await expect(
      rp.getByRole("button", { name: "Спасовать до конца фазы" }),
    ).toBeVisible();
    for (const context of [rebels, empire]) {
      const state = await (await context.request.get("/api/game")).json();
      const response = await context.request.post("/api/game/commands", {
        headers: { Origin: "http://localhost:3001" },
        data: {
          commandId: ruleCommandId(),
          expectedRevision: state.revision,
          type: "rulesPass",
          payload: {},
        },
      });
      expect(response.ok()).toBeTruthy();
    }
    const current = store.game(),
      goal = CARD_CATALOG.find((c) => c.title === "Leave No One Behind")!;
    current.digital!.cards.push({
      id: "browser-objective",
      catalogId: goal.id,
      title: goal.title,
      kind: "Цель",
      seat: "rebels",
      played: false,
      text: "",
    });
    store.save(current);
    await rp.reload();
    await rp
      .getByRole("button", { name: "Выполнить цель с проверкой условий" })
      .click();
    await rp
      .locator(".rule-dialog select[name=cardId]")
      .selectOption("browser-objective");
    await rp
      .locator(".rule-dialog")
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    await expect(rp.locator(".rule-dialog")).toHaveCount(0);
    expect(
      store.game().digital!.cards.find((c) => c.id === "browser-objective")!
        .played,
    ).toBeTruthy();
    expect(errors).toEqual([]);
  } finally {
    await empire.close();
    await rebels.close();
  }
});

test("cinematic battle guides each player through leaders, secret tactics, attacks and retreat", async ({
  browser,
}) => {
  store.save(initial());
  store.db.exec(
    "DELETE FROM sessions;DELETE FROM invitations;DELETE FROM receipts;",
  );
  const ec = await browser.newContext(),
    rc = await browser.newContext(),
    ep = await ec.newPage(),
    rp = await rc.newPage();
  const failures: string[] = [];
  for (const page of [ep, rp])
    page.on("pageerror", (e) => failures.push(e.message));
  const command = (
    seat: "empire" | "rebels",
    type: string,
    payload: any = {},
  ) =>
    store.command(seat, {
      commandId: randomUUID(),
      expectedRevision: store.game().revision,
      type,
      payload,
    });
  const confirm = async (page: typeof rp) => {
    await page
      .locator(".rule-dialog")
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    await expect(page.locator(".rule-dialog")).toHaveCount(0);
  };
  try {
    for (const [page, seat] of [
      [ep, "empire"],
      [rp, "rebels"],
    ] as const) {
      await page.goto("/#invite=" + store.invite(seat));
      await page.getByRole("button", { name: "Подтвердить вход" }).click();
      await expect(
        page.getByRole("heading", { name: "Перед первым выстрелом" }),
      ).toBeVisible();
    }
    command("rebels", "rulesPrepare");
    command("rebels", "rulesBase", {
      system: store.game().digital!.probeDeck[0],
    });
    command("rebels", "rulesSetupConfirm");
    command("empire", "rulesSetupConfirm");
    command("rebels", "rulesStart");
    command("rebels", "rulesReady");
    command("empire", "rulesReady");
    const game = store.game();
    game.digital!.units = [
      { id: "browser-r", type: "corvette", system: "naboo", damage: 0 },
      { id: "browser-e", type: "assault", system: "naboo", damage: 0 },
    ];
    const { beginBattle } = await import("../server/rules/combat");
    const { GRAPH } = await import("../server/rules/data");
    const destination = GRAPH.naboo[0];
    game.digital!.loyalty[destination] = "rebels";
    beginBattle(game, "naboo", "rebels", []);
    store.save(game);
    for (const [page, seat, name] of [
      [rp, "rebels", "Лея Органа"],
      [ep, "empire", "Дарт Вейдер"],
    ] as const) {
      await page.reload();
      await page
        .getByRole("button", { name: "Добавить командира в бой", exact: true })
        .click();
      await page
        .locator(".rule-dialog select[name=leaderId]")
        .selectOption(
          store.game().digital!.leaders.find((l) => l.name === name)!.id,
        );
      await confirm(page);
    }
    for (const [page, seat, title] of [
      [rp, "rebels", "Escort"],
      [ep, "empire", "Reinforcements"],
    ] as const) {
      await page.reload();
      await page
        .getByRole("button", { name: "Выбрать тактику", exact: true })
        .click();
      const card = CARD_CATALOG.find(
        (c) => c.title === title && c.kind === "Тактика",
      )!;
      await page
        .locator(`.rule-dialog input[name=cardId][value="${card.id}"]`)
        .check();
      await confirm(page);
      if (seat === "rebels") {
        const view = await (await ec.request.get("/api/game")).json();
        expect(view.rules.battle.choices.rebels).toBeUndefined();
      }
    }
    for (const page of [rp, ep]) {
      await page.reload();
      await page
        .getByRole("button", { name: "Применить способность", exact: true })
        .click();
      await page
        .locator(".rule-dialog select[name=ability]")
        .selectOption("bottom");
      await confirm(page);
    }
    for (const page of [rp, ep]) {
      await page.reload();
      await page
        .getByRole("button", { name: "Бросить кубики атаки", exact: true })
        .click();
      await expect(
        page.getByRole("button", {
          name: "Завершить боевые действия",
          exact: true,
        }),
      ).toBeVisible();
      const rolled = store.game();
      for (const die of rolled.rules!.battle!.rolls) die.face = 0;
      store.save(rolled);
      await page.reload();
      await page
        .getByRole("button", { name: "Завершить боевые действия", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Назначить урон", exact: true })
        .click();
      await confirm(page);
    }
    await rp.reload();
    await rp
      .getByRole("button", { name: "Решение об отступлении", exact: true })
      .click();
    await rp
      .locator(".rule-dialog select[name=system]")
      .selectOption(destination);
    await rp
      .locator('.rule-dialog input[name=units][value="browser-r"]')
      .check();
    await confirm(rp);
    await ep.reload();
    await ep
      .getByRole("button", { name: "Решение об отступлении", exact: true })
      .click();
    await ep.locator(".rule-dialog select[name=system]").selectOption("");
    await confirm(ep);
    await rp.reload();
    await rp
      .getByRole("button", { name: "Закончить бой после целей", exact: true })
      .click();
    expect(store.game().rules!.battle).toBeUndefined();
    expect(
      store.game().digital!.units.find((u) => u.id === "browser-r")!.system,
    ).toBe(destination);
    expect(failures).toEqual([]);
  } finally {
    await ec.close();
    await rc.close();
  }
});

test("refresh guides both factions through recruitment, matching resources, deployment and the next round", async ({
  browser,
}) => {
  test.setTimeout(90000);
  store.save(initial());
  store.db.exec(
    "DELETE FROM sessions;DELETE FROM invitations;DELETE FROM receipts;",
  );
  const ec = await browser.newContext(),
    rc = await browser.newContext(),
    ep = await ec.newPage(),
    rp = await rc.newPage();
  const failures: string[] = [];
  for (const page of [ep, rp])
    page.on("pageerror", (e) => failures.push(e.message));
  const command = (
    seat: "empire" | "rebels",
    type: string,
    payload: any = {},
  ) =>
    store.command(seat, {
      commandId: randomUUID(),
      expectedRevision: store.game().revision,
      type,
      payload,
    });
  const confirm = async (page: typeof rp) => {
    await page
      .locator(".rule-dialog")
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    await expect(page.locator(".rule-dialog")).toHaveCount(0);
  };
  try {
    for (const [page, seat] of [
      [ep, "empire"],
      [rp, "rebels"],
    ] as const) {
      await page.goto("/#invite=" + store.invite(seat));
      await page.getByRole("button", { name: "Подтвердить вход" }).click();
      await expect(
        page.getByRole("heading", { name: "Перед первым выстрелом" }),
      ).toBeVisible();
    }
    command("rebels", "rulesPrepare");
    command("rebels", "rulesBase", {
      system: store.game().digital!.probeDeck[0],
    });
    command("rebels", "rulesSetupConfirm");
    command("empire", "rulesSetupConfirm");
    command("rebels", "rulesStart");
    command("rebels", "rulesReady");
    command("empire", "rulesReady");
    const game = store.game(),
      regular = CARD_CATALOG.find((c) => c.title === "Popular Support")!;
    game.digital!.cards = game.digital!.cards.filter(
      (c) => c.catalogId !== regular.id,
    );
    game.rules!.decks.objective = [
      regular.id,
      ...game.rules!.decks.objective.filter((id) => id !== regular.id),
    ];
    game.digital!.queue.push({
      id: "browser-ready",
      type: "trooper",
      seat: "rebels",
      remaining: 1,
    });
    store.save(game);
    for (const page of [rp, ep]) {
      await page.reload();
      await page
        .getByRole("button", { name: "Спасовать до конца фазы", exact: true })
        .click();
    }
    for (let stage = 0; stage < 2; stage++)
      for (const page of [rp, ep]) {
        await page.reload();
        await page
          .locator(".rule-panel")
          .getByRole("button", {
            name: "Завершить шаг обновления",
            exact: true,
          })
          .click();
      }
    expect(store.game().rules!.refresh!.step).toBe("recruit");
    for (const page of [rp, ep]) {
      await page.reload();
      await page
        .getByRole("button", { name: "Завербовать командира", exact: true })
        .click();
      await page.locator(".rule-dialog input[name=catalogId]").first().check();
      expect(
        await page
          .locator(".rule-dialog select[name=leaderName] option")
          .count(),
      ).toBeLessThanOrEqual(3);
      await confirm(page);
    }
    expect(store.game().rules!.refresh!.step).toBe("production");
    for (const [page, seat] of [
      [rp, "rebels"],
      [ep, "empire"],
    ] as const) {
      let produced = false;
      while (
        store.game().rules!.refresh!.resources[seat].some((x) => !x.used)
      ) {
        await page.reload();
        await page
          .locator(".rule-panel")
          .getByRole("button", { name: "Произвести отряд", exact: true })
          .click();
        const slot = Number(
            await page.locator(".rule-dialog select[name=slot]").inputValue(),
          ),
          icon = store.game().rules!.refresh!.resources[seat][slot].icon;
        const choices = await page
          .locator(".rule-dialog select[name=unitType] option")
          .evaluateAll((options) =>
            options.map((o) => (o as HTMLOptionElement).value).filter(Boolean),
          );
        for (const id of choices) expect(UNIT_TYPES[id].buildIcon).toBe(icon);
        await page
          .locator(".rule-dialog select[name=unitType]")
          .selectOption(!produced && choices.length ? choices[0] : "");
        if (choices.length) produced = true;
        await confirm(page);
      }
      await page
        .locator(".rule-panel")
        .getByRole("button", { name: "Завершить шаг обновления", exact: true })
        .click();
    }
    expect(store.game().rules!.refresh!.step).toBe("deployment");
    await rp.reload();
    await rp
      .getByRole("button", { name: "Дислоцировать отряд", exact: true })
      .click();
    await rp
      .locator(".rule-dialog select[name=id]")
      .selectOption("browser-ready");
    const targets = await rp
      .locator(".rule-dialog select[name=system] option")
      .evaluateAll((options) =>
        options.map((o) => (o as HTMLOptionElement).value),
      );
    expect(targets).toContain("base");
    await rp.locator(".rule-dialog select[name=system]").selectOption("base");
    await confirm(rp);
    for (const [page, seat] of [
      [rp, "rebels"],
      [ep, "empire"],
    ] as const) {
      while (
        store
          .game()
          .digital!.queue.some((q) => q.seat === seat && q.remaining === 0)
      ) {
        await page.reload();
        await page
          .getByRole("button", {
            name: "Оставить отряд в очереди",
            exact: true,
          })
          .click();
        await confirm(page);
      }
      await page.reload();
      await page
        .locator(".rule-panel")
        .getByRole("button", { name: "Завершить шаг обновления", exact: true })
        .click();
    }
    expect(store.game().digital!.phase).toBe("assignment");
    expect(store.game().round).toBe(2);
    expect(store.game().rules!.refresh).toBeUndefined();
    expect(failures).toEqual([]);
  } finally {
    await ec.close();
    await rc.close();
  }
});
