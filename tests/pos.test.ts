import { describe, expect, it } from "vitest";
import { duration, kitchenTickets, menu, menuName, occupiedSeats, orderProgress, seatHolder, type ActiveOrder } from "../src/lib/pos";
import { createSchema, itemTransitions, moveSchema, transitions } from "../src/lib/validation";

const selection = { ramen: "orange-grapefruit-lemon", topping: "none" };
const body = { seats: [1], selections: [selection] };

describe("주문 검증", () => {
  it("20석 전체와 메뉴의 모든 조합을 지원한다", () => {
    const seats = Array.from({ length: 20 }, (_, index) => index + 1);
    for (const ramen of menu.ramen) {
      for (const topping of menu.toppings) {
        const selections = Array(20).fill({ ramen: ramen.id, topping: topping.id });
        expect(createSchema.safeParse({ seats, selections }).success).toBe(true);
      }
    }
  });
  it("번호순이 아닌 좌석 순서를 그대로 받는다", () => {
    const parsed = createSchema.safeParse({ seats: [7, 2], selections: [selection, selection] });
    expect(parsed.data?.seats).toEqual([7, 2]);
  });
  it.each([[[]], [[0]], [[21]], [[1.5]], [["1"]], [null]])("잘못된 좌석 거부 %j", (seats) => {
    expect(createSchema.safeParse({ ...body, seats }).success).toBe(false);
  });
  it("중복 좌석, 빈 주문, 좌석과 메뉴의 개수 불일치를 거부한다", () => {
    for (const invalid of [
      { seats: [1, 1], selections: [selection, selection] },
      { seats: [], selections: [] },
      { seats: [1, 2], selections: [selection] },
      { seats: [1], selections: [selection, selection] },
    ]) {
      expect(createSchema.safeParse(invalid).success).toBe(false);
    }
  });
  it("메뉴가 빠지거나 잘못된 주문을 거부한다", () => {
    for (const person of [{}, { ...selection, ramen: "shin" }, { ...selection, topping: "egg" }]) {
      expect(createSchema.safeParse({ ...body, selections: [person] }).success).toBe(false);
    }
  });
  it("메뉴 이름과 레거시 ID 대체 표시를 제공한다", () => {
    expect(menuName("orange-grapefruit-lemon")).toBe("오렌지 + 자몽 + 레몬즙");
    expect(menuName("orange-tea-lemon")).toBe("오렌지 + 홍차 + 레몬즙");
    expect(menuName("grapefruit-lemon")).toBe("자몽 + 레몬즙");
    expect(menuName("orange-lemon")).toBe("오렌지 + 레몬즙");
    expect(menuName("lemon-slice")).toBe("레몬슬라이스");
    expect(menuName("none")).toBe("레몬슬라이스 없음");
    expect(menuName("yeol")).toBe("열라면");
    expect(menuName("cheese")).toBe("치즈");
  });
  it("점유 시간과 통계에 시, 분, 초를 구분한다", () => {
    expect(duration(0)).toBe("0초");
    expect(duration(3599, true)).toBe("59:59");
    expect(duration(3601, true)).toBe("1:00:01");
    expect(duration(3680)).toBe("1시간 1분 20초");
  });
});

