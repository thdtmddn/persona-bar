import { test, expect, type APIRequestContext } from "@playwright/test";
import type { ActiveOrder, Snapshot } from "../src/lib/pos";

const baseURL = process.env.POS_E2E_URL;
test.use({ channel: "chrome", baseURL });
test.skip(!baseURL, "테스트용 POS 서버의 POS_E2E_URL을 지정해 주세요.");
test.setTimeout(150000);

// 이 테스트가 만든 주문 ID. 정리는 여기에 있는 주문만 건드린다.
const created = new Set<number>();

const readState = async (request: APIRequestContext): Promise<Snapshot> =>
  (await request.get("/api/state")).json();

// 결제 대기는 취소하고, 결제한 주문은 남은 음료를 조리 완료한 뒤 퇴실시킨다.
async function cleanup(request: APIRequestContext) {
  const mine = async () => (await readState(request)).active.filter((order) => created.has(order.id));
  for (let pass = 0; pass < 3; pass += 1) {
    const orders = await mine();
    if (!orders.length) return;
    for (const order of orders) {
      if (order.status === "pending") {
        await request.post(`/api/orders/${order.id}/cancel`);
        continue;
      }
      for (const item of order.items ?? []) {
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

// 퇴실한 결제 주문 2건(A 2명, C 7명)이 결제 내역에 남는다. B는 없고 D는 취소한다.
test("두 브라우저의 주문, 자동 배정, 자리 이동, 나눠 앉기, 조리, 퇴실과 통계", async ({ page, browser, request }) => {
  const state = () => readState(request);
  const initial = await state();
  expect(initial.active).toHaveLength(0);
  expect((await request.get("/api/health")).ok()).toBeTruthy();

  const drink = { ramen: "orange-grapefruit-lemon", topping: "none" };
  expect((await request.post("/api/orders", { data: { guestCount: 2, selections: [drink] } })).status()).toBe(400);
  expect((await request.post("/api/orders", { data: "x".repeat(65537) })).status()).toBe(413);

  async function createOrder(guestCount: number): Promise<{ id: number; updatedAt: string }> {
    const response = await request.post("/api/orders", {
      data: { guestCount, selections: Array.from({ length: guestCount }, () => drink) },
    });
    expect(response.status()).toBe(201);
    const { order } = await response.json();
    created.add(order.id);
    console.log("Created test order", order.id);
    return order;
  }
  const find = async (id: number): Promise<ActiveOrder | undefined> =>
    (await state()).active.find((order) => order.id === id);

  const kitchen = await browser.newPage({ baseURL });
  const errors: string[] = [];
  for (const tab of [page, kitchen]) tab.on("pageerror", (error) => errors.push(error.message));
  // 화면에서 만든 주문은 생성 응답에서 바로 추적한다.
  page.on("response", async (response) => {
    if (response.request().method() !== "POST" || new URL(response.url()).pathname !== "/api/orders") return;
    const result = await response.json().catch(() => null);
    if (result?.order) created.add(result.order.id);
  });
  await Promise.all([page.goto("/"), kitchen.goto("/kitchen")]);
  for (const tab of [page, kitchen]) await expect(tab.getByText("실시간 연결")).toBeVisible({ timeout: 15000 });

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const seat = (number: number) => page.locator("#seat-" + number);
  const slow = { timeout: 12000 };

  // 주문 A: N 키로 시작해 인원, 음료를 고르고 수정한 뒤 결제한다.
  await expect(button("좌석 1, 비어 있음")).toBeDisabled();
  await page.keyboard.press("n");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByLabel("인원", { exact: true })).toHaveValue("3");
  await page.keyboard.press("ArrowDown");
  await button("다음").click();
  await button("보내기").click();
  await expect(page.getByText("모든 고객의 음료를 선택해 주세요.")).toBeVisible();
  await button("오렌지 + 자몽 + 레몬즙").first().click();
  await button("자몽 + 레몬즙").last().click();
  await button("넣기").last().click();
  await page.keyboard.press("Control+Enter");
  await expect(button("주문 변경")).toBeVisible(slow);
  // 화면이 응답을 처리한 뒤에도 위의 응답 리스너는 아직 ID를 넣는 중일 수 있다.
  await expect.poll(() => created.size, slow).toBeGreaterThan(0);
  const pending = (await state()).active.find((order) => created.has(order.id))!;
  const a = pending.id;
  console.log("Created test order", a);
  await expect(kitchen.getByText("조리할 주문이 없습니다")).toBeVisible();
  await button("주문 변경").click();
  await button("오렌지 + 홍차 + 레몬즙").first().click();
  await button("넣기").first().click();
  await button("넣기").last().click();
  await button("변경 내용 보내기").click();
  await expect(button("결제 완료")).toBeVisible(slow);
  // 빈 바의 2명은 1–2번이다.
  await expect(page.getByRole("dialog")).toContainText("예상 좌석 1–2번");
  expect((await request.post(`/api/orders/${a}/pay`, { headers: { "If-Match": pending.updatedAt } })).status()).toBe(409);
  expect((await request.post(`/api/orders/${a}/pay`, { data: { seats: [21, 1] } })).status()).toBe(400);
  expect((await request.post(`/api/orders/${a}/pay`, { data: { seats: [1] } })).status()).toBe(400);
  await button("결제 완료").click();
  const receipt = page.getByRole("dialog", { name: "결제 완료" });
  await expect(receipt).toBeVisible(slow);
  await expect(receipt).toHaveAccessibleDescription("주문이 완료되었습니다");
  await expect(receipt).toContainText("1–2번");
  await expect(receipt).toContainText("좌석 1");
  await expect(receipt).toContainText("오렌지 + 홍차 + 레몬즙");
  await expect(receipt).not.toContainText(/고객|테이블|조리 대기/);
  await button("확인").click();
  await expect(button(`좌석 1, 조리 대기, 주문 #${a}`)).toBeVisible();
  await expect(button(`좌석 2, 조리 대기, 주문 #${a}`)).toBeVisible();

  await expect(kitchen.getByText("오렌지 + 홍차 + 레몬즙").first()).toBeVisible();
  await expect(kitchen.getByText("+ 레몬슬라이스")).toBeVisible();
  await expect(kitchen.getByText("레몬슬라이스 없음")).toBeVisible();
  await expect(kitchen.getByText("조리 완료 0 / 2").first()).toBeVisible();
  await expect(kitchen.getByText("좌석 01")).toBeVisible();
  await expect(kitchen.getByText("좌석 02")).toBeVisible();
  await expect(kitchen.getByText(`#${a} · 1–2번`).first()).toBeVisible();
  const paid = (await find(a))!;
  expect(paid.seats).toEqual([1, 2]);
  expect(paid.items).toHaveLength(2);
  expect((await request.post(`/api/items/${paid.items![0].id}/complete`)).status()).toBe(409);
  expect((await request.post(`/api/sessions/${a}/start`)).status()).toBe(404);
  expect((await request.post(`/api/sessions/${a}/pay`)).status()).toBe(404);
  expect((await request.post(`/api/sessions/${a}/depart`)).status()).toBe(409);
  await kitchen.getByRole("button", { name: /조리 시작/ }).first().click();
  await expect(button(`좌석 1, 조리 중, 주문 #${a}`)).toBeVisible({ timeout: 8000 });

  // 조리 중 자리 이동: 1번을 빼고 9번을 넣으면 고객 1만 9번으로 옮긴다.
  await seat(1).click();
  await button("자리 이동").click();
  await expect(button("좌석 1, 선택됨")).toHaveAttribute("aria-pressed", "true");
  await seat(1).click();
  await expect(button("이동 저장")).toBeDisabled();
  await seat(9).click();
  await expect(button("좌석 9, 선택됨")).toHaveAttribute("aria-pressed", "true");
  await button("이동 저장").click();
  await expect(button(`좌석 9, 조리 중, 주문 #${a}`)).toBeVisible(slow);
  await expect(button("좌석 1, 비어 있음")).toBeVisible();
  expect((await find(a))!.seats).toEqual([9, 2]);
  await expect(kitchen.getByText("좌석 09")).toBeVisible({ timeout: 8000 });
  await expect(kitchen.getByText("좌석 01")).toHaveCount(0);
  expect((await request.post(`/api/sessions/${a}/move`, { data: { from: [1, 2], seats: [3, 4] } })).status()).toBe(409);

  await kitchen.getByRole("button", { name: /조리 완료/ }).first().click();
  await expect(kitchen.getByText("조리 완료 1 / 2")).toBeVisible({ timeout: 8000 });
  await expect(button(`좌석 2, 조리 중, 주문 #${a}`)).toBeVisible();
  expect((await request.post(`/api/sessions/${a}/depart`)).status()).toBe(409);
  await kitchen.getByRole("button", { name: /조리 시작/ }).first().click();
  await kitchen.getByRole("button", { name: /조리 완료/ }).first().click();
  await expect(button(`주문 #${a}, 2명, 좌석 2, 9번, 식사 중`)).toBeVisible({ timeout: 8000 });
  const dining = await state();
  expect(dining.metrics.waitToComplete.count).toBe(initial.metrics.waitToComplete.count + 2);
  expect(dining.metrics.cookingToComplete.count).toBe(initial.metrics.cookingToComplete.count + 2);
  expect(dining.metrics.waitToDeparture.count).toBe(initial.metrics.waitToDeparture.count);
  await button(`주문 #${a} 퇴실`).click();
  await button("취소").click();

  // 주문 C(7명): A가 2, 9번이라 빈자리는 1 / 3–8 / 10–12번이다.
  // 연속 7석이 없고, 가장 작은 덩어리가 큰 4+3 중 간격이 좁은 5–8, 10–12번이 제안된다.
  const c = await createOrder(7);
  const proposal = await request.post(`/api/orders/${c.id}/pay`, { headers: { "If-Match": c.updatedAt } });
  expect(await proposal.json()).toEqual({ proposal: [5, 6, 7, 8, 10, 11, 12] });
  expect((await find(c.id))!.status).toBe("pending");
  const rowC = button(`주문 #${c.id}, 7명, 결제 대기`);
  await rowC.click();
  await expect(page.getByRole("dialog")).toContainText("붙은 자리가 없습니다");
  await button("결제 완료").click();
  await expect(button("나눠 앉기로 결제")).toBeVisible(slow);
  await button("취소").click();
  await expect(button("나눠 앉기로 결제")).toHaveCount(0);
  expect((await find(c.id))!.status).toBe("pending");
  // 확인 창이 닫히고 상세 창이 다시 열린 뒤에 Esc를 누른다.
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await rowC.click();
  await button("결제 완료").click();
  await button("나눠 앉기로 결제").click();
  await expect(receipt).toBeVisible(slow);
  await button("확인").click();
  expect((await find(c.id))!.seats).toEqual([5, 6, 7, 8, 10, 11, 12]);
  await expect(kitchen.getByText(`#${c.id} · 5–8, 10–12번`).first()).toBeVisible({ timeout: 8000 });

  // 주문 D(12명): 남은 빈자리는 바의 1, 3, 4번과 테이블 8석의 11석이라 결제할 수 없고 취소한다.
  const d = await createOrder(12);
  const full = await request.post(`/api/orders/${d.id}/pay`, { headers: { "If-Match": d.updatedAt } });
  expect(full.status()).toBe(409);
  expect((await full.json()).error).toBe("빈자리가 부족합니다. 12석이 필요하지만 11석만 비어 있습니다.");
  await button(`주문 #${d.id}, 12명, 결제 대기`).click();
  await expect(page.getByRole("dialog")).toContainText("빈자리 11석 · 12석이 필요합니다");
  await expect(button("결제 완료")).toBeDisabled();
  await button("주문 취소").click();
  await button("취소 처리").click();
  // 창이 열린 동안에는 뒤의 요소가 접근성 트리에서 숨겨지므로, 서버 반영과 창 닫힘을 먼저 기다린다.
  await expect.poll(() => find(d.id), slow).toBeUndefined();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(button(`주문 #${d.id}, 12명, 결제 대기`)).toHaveCount(0);

  // A 퇴실
  await seat(2).click();
  await button("퇴실").click();
  await button("퇴실 처리").click();
  await expect(button("좌석 2, 비어 있음")).toBeVisible(slow);
  await expect(button("좌석 9, 비어 있음")).toBeVisible();

  await page.reload();
  await button("결제 내역").click();
  const record = page.locator("details").filter({ hasText: `#${a} · 2, 9번` });
  await record.locator("summary").click();
  await expect(record.getByText("+ 레몬슬라이스")).toBeVisible();
  await expect(record.getByText("레몬슬라이스 없음")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // C를 조리 완료하고 퇴실시킨 뒤 통계와 내역을 확인한다.
  await cleanup(request);
  const end = await state();
  expect(end.active).toHaveLength(0);
  expect(end.history.slice(0, 2).map((order) => order.id)).toEqual([c.id, a]);
  expect(end.history.map((order) => order.id)).not.toContain(d.id);
  expect(end.metrics.waitToComplete.count).toBe(initial.metrics.waitToComplete.count + 9);
  expect(end.metrics.cookingToComplete.count).toBe(initial.metrics.cookingToComplete.count + 9);
  expect(end.metrics.waitToDeparture.count).toBe(initial.metrics.waitToDeparture.count + 2);
  expect(errors).toEqual([]);
  await kitchen.close();
});
