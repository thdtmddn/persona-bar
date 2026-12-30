// 1~12번은 ㄷ자 바의 1인석이다. 번호가 이어지면 옆자리이고 12번과 1번은 옆자리가 아니다.
// 13~20번은 떨어져 있는 2인 테이블 T1~T4이며, 한 테이블에는 한 일행만 앉는다.
export const barSeatCount = 12;
export const tableCount = 4;
const seatsPerTable = 2;
export const seatCount = barSeatCount + tableCount * seatsPerTable;
export const seatNumbers: readonly number[] = Array.from({ length: seatCount }, (_, index) => index + 1);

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

// 손님 한 명이 앉는 자리의 이름. 테이블은 자리까지 구분한다.
export function guestSeatName(seat: number): string {
  const table = tableOf(seat);
  return table ? `T${table} 자리 ${seat - tableSeats(table)[0] + 1}` : "좌석 " + seat;
}

export function placeLabel(order: { seats: readonly number[]; tableNumber: number | null }): string {
  if (order.seats.length) {
    return (order.seats.every(tableOf) ? "테이블 " : "좌석 ") + seatLabel(order.seats);
  }
  if (order.tableNumber !== null) return "테이블 " + String(order.tableNumber).padStart(2, "0");
  return "자리 미정";
}
