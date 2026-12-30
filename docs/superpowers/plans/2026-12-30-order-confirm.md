# 자리 선택과 주문 확정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 안내원이 자리를 골라 메뉴를 받고, 확정 한 번으로 주문·좌석·주방 항목을 함께 저장한다.

**Architecture:** 확정 전 주문은 화면 상태(`src/lib/draft.ts`의 순수 함수)로만 존재한다. 확정은 `POST /api/orders` 한 번의 INSERT이고, DB 트리거가 확정 시각·주방 항목·좌석 점유를 한 트랜잭션으로 만든다. 결제(`paid_at`)는 비워 둔다.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind v4, Zod 4, Supabase Postgres 17, Vitest

**Spec:** `docs/superpowers/specs/2026-12-30-order-confirm-design.md`

## Global Constraints

- 한 자리 = 고객 한 명. 인원 제한은 없고 전체 20석이 한계다. 한 테이블에는 한 일행만 앉는다.
- 확정한 주문은 수정·취소할 수 없다. 추가 주문은 없다.
- 새 주문의 `paid_at`은 항상 null이다. 확정 시각은 `confirmed_at`이다.
- 이전 내역(`table_number`만 있는 주문, 라면 메뉴 ID)은 계속 읽혀야 한다.
- 새 의존성 금지. 기존 UI 컴포넌트, 색 토큰, Pretendard를 쓴다. 화면 문구는 한국어, 누르는 요소는 44px 이상.
- 기존 마이그레이션 파일은 고치지 않는다. 오류 응답은 `respond()`/`RequestError` 형식을 유지한다.
- 코드 작성 전 `node_modules/next/dist/docs/`의 관련 문서를 확인한다.
- 구현 서브에이전트는 `.env*`를 읽지 않고, 운영 DB와 3000번 서버에 요청을 보내지 않으며, 커밋·푸시하지 않고, 서브에이전트를 만들지 않는다. 검토와 커밋은 메인 에이전트가 한다.
- 검사 명령은 `src`와 `tests`만 대상으로 하고 동시에 실행한다: `npx eslint src tests`, `npm run typecheck`, `npx vitest run tests/pos.test.ts tests/seats.test.ts tests/draft.test.ts --exclude ".claude/**"`.

## Review Focus

1. 확정은 저장됐는데 응답을 받지 못함 → 자기 주문이 겹친 자리로 보이고, 다시 확정해도 중복 주문이 없다. (Task 1 DB 확인, Task 3)
2. 메뉴를 고르는 중 T1의 옆자리를 다른 일행이 확정함 → 내 자리는 "합석할 수 없는 자리"가 된다. (Task 2 `seatHolder`)
3. 확정 요청 중 갱신된 상태에 내 주문이 먼저 나타남 → 저장 중에는 겹침 경고를 띄우지 않는다. (Task 3)
4. 좌석이 번호순이 아닌 요청 `[7, 2]` → 음료가 제 좌석에 붙는다. (Task 1 DB 확인, Task 4 E2E)
5. 겹친 자리에서 아직 음료를 고르지 않음 → 옮길 메뉴가 없으므로 빈 메뉴를 보관하지 않는다. (Task 2)

---

### Task 1: 확정 저장용 마이그레이션

**Files:** Create `supabase/migrations/20261230044431_order_confirm.sql`

**Interfaces — Produces:** `pos_orders.confirmed_at timestamptz`. `anon`은 `insert(seats, guest_count, selections)`, `update(status, seats)`만 가능. `pos_state()`의 `active`·`history` 행에 `confirmed_at` 포함.

