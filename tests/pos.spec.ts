import { test, expect, type APIRequestContext } from "@playwright/test";
import type { ActiveOrder, Selection, Snapshot } from "../src/lib/pos";

const baseURL = process.env.POS_E2E_URL;
test.use({ channel: "chrome", baseURL });
test.skip(!baseURL, "테스트할 POS 서버의 POS_E2E_URL을 지정해 주세요.");
test.setTimeout(150000);

// 이 테스트가 만든 주문 ID. 정리는 여기에 있는 주문만 건드린다.
const created = new Set<number>();
// 화면의 생성 응답에서 ID를 읽는 작업. 정리 전에 끝나기를 기다린다.
const tracking: Promise<void>[] = [];

const readState = async (request: APIRequestContext): Promise<Snapshot> =>
  (await request.get("/api/state")).json();

// 확정한 주문은 취소할 수 없으므로 남은 음료를 조리 완료한 뒤 퇴실시킨다.
async function cleanup(request: APIRequestContext) {
  await Promise.allSettled(tracking);
  const mine = async () => (await readState(request)).active.filter((order) => created.has(order.id));
  for (let pass = 0; pass < 3; pass += 1) {
    const orders = await mine();
    if (!orders.length) return;
    for (const order of orders) {
      for (const item of order.items) {
        if (item.status === "awaiting_cook") await request.post(`/api/items/${item.id}/start`);
        if (item.status !== "completed") await request.post(`/api/items/${item.id}/complete`);
      }
      await request.post(`/api/sessions/${order.id}/depart`);
    }
  }
  const left = (await mine()).map((order) => order.id);
  expect(left, "정리하지 못한 테스트 주문").toEqual([]);
}

// 실패하거나 시간이 초과돼도 실행되며, 원래의 실패는 그대로 보고된다.
test.afterEach(async ({ request }) => {
  await cleanup(request);
});

