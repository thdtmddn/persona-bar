import { describe, expect, it } from "vitest";
import { assignSeats, barSeatCount, blockedSeats, choosePaySeats, moveSeats, placeLabel, seatCount, seatGroups, seatLabel, seatName, seatNumbers } from "../src/lib/seats";

function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

// 테이블 4개(13~20번)를 모두 채워 바 좌석 규칙만 보고 싶을 때 쓴다.
const tables = range(13, 20);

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
  it("바 1인석 12개와 2인 테이블 4개, 20석을 제공한다", () => {
    expect(barSeatCount).toBe(12);
    expect(seatCount).toBe(20);
    expect(seatNumbers).toEqual(range(1, 20));
  });
  it("일행이 앉은 테이블의 남은 자리는 다른 일행에게 주지 않는다", () => {
    expect([...blockedSeats([3, 13, 16])].sort((a, b) => a - b)).toEqual([3, 13, 14, 15, 16]);
    expect(assignSeats(1, [...range(1, 12), 13])).toEqual({ kind: "together", seats: [15] });
  });
  it("바에 붙은 자리가 없으면 빈 테이블에 앉힌다", () => {
    expect(assignSeats(2, range(1, 12))).toEqual({ kind: "together", seats: [13, 14] });
    expect(assignSeats(2, range(2, 11))).toEqual({ kind: "together", seats: [13, 14] });
  });
  it("2명이 넘어 테이블을 여러 개 쓰면 직원 확인을 받는다", () => {
    expect(assignSeats(4, range(1, 12))).toEqual({ kind: "split", seats: [13, 14, 15, 16] });
  });
  it("빈 바에 순서대로 붙여 앉힌다", () => {
    expect(seatInOrder([4, 4, 4])).toEqual([together(1, 4), together(5, 8), together(9, 12)]);
    expect(seatInOrder([2, 2, 2, 2, 2, 2])).toEqual(range(0, 5).map((i) => together(i * 2 + 1, i * 2 + 2)));
    expect(seatInOrder([3, 2, 4])).toEqual([together(1, 3), together(4, 5), together(6, 9)]);
    expect(seatInOrder([4, 4, 3, 2])[3]).toEqual(together(13, 14));
  });
  it.each([
    [[1, 2, 3, 6, 7], 2, "together", [4, 5]],
    [[3, 4, 9, 10], 4, "together", [5, 6, 7, 8]],
    [[4, 5, 9, 10, 11], 4, "split", [2, 3, 6, 7]],
    [[4, 6, 7, 10], 5, "split", [1, 2, 3, 8, 9]],
    [[], 12, "together", range(1, 12)],
    [[...range(2, 11), ...tables], 2, "split", [1, 12]],
  ])("사용 중 %j, %i명 → %s %j", (occupied, guests, kind, seats) => {
    expect(assignSeats(guests, [...occupied, ...tables])).toEqual({ kind, seats });
  });
  it("모든 바 점유 조합과 인원에서 규칙을 지킨다", () => {
    const violations: string[] = [];
    // [테이블 상태, 바 조합 간격]: 모두 빔·T1 한 자리·T1과 T3 사용은 표본만, 모두 사용은 전부 본다.
    for (const [used, step] of [[[], 17], [[13], 13], [[13, 14, 17, 18], 5], [tables, 1]] as const) {
      for (let mask = 0; mask < 1 << barSeatCount; mask += step) {
        const bar = seatNumbers.filter((seat) => seat <= barSeatCount && mask & (1 << (seat - 1)));
        const occupied = [...bar, ...used];
        const blocked = blockedSeats(occupied);
        const free = seatCount - blocked.size;
        let longestRun = 0;
        let run = 0;
        for (let seat = 1; seat <= barSeatCount; seat += 1) {
          run = blocked.has(seat) ? 0 : run + 1;
          longestRun = Math.max(longestRun, run);
        }
        const freeTable = [13, 15, 17, 19].some((seat) => !blocked.has(seat));
        for (let guests = 1; guests <= 12; guests += 1) {
          const result = assignSeats(guests, occupied);
          const fail = (reason: string) => violations.push(`${mask}/${used} ${guests}명: ${reason}`);
          if (result.kind === "full") {
            if (free >= guests || result.free !== free) fail("자리 부족 판정");
            continue;
          }
          const { seats } = result;
          if (free < guests) fail("자리 부족인데 배정");
          if (seats.length !== guests) fail("좌석 수");
          if (seats.some((seat, i) => i > 0 && seat <= seats[i - 1])) fail("오름차순·중복");
          if (seats.some((seat) => blocked.has(seat) || !seatNumbers.includes(seat))) fail("빈 좌석 아님");
          const together = longestRun >= guests || (guests <= 2 && freeTable);
          if ((result.kind === "together") !== together) fail("연속 판정");
          if (result.kind === "together" && seatGroups(seats).length !== 1) fail("연속 아님");
          if (longestRun >= guests && seats.some((seat) => seat > barSeatCount)) fail("바 우선");
        }
      }
    }
    expect(violations.slice(0, 10)).toEqual([]);
  }, 120_000);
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
    expect(choosePaySeats(4, [4, 5, 9, 10, 11, ...tables], [1, 2, 3, 4])).toEqual({ kind: "split", seats: [2, 3, 6, 7] });
  });
  it("자리가 모자라면 full", () => {
    expect(choosePaySeats(2, [...range(1, 11), ...tables], [11, 12])).toEqual({ kind: "full", free: 1 });
  });
  it("확인한 테이블에 다른 일행이 앉았으면 다시 계산한다", () => {
    expect(choosePaySeats(1, [...range(1, 12), 13], [14])).toEqual({ kind: "together", seats: [15] });
  });
  it("확인한 좌석이 없으면 자동 배정한다", () => {
    expect(choosePaySeats(2, [1])).toEqual({ kind: "together", seats: [2, 3] });
  });
});