- [ ] **Step 1: 마이그레이션 작성.** 가장 나중 정의(`20261230002828_bar_seats.sql`)를 바탕으로 다음 순서로 쓴다.
  1. `pos_orders`를 `share row exclusive`로 잠그고, `status not in ('departed','cancelled')`인 행이 있으면 한국어 오류로 중단한다.
  2. `confirmed_at timestamptz` 추가. `pos_transition`, `pos_changed` 트리거를 끄고 `confirmed_at = paid_at`(paid_at이 있는 행)으로 채운 뒤 다시 켠다.
  3. 제약: `pos_orders_confirmed_at_check` = `status in ('pending','cancelled') or confirmed_at is not null`. `pos_orders_guest_count_check`를 1~20으로, `pos_order_items_item_index_check`를 0~19로 교체한다.
  4. `status` 기본값을 `awaiting_cook`으로 바꾼다. `grant insert(seats)`, `revoke update(guest_count, selections)` (대상 `anon`).
  5. BEFORE INSERT 트리거 `pos_confirm`(함수 `pos_private.confirm_order()`): `status := 'awaiting_cook'`, `confirmed_at := clock_timestamp()`, `updated_at := confirmed_at`, `paid_at := null`. `seats`가 null이면 예외.
  6. `pos_01_create_items`를 AFTER INSERT로 다시 만들고, `pos_02_sync_seats`는 UPDATE용을 유지하면서 AFTER INSERT용 `pos_02_seat_guests`를 추가한다(같은 함수 `sync_seats()`).
  7. `update_order()` 재정의: `pending` 분기를 모두 없앤다. `selections`·`guest_count`·`confirmed_at` 변경은 거부한다. 자리 이동, `awaiting_cook→cooking→dining→departed`와 그 선행 조건은 그대로 둔다.
  8. `pos_state()` 재정의: `recent`는 `confirmed_at is not null order by confirmed_at desc, id desc limit 30`, 통계 세 가지의 시작 시각과 필터는 `confirmed_at`. 나머지 형태와 권한은 유지한다.
  9. 부분 인덱스 `pos_recent_orders on pos_orders(confirmed_at desc, id desc) where confirmed_at is not null`.
  - 새 함수에는 기존처럼 `security invoker set search_path = ''`, `revoke ... from public, anon, authenticated`, `grant execute ... to anon`을 쓴다.
- [ ] **Step 2 (메인 에이전트): 운영 DB에서 되돌리는 시험.** 마이그레이션 전체와 확인용 `do` 블록을 한 번에 실행한다. 블록은 임시 토큰 해시를 넣고 `anon` 역할로 확인한 뒤 마지막에 항상 예외를 던져 전부 되돌린다. 예외 메시지로 결과를 읽는다.
  - 좌석 `{7,2}` 주문: `awaiting_cook`, `confirmed_at` 있음, `paid_at` null, 항목 2개, `pos_seats` 2행, `item_index 0`이 `seats[1]=7`의 음료.
  - 같은 좌석은 23505, T1 옆자리는 23P01이고 주문·항목 수가 늘지 않는다. 같은 주문을 다시 보내도 23505다.
  - 20명 주문 저장, 21명 거부, 좌석 없는 주문 거부.
  - `selections` UPDATE와 `status`·`paid_at` INSERT는 권한 오류. 자리 이동과 조리 → 퇴실은 성공하고 퇴실 후 `pos_seats`가 빈다.
  - `pos_state()`의 내역에 기존 주문이 있고 통계 건수가 적용 전과 같다(시험 주문 전 기준).
  - 별도 실행: 활성 주문이 있는 상태에서 마이그레이션이 중단된다.
- [ ] **Step 3 (메인 에이전트): 시험 후 `pos_orders`에 `confirmed_at`이 없고 행 수가 그대로인지 확인한다.**

### Task 2: 도메인 규칙, 서버, API

**Files:** Create `src/lib/draft.ts`, `tests/draft.test.ts` · Modify `src/lib/pos.ts`, `src/lib/seats.ts`, `src/lib/validation.ts`, `src/lib/supabase/server.ts`, `src/hooks/use-pos.ts`, `src/app/api/orders/route.ts`, `package.json`(`test`에 `tests/draft.test.ts` 추가), `tests/pos.test.ts`, `tests/seats.test.ts` · Delete `src/app/api/orders/[id]/` 전체

**Interfaces — Produces:**