// 퇴실한 주문 2건(A 3명, B 2명)이 주문 내역과 통계에 남는다.
test("두 브라우저의 자리 선택, 주문 확정, 겹친 자리, 자리 이동, 조리, 퇴실과 통계", async ({ page, browser, request }) => {
  const state = () => readState(request);
  const initial = await state();
  expect(initial.active).toHaveLength(0);
  expect((await request.get("/api/health")).ok()).toBeTruthy();

  const drink = (ramen: Selection["ramen"], topping: Selection["topping"] = "none"): Selection => ({ ramen, topping });
  const orangeGrapefruit = drink("orange-grapefruit-lemon");
  // 거부되어야 할 요청이 주문을 만들더라도 정리할 수 있게 ID를 남긴다.
  async function post(data: unknown) {
    const response = await request.post("/api/orders", { data });
    const result = await response.json();
    if (result.order) {
      created.add(result.order.id);
      console.log("Created test order", result.order.id);
    }
    return { status: response.status(), ...result };
  }
  expect((await post({ seats: [1, 2], selections: [orangeGrapefruit] })).status).toBe(400);
  expect((await post({ seats: [21], selections: [orangeGrapefruit] })).status).toBe(400);
  expect((await request.post("/api/orders", { data: "x".repeat(65537) })).status()).toBe(413);
  expect((await request.patch("/api/orders/1")).status()).toBe(404);
  expect((await request.post("/api/orders/1/pay")).status()).toBe(404);
  const find = async (id: number): Promise<ActiveOrder | undefined> =>
    (await state()).active.find((order) => order.id === id);

  const kitchen = await browser.newPage({ baseURL });
  const errors: string[] = [];
  for (const tab of [page, kitchen]) tab.on("pageerror", (error) => errors.push(error.message));
  const isCreate = (url: string, method: string) => method === "POST" && new URL(url).pathname === "/api/orders";
  let submitted = 0;
  page.on("request", (sent) => {
    if (isCreate(sent.url(), sent.method())) submitted += 1;
  });
  // 화면에서 만든 주문은 생성 응답에서 바로 추적한다.
  page.on("response", (response) => {
    if (!isCreate(response.url(), response.request().method())) return;
    tracking.push(response.json().then((result) => {
      if (result?.order) created.add(result.order.id);
    }));
  });
  await Promise.all([page.goto("/"), kitchen.goto("/kitchen")]);
  for (const tab of [page, kitchen]) await expect(tab.getByText("실시간 연결")).toBeVisible({ timeout: 15000 });

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const seat = (number: number) => page.locator("#seat-" + number);
  const drinkButton = (guest: string, name: string) =>
    page.getByRole("group", { name: guest + " 음료", exact: true }).getByRole("button", { name, exact: true });
  const lemon = (guest: string) =>
    page.getByRole("group", { name: guest + " 레몬슬라이스", exact: true }).getByRole("button", { name: "넣기" });
  const ticket = (name: string) => kitchen.getByRole("button", { name, exact: true });
  const form = page.getByRole("heading", { level: 1, name: "주문 받기" });
  const popup = page.getByRole("alertdialog", { name: "주문을 확정하겠습니까?" });
  const slow = { timeout: 12000 };

  // 고른 자리가 없으면 주문 받기가 비활성이고 N도 아무 일도 하지 않는다.
  await expect(button("좌석 1, 선택 가능")).toBeEnabled(slow);
  await expect(button("주문 받기")).toBeDisabled();
  await page.keyboard.press("n");
  await expect(form).toHaveCount(0);

  // 주문 A: 좌석 2, 7, T1 자리 1을 골라 음료를 받는다.
  await seat(2).click();
  await seat(7).click();
  await seat(13).click();
  await expect(button("테이블 T1 자리 1, 선택됨")).toHaveAttribute("aria-pressed", "true");
  await button("주문 받기 · 3명").click();
  await expect(form).toBeVisible();
  await button("주문 확정").click();
  await expect(page.getByText("모든 고객의 음료를 선택해 주세요.")).toBeVisible();
  await expect(popup).toHaveCount(0);
  await drinkButton("좌석 2", "오렌지 + 홍차 + 레몬즙").click();
  await lemon("좌석 2").click();
  await drinkButton("좌석 7", "자몽 + 레몬즙").click();
  await drinkButton("T1 자리 1", "오렌지 + 레몬즙").click();

  // Esc로 배치도에 다녀와도 고른 자리와 메뉴가 남는다.
  async function expectMenuKept() {
    await expect(drinkButton("좌석 2", "오렌지 + 홍차 + 레몬즙")).toHaveAttribute("aria-pressed", "true");
    await expect(lemon("좌석 2")).toHaveAttribute("aria-pressed", "true");
    await expect(drinkButton("좌석 7", "자몽 + 레몬즙")).toHaveAttribute("aria-pressed", "true");
    await expect(drinkButton("T1 자리 1", "오렌지 + 레몬즙")).toHaveAttribute("aria-pressed", "true");
  }
  await page.keyboard.press("Escape");
  await expect(button("좌석 2, 선택됨")).toBeVisible();
  await page.keyboard.press("n");
  await expectMenuKept();

  // 팝업에서는 Ctrl+Enter로 확정되지 않고, Esc는 팝업만 닫는다.
  await page.keyboard.press("Control+Enter");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("좌석 2, 7번, T1 · 3명");
  await expect(popup.getByRole("button", { name: "돌아가기" })).toBeFocused();
  await popup.getByRole("button", { name: "확정", exact: true }).focus();
  await page.keyboard.press("Control+Enter");
  await expect(popup).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
  await expect(form).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  for (const name of ["좌석 2", "좌석 7", "테이블 T1 자리 1"]) await expect(button(name + ", 선택됨")).toBeVisible();

  await button("주문 받기 · 3명").click();
  await expectMenuKept();
  await button("주문 확정").click();
  await popup.getByRole("button", { name: "돌아가기" }).click();
  await expect(popup).toHaveCount(0);
  expect(submitted).toBe(0);
  expect((await state()).active).toHaveLength(0);
  await expect(kitchen.getByText("조리할 주문이 없습니다")).toBeVisible();

  await button("주문 확정").click();
  const [response] = await Promise.all([
    page.waitForResponse((value) => isCreate(value.url(), value.request().method())),
    popup.getByRole("button", { name: "확정", exact: true }).click(),
  ]);
  expect(response.status()).toBe(201);
  const a: number = (await response.json()).order.id;
  created.add(a);
  console.log("Created test order", a);
  await expect(page.getByText(`주문 #${a}번을 주방에 전달했습니다.`)).toBeVisible(slow);
  await expect(form).toHaveCount(0);
  expect(submitted).toBe(1);
  await expect(button(`좌석 2, 조리 대기, 주문 #${a}`)).toBeVisible(slow);
  await expect(button(`좌석 7, 조리 대기, 주문 #${a}`)).toBeVisible();
  await expect(button(`테이블 T1 자리 1, 조리 대기, 주문 #${a}`)).toBeVisible();
  await expect(button("테이블 T1 자리 2, 합석 불가")).toBeDisabled();

  await expect(ticket("좌석 02 오렌지 + 홍차 + 레몬즙 레몬슬라이스 조리 시작")).toBeVisible({ timeout: 8000 });
  await expect(ticket("좌석 07 자몽 + 레몬즙 레몬슬라이스 없음 조리 시작")).toBeVisible();
  await expect(ticket("테이블 T1 오렌지 + 레몬즙 레몬슬라이스 없음 조리 시작")).toBeVisible();
  await expect(kitchen.getByText("조리 완료 0 / 3")).toHaveCount(3);
  await expect(kitchen.getByText(`#${a} · 2, 7번, T1`).first()).toBeVisible();
  const confirmed = (await find(a))!;
  expect(confirmed.seats).toEqual([2, 7, 13]);
  expect(confirmed.status).toBe("awaiting_cook");
  expect(confirmed.confirmedAt).toBeTruthy();
  expect(confirmed.items).toHaveLength(3);

  // 주문 B: 좌석 3, 4의 메뉴를 고르는 중에 다른 화면이 좌석 5, 3을 확정한다.
  await seat(3).click();
  await seat(4).click();
  await button("주문 받기 · 2명").click();
  await drinkButton("좌석 3", "오렌지 + 자몽 + 레몬즙").click();
  await lemon("좌석 3").click();
  const second = await post({
    seats: [5, 3], selections: [drink("grapefruit-lemon"), drink("orange-tea-lemon")],
  });
  expect(second.status).toBe(201);
  const b: number = second.order.id;
  await expect(page.getByText(`주문 #${b}번이 이용 중인 자리입니다.`)).toBeVisible(slow);
  await expect(button("주문 확정")).toBeDisabled();
  // 좌석이 번호순이 아니어도 음료는 제 좌석에 붙는다.
  const overlapping = (await find(b))!;
  expect(overlapping.seats).toEqual([5, 3]);
  expect(overlapping.items[0].ramen).toBe("grapefruit-lemon");
  await expect(ticket("좌석 05 자몽 + 레몬즙 레몬슬라이스 없음 조리 시작")).toBeVisible({ timeout: 8000 });
  await expect(ticket("좌석 03 오렌지 + 홍차 + 레몬즙 레몬슬라이스 없음 조리 시작")).toBeVisible();

  // 겹친 좌석 3은 빠지고, 그 메뉴는 새로 고른 좌석 6으로 옮겨진다.
  await button("좌석 배치로").click();
  await expect(button("좌석 4, 선택됨")).toBeVisible();
  await expect(button(`좌석 3, 조리 대기, 주문 #${b}`)).toBeVisible();
  await expect(page.getByText("옮길 메뉴 1잔")).toBeVisible();
  await seat(6).click();
  await button("주문 받기 · 2명").click();
  await expect(drinkButton("좌석 6", "오렌지 + 자몽 + 레몬즙")).toHaveAttribute("aria-pressed", "true");
  await expect(lemon("좌석 6")).toHaveAttribute("aria-pressed", "true");
  await expect(lemon("좌석 4")).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  await button("선택 해제").click();
  await expect(button("좌석 4, 선택 가능")).toBeVisible();
  await expect(button("좌석 6, 선택 가능")).toBeVisible();
  await expect(button("주문 받기")).toBeDisabled();
  await expect(page.getByText("옮길 메뉴")).toHaveCount(0);
  expect(submitted).toBe(1);

  // 이미 확정한 자리와 일행이 앉은 테이블에는 다시 주문할 수 없다.
  const again = await post({ seats: [2, 7, 13], selections: [orangeGrapefruit, orangeGrapefruit, orangeGrapefruit] });
  expect(again.status).toBe(409);
  expect(again.error).toBe("이미 이용 중인 좌석입니다. 자리를 다시 선택해 주세요.");
  expect((await post({ seats: [14], selections: [orangeGrapefruit] })).status).toBe(409);
  expect((await state()).active.map((order) => order.id)).toEqual([a, b]);

  expect((await request.post(`/api/items/${confirmed.items[0].id}/complete`)).status()).toBe(409);
  expect((await request.post(`/api/sessions/${a}/start`)).status()).toBe(404);
  expect((await request.post(`/api/sessions/${a}/pay`)).status()).toBe(404);
  expect((await request.post(`/api/sessions/${a}/depart`)).status()).toBe(409);
  await ticket("좌석 02 오렌지 + 홍차 + 레몬즙 레몬슬라이스 조리 시작").click();
  await expect(button(`좌석 2, 조리 중, 주문 #${a}`)).toBeVisible({ timeout: 8000 });

  // 조리 중 자리 이동: 2번을 빼고 9번을 넣으면 그 손님만 9번으로 옮긴다.
  await seat(2).click();
  await button("자리 이동").click();
  await expect(button("좌석 2, 선택됨")).toHaveAttribute("aria-pressed", "true");
  await seat(2).click();
  await expect(button("이동 저장")).toBeDisabled();
  await seat(9).click();
  await expect(button("좌석 9, 선택됨")).toHaveAttribute("aria-pressed", "true");
  await button("이동 저장").click();
  await expect(button(`좌석 9, 조리 중, 주문 #${a}`)).toBeVisible(slow);
  await expect(button("좌석 2, 선택 가능")).toBeVisible();
  expect((await find(a))!.seats).toEqual([9, 7, 13]);
  await expect(ticket("좌석 09 오렌지 + 홍차 + 레몬즙 레몬슬라이스 조리 완료")).toBeVisible({ timeout: 8000 });
  await expect(kitchen.getByText("좌석 02")).toHaveCount(0);
  const stale = await request.post(`/api/sessions/${a}/move`, { data: { from: [2, 7, 13], seats: [2, 7, 10] } });
  expect(stale.status()).toBe(409);

  await ticket("좌석 09 오렌지 + 홍차 + 레몬즙 레몬슬라이스 조리 완료").click();
  await expect(kitchen.getByText("조리 완료 1 / 3").first()).toBeVisible({ timeout: 8000 });
  await expect(button(`좌석 9, 조리 중, 주문 #${a}`)).toBeVisible();
  expect((await request.post(`/api/sessions/${a}/depart`)).status()).toBe(409);
  await ticket("좌석 07 자몽 + 레몬즙 레몬슬라이스 없음 조리 시작").click();
  await ticket("좌석 07 자몽 + 레몬즙 레몬슬라이스 없음 조리 완료").click();
  await ticket("테이블 T1 오렌지 + 레몬즙 레몬슬라이스 없음 조리 시작").click();
  await ticket("테이블 T1 오렌지 + 레몬즙 레몬슬라이스 없음 조리 완료").click();
  const row = button(`주문 #${a}, 3명, 좌석 7, 9번, T1, 식사 중`);
  await expect(row).toBeVisible({ timeout: 8000 });
  const dining = await state();
  expect(dining.metrics.waitToComplete.count).toBe(initial.metrics.waitToComplete.count + 3);
  expect(dining.metrics.cookingToComplete.count).toBe(initial.metrics.cookingToComplete.count + 3);
  expect(dining.metrics.waitToDeparture.count).toBe(initial.metrics.waitToDeparture.count);

  // A 퇴실: 한 번 취소한 뒤 처리한다.
  await button(`주문 #${a} 퇴실`).click();
  await button("취소").click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await seat(9).click();
  await button("퇴실").click();
  await button("퇴실 처리").click();
  await expect(button("좌석 9, 선택 가능")).toBeVisible(slow);
  await expect(button("좌석 7, 선택 가능")).toBeVisible();
  await expect(button("테이블 T1 자리 2, 선택 가능")).toBeVisible();

  await page.reload();
  await button("주문 내역").click();
  const record = page.locator("details").filter({ hasText: `#${a} · 7, 9번, T1` });
  await record.locator("summary").click();
  await expect(record.getByText("+ 레몬슬라이스")).toBeVisible();
  await expect(record.getByText("레몬슬라이스 없음")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // B를 조리 완료하고 퇴실시킨 뒤 통계와 내역을 확인한다.
  await cleanup(request);
  const end = await state();
  expect(end.active).toHaveLength(0);
  expect(end.history.slice(0, 2).map((order) => order.id)).toEqual([b, a]);
  expect(end.metrics.waitToComplete.count).toBe(initial.metrics.waitToComplete.count + 5);
  expect(end.metrics.cookingToComplete.count).toBe(initial.metrics.cookingToComplete.count + 5);
  expect(end.metrics.waitToDeparture.count).toBe(initial.metrics.waitToDeparture.count + 2);
  expect([...created].sort((x, y) => x - y)).toEqual([a, b]);
  expect(errors).toEqual([]);
  await kitchen.close();
});
