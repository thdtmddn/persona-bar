import { describe, expect, it } from "vitest";
import { assignSeats, choosePaySeats, moveSeats, placeLabel, seatCount, seatGroups, seatLabel, seatNumbers } from "../src/lib/seats";

function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

function seatInOrder(parties: number[]) {
  const occupied: number[] = [];
  return parties.map((guests) => {
    const result = assignSeats(guests, occupied);
    if (result.kind !== "full") occupied.push(...result.seats);
    return result;
  });
}

const together = (from: number, to: number) => ({ kind: "together", seats: range(from, to) });

describe("좌석 자동 배정", () => {
  it("12개 좌석 번호를 제공한다", () => {
    expect(seatCount).toBe(12);
    expect(seatNumbers).toEqual(range(1, 12));
  });
  it("빈 바에 순서대로 붙여 앉힌다", () => {
    expect(seatInOrder([4, 4, 4])).toEqual([together(1, 4), together(5, 8), together(9, 12)]);
    expect(seatInOrder([2, 2, 2, 2, 2, 2])).toEqual(range(0, 5).map((i) => together(i * 2 + 1, i * 2 + 2)));
    expect(seatInOrder([3, 2, 4])).toEqual([together(1, 3), together(4, 5), together(6, 9)]);
    expect(seatInOrder([4, 4, 3, 2])[3]).toEqual({ kind: "full", free: 1 });
  });
  it.each([
    [[1, 2, 3, 6, 7], 2, "together", [4, 5]],
    [[3, 4, 9, 10], 4, "together", [5, 6, 7, 8]],
    [[4, 5, 9, 10, 11], 4, "split", [2, 3, 6, 7]],
    [[4, 6, 7, 10], 5, "split", [1, 2, 3, 8, 9]],
    [[], 12, "together", range(1, 12)],
    [range(2, 11), 2, "split", [1, 12]],
  ])("사용 중 %j, %i명 → %s %j", (occupied, guests, kind, seats) => {
    expect(assignSeats(guests, occupied)).toEqual({ kind, seats });
  });
  it("모든 점유 조합과 인원에서 규칙을 지킨다", () => {
    const violations: string[] = [];
    for (let mask = 0; mask < 1 << seatCount; mask += 1) {
      const occupied = new Set(seatNumbers.filter((seat) => mask & (1 << (seat - 1))));
      const free = seatCount - occupied.size;
      let longestRun = 0;
      let run = 0;
      for (const seat of seatNumbers) {
        run = occupied.has(seat) ? 0 : run + 1;
        longestRun = Math.max(longestRun, run);
      }
      for (const guests of seatNumbers) {
        const result = assignSeats(guests, occupied);
        const fail = (rule: string) => violations.push(`${rule}: 점유 ${[...occupied]}, ${guests}명`);
        if (result.kind === "full") {
          if (free >= guests || result.free !== free) fail("자리 부족 판정");
          continue;
        }
        const { seats } = result;
        if (free < guests) fail("자리 부족인데 배정");
        if (seats.length !== guests) fail("좌석 수");
        if (seats.some((seat, i) => i > 0 && seat <= seats[i - 1])) fail("오름차순·중복");
        if (seats.some((seat) => occupied.has(seat) || !seatNumbers.includes(seat))) fail("빈 좌석 아님");
        const contiguous = seats[seats.length - 1] - seats[0] === seats.length - 1;
        if ((result.kind === "together") !== longestRun >= guests) fail("연속 판정");
        if (result.kind === "together" && !contiguous) fail("연속 아님");
      }
    }
    expect(violations.slice(0, 10)).toEqual([]);
  }, 60_000);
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
  ])("%j → %s", (seats, label) => {
    expect(seatLabel(seats)).toBe(label);
  });
  it("좌석, 이전 테이블, 미정을 구분해 표시한다", () => {
    expect(placeLabel({ seats: [5, 6, 7, 8], tableNumber: null })).toBe("좌석 5–8번");
    expect(placeLabel({ seats: [], tableNumber: 3 })).toBe("테이블 03");
    expect(placeLabel({ seats: [], tableNumber: null })).toBe("자리 미정");
  });
});

describe("choosePaySeats", () => {
  it("확인한 좌석이 모두 비어 있으면 나뉘어 있어도 그 좌석을 번호순으로 쓴다", () => {
    expect(choosePaySeats(4, [4, 5], [7, 2, 6, 3])).toEqual({ kind: "together", seats: [2, 3, 6, 7] });
  });
  it("하나라도 찼으면 다시 계산해 붙은 자리를 준다", () => {
    expect(choosePaySeats(2, [1], [1, 2])).toEqual({ kind: "together", seats: [2, 3] });
  });
  it("다시 계산해 붙은 자리가 없으면 나눠 앉기를 돌려준다", () => {
    expect(choosePaySeats(4, [4, 5, 9, 10, 11], [1, 2, 3, 4])).toEqual({ kind: "split", seats: [2, 3, 6, 7] });
  });
  it("자리가 모자라면 full", () => {
    expect(choosePaySeats(2, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [11, 12])).toEqual({ kind: "full", free: 1 });
  });
  it("확인한 좌석이 없으면 자동 배정한다", () => {
    expect(choosePaySeats(2, [1])).toEqual({ kind: "together", seats: [2, 3] });
  });
});
