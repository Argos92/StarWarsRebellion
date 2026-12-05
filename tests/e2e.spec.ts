import { test, expect } from "@playwright/test";
import { CARD_CATALOG } from '../shared/components';
import { randomUUID as ruleCommandId } from 'node:crypto';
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
    for(const context of [rebels,empire]){
      const state=await(await context.request.get('/api/game')).json();
      const response=await context.request.post('/api/game/commands',{headers:{Origin:'http://localhost:3001'},data:{commandId:ruleCommandId(),expectedRevision:state.revision,type:'rulesPass',payload:{}}});expect(response.ok()).toBeTruthy();
    }
    const current=store.game(),goal=CARD_CATALOG.find(c=>c.title==='Leave No One Behind')!;
    current.digital!.cards.push({id:'browser-objective',catalogId:goal.id,title:goal.title,kind:'Цель',seat:'rebels',played:false,text:''});store.save(current);
    await rp.reload();await rp.getByRole('button',{name:'Выполнить цель с проверкой условий'}).click();await rp.locator('.rule-dialog select[name=cardId]').selectOption('browser-objective');await rp.locator('.rule-dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(rp.locator('.rule-dialog')).toHaveCount(0);expect(store.game().digital!.cards.find(c=>c.id==='browser-objective')!.played).toBeTruthy();
    expect(errors).toEqual([]);
  } finally {
    await empire.close();
    await rebels.close();
  }
});
