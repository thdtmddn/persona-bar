import { describe, expect, it } from "vitest";
import { barSeatCount, blockedSeats, guestSeatName, moveSeats, placeLabel, seatCount, seatGroups, seatLabel, seatName, seatNumbers } from "../src/lib/seats";

function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

describe("좌석 구성", () => {
  it("바 1인석 12개와 2인 테이블 4개, 20석을 제공한다", () => {
    expect(barSeatCount).toBe(12);
    expect(seatCount).toBe(20);
    expect(seatNumbers).toEqual(range(1, 20));
  });
  it("일행이 앉은 테이블의 남은 자리는 함께 쓸 수 없다", () => {
    expect([...blockedSeats([3, 13, 16])].sort((a, b) => a - b)).toEqual([3, 13, 14, 15, 16]);
  });
});

describe("자리 이동", () => {
  it.each([
    [[5, 6, 7], [6, 7, 8], [8, 6, 7]],
    [[5, 6, 7], [8, 6, 5], [5, 6, 8]],
    [[1, 2], [11, 12], [11, 12]],
    [[8, 6, 7], [6, 7, 9], [9, 6, 7]],
  ])("%j → %j 는 고객 순서로 %j", (from, to, expected) => {
    expect(moveSeats(from, to)).toEqual(expected);
  });
});

describe("좌석 표기", () => {
  it("연속 묶음으로 나눈다", () => {
    expect(seatGroups([7, 1, 2])).toEqual([[1, 2], [7]]);
    expect(seatGroups([])).toEqual([]);
  });
  it.each([
    [[5, 6, 7, 8], "5–8번"],
    [[7, 1, 2], "1–2, 7번"],
    [[5], "5번"],
    [range(1, 12), "1–12번"],
    [[12, 13, 14], "12번, T1"],
    [[13, 14, 15], "T1, T2"],
    [[19], "T4"],
  ])("%j → %s", (seats, label) => {
    expect(seatLabel(seats)).toBe(label);
  });
  it("자리 하나의 이름", () => {
    expect(seatName(5)).toBe("좌석 5");
    expect(seatName(14)).toBe("테이블 T1");
    expect(placeLabel({ seats: [15, 16], tableNumber: null })).toBe("테이블 T2");
    expect(placeLabel({ seats: [1, 2, 13], tableNumber: null })).toBe("좌석 1–2번, T1");
  });
  it.each([
    [5, "좌석 5"],
    [13, "T1 자리 1"],
    [14, "T1 자리 2"],
    [20, "T4 자리 2"],
  ])("고객의 자리 %i → %s", (seat, name) => {
    expect(guestSeatName(seat)).toBe(name);
  });
  it("좌석, 이전 테이블, 미정을 구분해 표시한다", () => {
    expect(placeLabel({ seats: [5, 6, 7, 8], tableNumber: null })).toBe("좌석 5–8번");
    expect(placeLabel({ seats: [], tableNumber: 3 })).toBe("테이블 03");
    expect(placeLabel({ seats: [], tableNumber: null })).toBe("자리 미정");
  });
});