```ts
// src/lib/pos.ts — maxGuests와 statusNames.pending 삭제
export type Order = { id; tableNumber; seats; guestCount; selections; createdAt; updatedAt; confirmedAt: string }; // status 없음
export type ActiveOrder = Order & { status: Exclude<Status, "empty">; cookingStartedAt: string | null; diningStartedAt: string | null; items: OrderItem[] };
export type KitchenTicket = /* 기존에서 paidAt → */ { confirmedAt: string };
export function seatHolder(active: ActiveOrder[], seat: number): { orderId: number; shared: boolean } | undefined;
// 그 좌석에 앉은 주문은 shared: false, 같은 테이블 옆자리의 주문은 shared: true

// src/lib/seats.ts — Assignment, combinations, score, isBetter, assignSeats, choosePaySeats 삭제
export function guestSeatName(seat: number): string; // "좌석 5", "T1 자리 1", "T1 자리 2"

// src/lib/validation.ts — editSchema, paySchema, transitions.pay, transitions.cancel 삭제
export const createSchema; // { seats: seatList, selections } , 길이 같음

// src/lib/draft.ts
export type Pick = { seat: number; choice: Draft | null }; // null: 새로 골라 아직 메뉴 화면을 거치지 않은 자리
export type OrderDraft = { picks: Pick[]; spare: Draft[] };
export const emptyDraft: OrderDraft;
export function toggleSeat(draft: OrderDraft, seat: number): OrderDraft; // picks는 좌석 오름차순. 빼면 그 메뉴는 버린다
export function releaseSeats(draft: OrderDraft, blocked: ReadonlySet<number>): OrderDraft; // 막힌 자리를 빼고 음료가 있는 choice만 spare 뒤에 좌석순으로 붙인다. 바뀐 게 없으면 같은 객체
export function startMenu(draft: OrderDraft): OrderDraft; // choice가 null인 자리에 번호순으로 spare를 주고, 모자라면 { ramen: "", topping: "none" }. spare는 비운다
export function choose(draft: OrderDraft, seat: number, patch: Partial<Draft>): OrderDraft;

// src/hooks/use-pos.ts
export type Mutation = { path; body?: { seats: number[]; selections: Draft[] } | { from: number[]; seats: number[] }; version?: string }; // method 삭제, 항상 POST
export type MutationResult = { order?: Order; seats?: number[] };
```

서버: `createOrder(request)`가 `saveOrder`·`payOrder`를 대신한다. 한 번 INSERT하고 `isSeatConflict`면 409 "이미 이용 중인 좌석입니다. 자리를 다시 선택해 주세요.", 입력 오류는 400 "자리와 자리별 메뉴를 확인해 주세요."다. 성공은 201 `{ order }`. `serialize()`는 `confirmedAt`과 DB의 `updated_at`을 그대로 돌려준다. `snapshot()`에서 `maxGuests`를 뺀다.

- [ ] **Step 1: 실패하는 테스트 작성.** `tests/draft.test.ts`:

```ts
const tea = { ramen: "orange-tea-lemon", topping: "none" } as const;
const grapefruit = { ramen: "grapefruit-lemon", topping: "lemon-slice" } as const;
const blank = { ramen: "", topping: "none" };
const draft = { picks: [{ seat: 2, choice: tea }, { seat: 5, choice: grapefruit }], spare: [] };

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
```

  `tests/pos.test.ts`: `createSchema`는 20석 주문과 `seats: [7, 2]`를 받고, 개수 불일치·빈 배열·중복·0·21·1.5·`"1"`·잘못된 메뉴를 거부한다. 주방 정렬 테스트는 `confirmedAt`으로 바꾼다. `Object.keys(transitions)`는 `["depart"]`. `seatHolder`: 13번에 주문 #3이 앉으면 13은 `{ orderId: 3, shared: false }`, 14는 `{ orderId: 3, shared: true }`, 15는 `undefined`.
  `tests/seats.test.ts`: 자동 배정과 `choosePaySeats` 묶음을 지우고 좌석 수·`blockedSeats` 확인은 남긴다. `guestSeatName(5)`, `(13)`, `(20)`은 `"좌석 5"`, `"T1 자리 1"`, `"T4 자리 2"`.
