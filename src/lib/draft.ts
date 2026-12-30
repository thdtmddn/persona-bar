// 확정 전 주문. 화면에만 있고 DB에는 저장하지 않는다.
import type { Draft } from "./pos";

// choice가 null이면 새로 골라 아직 메뉴 화면을 거치지 않은 자리
export type Pick = { seat: number; choice: Draft | null };
// picks는 좌석 오름차순, spare는 겹쳐서 빠진 자리에서 보관한 메뉴
export type OrderDraft = { picks: Pick[]; spare: Draft[] };

export const emptyDraft: OrderDraft = { picks: [], spare: [] };

// 레몬슬라이스는 모든 음료에 들어간다.
const blank: Draft = { ramen: "", topping: "lemon-slice" };

export function toggleSeat(draft: OrderDraft, seat: number): OrderDraft {
  const picks = draft.picks.filter((pick) => pick.seat !== seat);
  if (picks.length === draft.picks.length) {
    picks.push({ seat, choice: null });
    picks.sort((a, b) => a.seat - b.seat);
  }
  return { ...draft, picks };
}

// 바뀐 것이 없으면 같은 객체를 돌려주므로 렌더 중에 호출해도 된다.
export function releaseSeats(draft: OrderDraft, blocked: ReadonlySet<number>): OrderDraft {
  const released = draft.picks.filter((pick) => blocked.has(pick.seat));
  if (!released.length) return draft;
  return {
    picks: draft.picks.filter((pick) => !blocked.has(pick.seat)),
    spare: [...draft.spare, ...released.flatMap((pick) => (pick.choice?.ramen ? [pick.choice] : []))],
  };
}

// 새로 고른 자리에 보관한 메뉴를 번호순으로 주고, 남은 메뉴는 버린다.
export function startMenu(draft: OrderDraft): OrderDraft {
  let next = 0;
  const picks = draft.picks.map((pick) =>
    pick.choice ? pick : { ...pick, choice: draft.spare[next++] ?? { ...blank } },
  );
  return { picks, spare: [] };
}

export function choose(draft: OrderDraft, seat: number, patch: Partial<Draft>): OrderDraft {
  const picks = draft.picks.map((pick) =>
    pick.seat === seat ? { ...pick, choice: { ...(pick.choice ?? blank), ...patch } } : pick,
  );
  return { ...draft, picks };
}
