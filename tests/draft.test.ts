import { describe, expect, it } from "vitest";
import { emptyDraft, releaseSeats, startMenu, toggleSeat } from "../src/lib/draft";

const tea = { ramen: "orange-tea-lemon", topping: "none" } as const;
const grapefruit = { ramen: "grapefruit-lemon", topping: "lemon-slice" } as const;
const blank = { ramen: "", topping: "lemon-slice" };
const draft = { picks: [{ seat: 2, choice: tea }, { seat: 5, choice: grapefruit }], spare: [] };

describe("확정 전 주문 초안", () => {
  it("자리를 번호순으로 고르고 다시 누르면 뺀다", () => {
    const picked = [7, 2, 13].reduce(toggleSeat, emptyDraft);
    expect(picked.picks.map((pick) => pick.seat)).toEqual([2, 7, 13]);
    expect(toggleSeat(picked, 7).picks.map((pick) => pick.seat)).toEqual([2, 13]);
  });
  it("겹친 자리의 메뉴를 새로 고른 자리에 번호순으로 옮긴다", () => {
    const released = releaseSeats(draft, new Set([2, 5]));
    expect(released).toEqual({ picks: [], spare: [tea, grapefruit] });
    expect(startMenu([9, 8].reduce(toggleSeat, released))).toEqual({
      picks: [{ seat: 8, choice: tea }, { seat: 9, choice: grapefruit }], spare: [],
    });
  });
  it("다른 자리의 메뉴는 바꾸지 않고, 새 자리가 없으면 보관한 메뉴를 버린다", () => {
    expect(startMenu(releaseSeats(draft, new Set([2])))).toEqual({ picks: [{ seat: 5, choice: grapefruit }], spare: [] });
  });
  it("음료를 고르지 않은 자리는 메뉴를 보관하지 않는다", () => {
    expect(releaseSeats(startMenu(toggleSeat(emptyDraft, 3)), new Set([3]))).toEqual({ picks: [], spare: [] });
  });
  it("보관한 메뉴가 모자라면 빈 메뉴로 시작한다", () => {
    expect(startMenu(toggleSeat(emptyDraft, 3)).picks).toEqual([{ seat: 3, choice: blank }]);
  });
  it("막힌 자리가 없으면 같은 객체를 돌려준다", () => {
    expect(releaseSeats(draft, new Set([1]))).toBe(draft);
  });
});