- [ ] **Step 2: 테스트가 실패하는지 확인한다.**
- [ ] **Step 3: 위 인터페이스대로 구현한다.**
- [ ] **Step 4: 테스트 통과, `eslint` 통과를 확인한다.** `typecheck` 오류는 `src/features/`, `src/components/order-info.tsx`에만 남아야 한다(Task 3에서 해결).

### Task 3: 카운터와 주방 화면

**Files:** Modify `src/features/counter/{counter,bar,order-dialog,order-list}.tsx`, `src/features/orders/order-form.tsx`, `src/features/kitchen/kitchen.tsx`, `src/components/order-info.tsx`, `src/app/pos.css` · Delete `src/features/orders/guest-count.tsx`

**Consumes:** Task 2의 모든 타입과 함수.

- [ ] **Step 1: 배치도에서 자리 선택.** `Counter`가 `OrderDraft`를 가진다. 배치도가 보이는 동안 렌더 중에 `releaseSeats(draft, blockedSeats(occupiedSeats(active)))`로 맞춘다(기존 `move` 보정 방식). 빈자리는 `aria-pressed`가 있는 토글이고 이름은 "좌석 5, 선택 가능" / "좌석 5, 선택됨"이다. 이용 중인 자리는 지금처럼 상세를 열고, 합석 불가 자리는 비활성이다. 선택 표시는 자리 이동의 선택 모양을 함께 쓰되, 고르지 않은 빈자리는 평소 모양을 유지한다.
- [ ] **Step 2: 주문 받기 영역.** `#new-order` 버튼을 "주문 받기" / "주문 받기 · 3명"으로 바꾸고 고른 자리가 없으면 비활성으로 둔다. 고른 자리가 있으면 버튼 위에 `placeLabel`과 **선택 해제**를 보여준다. 배치도 제목 줄의 단축키 안내는 "`N` 주문 받기"다. `N`은 버튼을 누른 것과 같다. 누르면 `startMenu` 후 메뉴 화면을 연다. 자리 이동을 시작하면 `emptyDraft`로 비운다.
- [ ] **Step 3: 메뉴 화면.** `OrderForm`은 `picks` 순서로 카드를 만들고 제목은 `guestSeatName(seat)`이다. 인원 입력과 수정 모드는 없앤다. 메뉴 상태는 `Counter`의 `OrderDraft`를 `choose`로 바꾸므로 돌아갔다 와도 유지된다. `Esc`와 **좌석 배치로**는 배치도로 돌아간다. 팝업이 열려 있을 때 `Esc`는 팝업만 닫는다. 제출 버튼은 "주문 확정"이고 하단 안내는 "Esc 돌아가기 · Ctrl + Enter 확정 창 열기"다.
- [ ] **Step 4: 확정 팝업.** 음료가 모두 있으면 `AlertDialog`를 연다. 제목 "주문을 확정하겠습니까?", 설명 "확정하면 바로 주방에 전달되며, 수정하거나 취소할 수 없습니다.", 본문은 `placeLabel · n명`과 자리별 음료 목록(스크롤), 버튼은 "돌아가기"(처음 포커스)와 "확정"(저장 중 "주문 확정 중"). `Ctrl+Enter`는 팝업이 열려 있으면 아무 일도 하지 않는다. 확정은 `mutate({ path: "orders", body: { seats, selections } })`이고, 성공하면 초안을 비우고 배치도로 돌아가 `toast.success("주문 #42를 주방에 전달했습니다.")`를 띄운다. 실패하면 팝업과 초안을 유지한다.
- [ ] **Step 5: 겹친 자리.** 저장 중이 아닐 때 `seatHolder`가 있는 카드에 "주문 #41이 이용 중인 자리입니다." 또는 "주문 #41과 합석할 수 없는 자리입니다."를 `role="alert"`로 표시한다. 팝업은 닫고 "주문 확정"을 막으며, 하단에 "겹친 자리가 있습니다. 좌석 배치에서 자리를 다시 골라 주세요."를 보여준다.
- [ ] **Step 6: 나머지 화면.** 상세에는 진행률·메뉴·자리 이동·퇴실만 남긴다. `ExpectedSeats`, `Receipt`, `splitTitle`, 취소·나눠 앉기 확인 창과 쓰지 않는 CSS를 지운다. 주문 현황은 구역 없이 좌석순 목록 하나이고 비었으면 "이용 중인 주문이 없습니다."다. "결제 내역"은 "주문 내역"("최근 확정한 주문을 최대 30건까지 표시합니다.", "아직 주문 내역이 없습니다.")으로 바꾸고 시각은 `confirmedAt`이다. 주방 카드는 "주문 14:05", 빈 화면은 "카운터에서 주문을 확정하면 메뉴별 주문이 여기에 표시됩니다."다. `pending` 배지와 범례를 없앤다(헤더 연결 표시가 쓰는 `status-dot[data-state=pending]` CSS는 남긴다).
- [ ] **Step 7: `eslint`, `typecheck`, `vitest`가 모두 통과한다.** `grep -rnE "paidAt|maxGuests|assignSeats|choosePaySeats|결제" src`에는 `server.ts`의 `paid_at` 열 정의 외에 남은 것이 없어야 한다.

