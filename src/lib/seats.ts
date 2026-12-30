// 1~12번은 ㄷ자 바의 1인석이다. 번호가 이어지면 옆자리이고 12번과 1번은 옆자리가 아니다.
// 13~20번은 떨어져 있는 2인 테이블 T1~T4이며, 한 테이블에는 한 일행만 앉는다.
export const barSeatCount = 12;
export const tableCount = 4;
const seatsPerTable = 2;
export const seatCount = barSeatCount + tableCount * seatsPerTable;
export const seatNumbers: readonly number[] = Array.from({ length: seatCount }, (_, index) => index + 1);

export type Assignment =
  | { kind: "together"; seats: number[] }
  | { kind: "split"; seats: number[] }
  | { kind: "full"; free: number };

const ascending = (a: number, b: number) => a - b;

export const tableOf = (seat: number) =>
  seat > barSeatCount ? Math.ceil((seat - barSeatCount) / seatsPerTable) : null;

export const tableSeats = (table: number) =>
  Array.from({ length: seatsPerTable }, (_, index) => barSeatCount + (table - 1) * seatsPerTable + index + 1);

// 앉은 자리와, 일행이 있어 함께 쓸 수 없는 같은 테이블의 자리
export function blockedSeats(occupied: Iterable<number>): Set<number> {
  const blocked = new Set<number>();
  for (const seat of occupied) {
    const table = tableOf(seat);
    for (const value of table ? tableSeats(table) : [seat]) blocked.add(value);
  }
  return blocked;
}

// 옆자리: 바에서 번호가 이어지거나 같은 테이블
const adjacent = (a: number, b: number) => b === a + 1 && tableOf(a) === tableOf(b);

export function seatGroups(seats: readonly number[]): number[][] {
  const groups: number[][] = [];
  for (const seat of [...seats].sort(ascending)) {
    const last = groups.at(-1);
    if (last && adjacent(last[last.length - 1], seat)) last.push(seat);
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

// 작을수록 좋은 값: 덩어리 수, -가장 작은 덩어리, 테이블 좌석 수(바 우선), 첫 자리와 끝 자리의 간격,
// -바에 남는 가장 긴 빈자리
function score(seats: number[], free: number[]): number[] {
  const sizes = seatGroups(seats).map((group) => group.length);
  const remaining = seatGroups(free.filter((seat) => !tableOf(seat) && !seats.includes(seat)));
  return [
    sizes.length,
    -Math.min(...sizes),
    seats.filter((seat) => tableOf(seat)).length,
    seats[seats.length - 1] - seats[0],
    -Math.max(0, ...remaining.map((group) => group.length)),
  ];
}

function isBetter(a: number[], b: number[]) {
  const index = a.findIndex((value, i) => value !== b[i]);
  return index !== -1 && a[index] < b[index];
}

export function assignSeats(guests: number, occupied: Iterable<number>): Assignment {
  const blocked = blockedSeats(occupied);
  const free = seatNumbers.filter((seat) => !blocked.has(seat));
  if (free.length < guests) return { kind: "full", free: free.length };

  // 조합은 좌석 번호 사전순으로 나오므로 점수가 같으면 먼저 나온 것을 유지한다.
  let seats: number[] = [];
  let best: number[] | undefined;
  // 바에 붙은 자리가 있으면 그중 하나가 항상 최선이므로, 모든 조합을 비교하지 않는다.
  const blocks = seatGroups(free.filter((seat) => !tableOf(seat))).flatMap((group) =>
    group.slice(0, Math.max(0, group.length - guests + 1)).map((_, start) => group.slice(start, start + guests)),
  );
  for (const candidate of blocks.length ? blocks : combinations(free, guests)) {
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
  const taken = [...occupied];
  const blocked = blockedSeats(taken);
  if (confirmed?.every((seat) => !blocked.has(seat))) return { kind: "together", seats: [...confirmed].sort(ascending) };
  return assignSeats(guests, taken);
}

// from[i]는 고객 i의 현재 좌석이다. 유지한 좌석은 그대로 두고, 빠진 고객에게 새 좌석을 번호순으로 준다.
export function moveSeats(from: readonly number[], to: readonly number[]): number[] {
  const added = to.filter((seat) => !from.includes(seat)).sort(ascending);
  let next = 0;
  return from.map((seat) => (to.includes(seat) ? seat : added[next++]));
}

// 바 좌석은 "1–2, 7번", 테이블은 "T1"로 쓴다.
export function seatLabel(seats: readonly number[]): string {
  const bar = seatGroups(seats.filter((seat) => !tableOf(seat))).map((group) =>
    group.length === 1 ? String(group[0]) : `${group[0]}–${group[group.length - 1]}`,
  );
  const tables = [...new Set([...seats].sort(ascending).map(tableOf).filter(Boolean))].map((table) => "T" + table);
  return [...(bar.length ? [bar.join(", ") + "번"] : []), ...tables].join(", ");
}

// 자리 하나의 이름
export function seatName(seat: number): string {
  const table = tableOf(seat);
  return table ? "테이블 T" + table : "좌석 " + seat;
}

export function placeLabel(order: { seats: readonly number[]; tableNumber: number | null }): string {
  if (order.seats.length) {
    return (order.seats.every(tableOf) ? "테이블 " : "좌석 ") + seatLabel(order.seats);
  }
  if (order.tableNumber !== null) return "테이블 " + String(order.tableNumber).padStart(2, "0");
  return "자리 미정";
}
