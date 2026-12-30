// ㄷ자 바 좌석 규칙. 번호가 이어지면 옆자리이고 12번과 1번은 옆자리가 아니다.
export const seatCount = 12;
export const seatNumbers: readonly number[] = Array.from({ length: seatCount }, (_, index) => index + 1);

export type Assignment =
  | { kind: "together"; seats: number[] }
  | { kind: "split"; seats: number[] }
  | { kind: "full"; free: number };

const ascending = (a: number, b: number) => a - b;

export function seatGroups(seats: readonly number[]): number[][] {
  const groups: number[][] = [];
  for (const seat of [...seats].sort(ascending)) {
    const last = groups.at(-1);
    if (last && seat === last[last.length - 1] + 1) last.push(seat);
    else groups.push([seat]);
  }
  return groups;
}

function* combinations(items: number[], size: number, start = 0): Generator<number[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let i = start; i <= items.length - size; i += 1) {
    for (const rest of combinations(items, size - 1, i + 1)) yield [items[i], ...rest];
  }
}

// 작을수록 좋은 값: 덩어리 수, -가장 작은 덩어리, 첫 자리와 끝 자리의 간격, -남는 가장 긴 빈자리
function score(seats: number[], free: number[]): number[] {
  const sizes = seatGroups(seats).map((group) => group.length);
  const remaining = seatGroups(free.filter((seat) => !seats.includes(seat)));
  return [
    sizes.length,
    -Math.min(...sizes),
    seats[seats.length - 1] - seats[0],
    -Math.max(0, ...remaining.map((group) => group.length)),
  ];
}

function isBetter(a: number[], b: number[]) {
  const index = a.findIndex((value, i) => value !== b[i]);
  return index !== -1 && a[index] < b[index];
}

export function assignSeats(guests: number, occupied: Iterable<number>): Assignment {
  const taken = new Set(occupied);
  const free = seatNumbers.filter((seat) => !taken.has(seat));
  if (free.length < guests) return { kind: "full", free: free.length };

  // 조합은 좌석 번호 사전순으로 나오므로 점수가 같으면 먼저 나온 것을 유지한다.
  let seats: number[] = [];
  let best: number[] | undefined;
  for (const candidate of combinations(free, guests)) {
    const value = score(candidate, free);
    if (!best || isBetter(value, best)) {
      seats = candidate;
      best = value;
    }
  }
  return { kind: seatGroups(seats).length === 1 ? "together" : "split", seats };
}

// 직원이 확인한 좌석이 모두 비어 있으면 나뉘어 있어도 together로 돌려주고, 하나라도 찼으면 처음부터 다시 계산한다.
export function choosePaySeats(guests: number, occupied: Iterable<number>, confirmed?: readonly number[]): Assignment {
  const taken = new Set(occupied);
  if (confirmed?.every((seat) => !taken.has(seat))) return { kind: "together", seats: [...confirmed].sort(ascending) };
  return assignSeats(guests, taken);
}

// from[i]는 고객 i의 현재 좌석이다. 유지한 좌석은 그대로 두고, 빠진 고객에게 새 좌석을 번호순으로 준다.
export function moveSeats(from: readonly number[], to: readonly number[]): number[] {
  const added = to.filter((seat) => !from.includes(seat)).sort(ascending);
  let next = 0;
  return from.map((seat) => (to.includes(seat) ? seat : added[next++]));
}

export function seatLabel(seats: readonly number[]): string {
  const parts = seatGroups(seats).map((group) =>
    group.length === 1 ? String(group[0]) : `${group[0]}–${group[group.length - 1]}`,
  );
  return parts.join(", ") + "번";
}

export function placeLabel(order: { seats: readonly number[]; tableNumber: number | null }): string {
  if (order.seats.length) return "좌석 " + seatLabel(order.seats);
  if (order.tableNumber !== null) return "테이블 " + String(order.tableNumber).padStart(2, "0");
  return "자리 미정";
}