### Task 4: E2E와 문서

**Files:** Modify `tests/pos.spec.ts`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`

- [ ] **Step 1: E2E를 새 흐름으로 고친다.** 기존의 주문 추적과 `cleanup` 방식을 유지하고, 남기는 주문은 2건으로 한다.
  - 잘못된 요청: 개수 불일치 400, 좌석 21번 400, 64 KiB 초과 413. `PATCH /api/orders/1`, `POST /api/orders/1/pay`는 404.
  - 주문 A(화면): 좌석 2, 7, T1 자리 1을 눌러 "주문 받기 · 3명" → 음료 누락 오류 → 음료 선택 → `Esc`로 돌아갔다 와도 메뉴 유지 → `Ctrl+Enter` 팝업 → **돌아가기** 후 `/api/state`에 주문 없음 → 다시 열어 확정 → 주방에 3잔 표시, `confirmedAt` 있음.
  - 주문 B(겹침): 화면에서 3, 4번의 메뉴를 고르는 중 API로 `seats: [5, 3]`을 확정 → 좌석 3 카드에 겹침 안내, "주문 확정" 비활성 → 배치도에서 4번만 남고 6번을 추가하면 3번의 메뉴가 6번에 있다 → **선택 해제**. B의 `items[0]` 음료가 5번 좌석의 것이다.
  - 같은 좌석과 T1 자리 2의 API 확정은 409. 자리 이동, 조리, 퇴실, 주문 내역, 통계 증가(A 3잔 + B 2잔, 퇴실 2건)를 확인한다.
- [ ] **Step 2: 문서의 결제·자동 배정·인원·취소 설명을 새 흐름, API, 상태에 맞게 고친다.** 개발과 시험에 운영 DB를 쓴다는 사용자 결정도 적는다. `CLAUDE.md`의 "좌석 수를 바꿀 때" 목록에 `guest_count`와 `item_index` 제약을 추가한다. `CLAUDE.md`의 `updatedAt` 주의 문단은 새 동작으로 바꾼다.
- [ ] **Step 3: `npx playwright test tests/pos.spec.ts --list`로 문법을, `eslint`와 `typecheck`로 나머지를 확인한다.**

### Task 5: 적용과 검증 (메인 에이전트, Haiku)

- [ ] **Step 1:** 활성 주문이 없음을 확인하고 운영 DB에 마이그레이션을 적용한다. 파일 이름의 시각을 기록된 버전에 맞춘다.
- [ ] **Step 2 (Haiku):** 서버 `/api/health`, `/api/state`, `/`, `/kitchen` 응답과 서버 오류를 확인한다. 조회 요청만 보낸다.
- [ ] **Step 3:** `eslint`, `typecheck`, `vitest`, `npm run build`를 확인한다.
- [ ] **Step 4:** `POS_E2E_URL=http://localhost:3000 npm run test:e2e`를 운영 DB에서 실행하고 만든 주문 번호를 기록한다.
- [ ] **Step 5:** 데스크톱과 태블릿(768px)에서 선택, 20명 메뉴 화면과 팝업 스크롤, 가로 넘침을 확정 없이 확인한다.