describe("좌석 요청 검증", () => {
  it("이동은 같은 인원의 다른 좌석만 받는다", () => {
    expect(moveSchema.safeParse({ from: [5, 6, 7], seats: [6, 7, 8] }).success).toBe(true);
    expect(moveSchema.safeParse({ from: [8, 6], seats: [1, 2] }).success).toBe(true);
    for (const body of [
      {},
      { from: [1, 2], seats: [3] },
      { from: [1, 2], seats: [2, 1] },
      { from: [1, 1], seats: [2, 3] },
      { from: [1, 2], seats: [3, 3] },
      { from: [1, 2], seats: [12, 21] },
    ]) {
      expect(moveSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("메뉴별 주방 주문 및 진행률", () => {
  const baseOrder = (overrides: Partial<ActiveOrder>): ActiveOrder => ({
    id: 1,
    tableNumber: null,
    seats: [1, 2],
    guestCount: 2,
    selections: [
      { ramen: "orange-grapefruit-lemon", topping: "lemon-slice" },
      { ramen: "orange-grapefruit-lemon", topping: "lemon-slice" },
    ],
    status: "awaiting_cook",
    createdAt: "2026-12-23T01:00:00.000Z",
    updatedAt: "2026-12-23T01:01:00.000Z",
    confirmedAt: "2026-12-23T01:01:00.000Z",
    cookingStartedAt: null,
    diningStartedAt: null,
    items: [
      {
        id: 101,
        orderId: 1,
        itemIndex: 0,
        ramen: "orange-grapefruit-lemon",
        topping: "lemon-slice",
        status: "awaiting_cook",
        cookingStartedAt: null,
        completedAt: null,
        updatedAt: "2026-12-23T01:01:00.000Z",
      },
      {
        id: 102,
        orderId: 1,
        itemIndex: 1,
        ramen: "orange-grapefruit-lemon",
        topping: "lemon-slice",
        status: "awaiting_cook",
        cookingStartedAt: null,
        completedAt: null,
        updatedAt: "2026-12-23T01:01:00.000Z",
      },
    ],
    ...overrides,
  });

  it("동일 메뉴도 그릇별로 분리하고 확정 시각·주문·순서대로 정렬한다", () => {
    const later = baseOrder({
      id: 1,
      seats: [8, 6],
      confirmedAt: "2026-12-23T01:05:00.000Z",
      items: [
        {
          id: 202,
          orderId: 1,
          itemIndex: 1,
          ramen: "orange-grapefruit-lemon",
          topping: "lemon-slice",
          status: "awaiting_cook",
          cookingStartedAt: null,
          completedAt: null,
          updatedAt: "2026-12-23T01:05:00.000Z",
        },
        {
          id: 201,
          orderId: 1,
          itemIndex: 0,
          ramen: "orange-grapefruit-lemon",
          topping: "lemon-slice",
          status: "awaiting_cook",
          cookingStartedAt: null,
          completedAt: null,
          updatedAt: "2026-12-23T01:05:00.000Z",
        },
      ],
    });
    const earlier = baseOrder({
      id: 2,
      seats: [3, 4],
      status: "cooking",
      confirmedAt: "2026-12-23T01:02:00.000Z",
      items: [
        {
          id: 101,
          orderId: 2,
          itemIndex: 0,
          ramen: "orange-tea-lemon",
          topping: "none",
          status: "completed",
          cookingStartedAt: "2026-12-23T01:03:00.000Z",
          completedAt: "2026-12-23T01:04:00.000Z",
          updatedAt: "2026-12-23T01:04:00.000Z",
        },
        {
          id: 102,
          orderId: 2,
          itemIndex: 1,
          ramen: "orange-lemon",
          topping: "lemon-slice",
          status: "cooking",
          cookingStartedAt: "2026-12-23T01:03:30.000Z",
          completedAt: null,
          updatedAt: "2026-12-23T01:03:30.000Z",
        },
      ],
    });
    const tickets = kitchenTickets([later, earlier]);
    expect(tickets.map((t) => t.id)).toEqual([102, 201, 202]);
    expect(tickets[0].progress).toEqual({ completed: 1, cooking: 1, total: 2 });
    expect(tickets[1].progress).toEqual({ completed: 0, cooking: 0, total: 2 });
    expect(tickets.map((t) => t.seatNumber)).toEqual([4, 8, 6]);
    expect(tickets[1]).toMatchObject({ seats: [8, 6], guestCount: 2 });
  });

  it("좌석이 없는 항목의 좌석 번호는 null이다", () => {
    expect(kitchenTickets([baseOrder({ seats: [] })]).map((t) => t.seatNumber)).toEqual([null, null]);
  });

  it("활성 주문의 사용 중인 좌석을 모은다", () => {
    const orders = [baseOrder({ seats: [8, 6] }), baseOrder({ id: 2, seats: [] }), baseOrder({ id: 3, seats: [1] })];
    expect(occupiedSeats(orders)).toEqual([8, 6, 1]);
  });

  it("좌석을 차지한 주문과 같은 테이블 옆자리를 구분한다", () => {
    const orders = [baseOrder({ id: 3, seats: [13] })];
    expect(seatHolder(orders, 13)).toEqual({ orderId: 3, shared: false });
    expect(seatHolder(orders, 14)).toEqual({ orderId: 3, shared: true });
    expect(seatHolder(orders, 15)).toBeUndefined();
  });

  it("테이블별 조리 완료 개수를 상태에 맞게 계산한다", () => {
    expect(orderProgress(baseOrder({ status: "awaiting_cook" }))).toEqual({ completed: 0, cooking: 0, total: 2 });
    expect(orderProgress(baseOrder({ status: "dining", items: [] }))).toEqual({ completed: 2, cooking: 0, total: 2 });
  });

  it("테이블 전이와 메뉴 아이템 전이를 분리한다", () => {
    expect(Object.keys(transitions)).toEqual(["depart"]);
    expect(Object.keys(itemTransitions)).toEqual(["start", "complete"]);
  });
});
