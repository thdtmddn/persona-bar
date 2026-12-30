# 바 좌석과 자동 배정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 8개 테이블 방식을 12석 ㄷ자 바와 결제 시 자동 좌석 배정으로 바꾼다.

**Architecture:** 배정 규칙은 `src/lib/seats.ts`의 순수 함수이고 서버(확정)와 화면(예상)이 함께 쓴다. 좌석은 `pos_orders.seats` 배열에 저장하며, DB 트리거가 `pos_seats` 점유 행을 관리해 기본 키로 중복을 막는다.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind v4, Zod 4, Supabase Postgres 17, Vitest

**Spec:** `docs/superpowers/specs/2026-12-30-bar-seating-design.md`

## Global Constraints

- 좌석 12개, 번호가 이어지면 옆자리(3–4, 9–10 포함), 12번과 1번은 옆자리가 아니다. 인원 1~12명, 초기값 2명.
- 일행끼리는 띄우지 않고 붙여 앉힌다. 나눠 앉기는 직원 확인 없이는 절대 결제하지 않는다.
- 코드 작성 전 `node_modules/next/dist/docs/`의 관련 문서를 확인한다(AGENTS.md).
- 새 의존성 금지. 기존 UI 컴포넌트, 색 토큰, Pretendard를 쓴다. 화면 문구는 한국어.
- 기존 마이그레이션은 고치지 않는다. 이전 결제 내역(`table_number`만 있음)이 계속 읽혀야 한다.
- 오류 응답은 `respond()`/`RequestError` 형식. 충돌 409, 입력 400, 없음 404.
- `.env*`를 읽지 않고, Cloud DB나 실행 중인 3000번 서버에 접근하지 않는다. 커밋·푸시하지 않는다(메인 에이전트가 작업 트리 차이로 검토한다).
- 서브에이전트는 다시 서브에이전트를 만들지 않는다.

## Review Focus

1. 자리 이동 중 다른 화면에서 고른 좌석이 차거나 그 일행이 퇴실함 → 찬 좌석은 선택에서 빠지고, 일행이 사라지면 이동 모드가 끝난다. (Task 4)
2. `seats`가 null인 이전 내역 → "테이블 03"으로 표시되고 오류가 없다. (Task 1 `placeLabel`)
3. 12명 일행처럼 모서리를 넘는 배정 → `1–12번`, 띠와 표기가 끊기지 않는다. (Task 1, 4)
4. 결제 요청 본문이 비었거나 잘못됨(중복 좌석, 13번, 개수 불일치) → 빈 본문은 자동 배정, 잘못된 값은 400. (Task 3)
5. 확인 창을 보는 사이 확인한 좌석이 참 → 그 좌석으로 결제되지 않고 다시 계산된다. (Task 3)

---

### Task 1: 배정 규칙과 도메인 타입

**Files:** Create `src/lib/seats.ts`, `tests/seats.test.ts` · Modify `package.json`(`"test": "vitest run tests/pos.test.ts tests/seats.test.ts"`)

이 작업에서는 `pos.ts`를 고치지 않는다(Task 3).

**Interfaces — Produces:**

```ts
export const seatCount = 12;
export const seatNumbers: readonly number[]; // 1..12
export type Assignment =
  | { kind: "together"; seats: number[] }
  | { kind: "split"; seats: number[] }
  | { kind: "full"; free: number };
export function assignSeats(guests: number, occupied: Iterable<number>): Assignment; // seats 오름차순
export function moveSeats(from: readonly number[], to: readonly number[]): number[]; // 길이 같음, 결과는 고객 순서
export function seatGroups(seats: readonly number[]): number[][]; // 정렬 후 연속 묶음
export function seatLabel(seats: readonly number[]): string; // "5–8번", "1–2, 7번", "5번" (en dash)
export function placeLabel(order: { seats: readonly number[]; tableNumber: number | null }): string;
// 좌석 있음 → "좌석 5–8번", 없고 테이블 있음 → "테이블 03", 둘 다 없음 → "자리 미정"
```

`seats.ts`는 `pos.ts`를 import하지 않는다(순환 방지).

후보 비교 순서: 덩어리 수 ↑적은 것 → 가장 작은 덩어리 ↑큰 것 → (끝−시작) 작은 것 → 배정 후 가장 긴 연속 빈자리 긴 것 → 좌석 번호 사전순. 연속 배정에도 같은 비교가 그대로 맞는다. 빈자리에서 `n`개를 고르는 모든 조합을 비교하면 충분하다.

- [ ] **Step 1: 실패하는 테스트 작성** (`tests/seats.test.ts`)
  - 순서대로 앉히기: `[4,4,4]` → `1-4, 5-8, 9-12`; `[2×6]` → `1-2, 3-4, … 11-12`; `[3,2,4]` → `1-3, 4-5, 6-9`; `[4,4,3,2]`의 마지막 → `{kind:"full", free:1}`
  - 점유 `1,2,3,6,7`·2명 → together `4,5`; 점유 `3,4,9,10`·4명 → together `5,6,7,8`; 점유 `4,5,9,10,11`·4명 → split `2,3,6,7`; 점유 `4,6,7,10`·5명 → split `1,2,3,8,9`; 빈 바·12명 → together `1..12`
  - 점유 `2..11`·2명 → split `1,12`(양 끝은 옆자리가 아님)
  - 전수: 모든 점유 4096가지 × 1~12명에서 ⓐ 빈자리 < n ⇔ full이고 `free`가 맞음 ⓑ 결과는 길이 n, 중복 없음, 오름차순, 점유와 겹치지 않음 ⓒ 길이 n 이상의 연속 빈자리가 있음 ⇔ together이며 결과가 연속. 1분 안에 끝나야 한다(반복문 안의 `expect` 호출을 줄이고 위반을 모아 한 번에 단언).
  - `moveSeats([5,6,7],[6,7,8])` → `[8,6,7]`; `moveSeats([5,6,7],[8,6,5])` → `[5,6,8]`; `moveSeats([1,2],[11,12])` → `[11,12]`; `moveSeats([8,6,7],[6,7,9])` → `[9,6,7]`
  - `seatLabel`: `[5,6,7,8]`→`5–8번`, `[7,1,2]`→`1–2, 7번`, `[5]`→`5번`, `1..12`→`1–12번`
  - `placeLabel`: 세 경우
- [ ] **Step 2:** `npx vitest run tests/seats.test.ts` → 모듈 없음으로 실패 확인
- [ ] **Step 3:** 구현
- [ ] **Step 4:** `npm test`, `npm run lint`, `npm run typecheck` 통과

---

### Task 2: 마이그레이션

**Files:** Create `supabase/migrations/20261230002828_bar_seats.sql`. 검증 스크립트와 PGlite 설치는 스크래치패드에만 둔다.

**Interfaces — Produces (Task 3이 사용):**
- `pos_orders.seats smallint[]` null 허용, anon `update(seats)` 권한. `table_number` null 허용, anon insert 권한 회수
- `pos_seats(seat_number smallint primary key, order_id bigint)`, anon `select`
- 상태 `cancelled`, 컬럼 `cancelled_at`
- 중복 좌석 → SQLSTATE `23505`
- `pos_state()`의 `active`는 `departed`, `cancelled` 제외, `order by id`, 각 행에 `seats` 포함

**요구 사항:**
1. 시작 시 `lock table public.pos_orders in share row exclusive mode` 후 `status <> 'departed'` 행이 있으면 `raise exception`(한국어 안내)으로 중단.
2. `pos_one_active_table` 제거, `table_number` not null 해제, `revoke insert(table_number) … from anon`.
3. 상태 check 교체. 새 check `pos_orders_seats_check`: `pending`/`cancelled`는 `seats is null`; 그 밖은 `cardinality(seats) = guest_count` 또는 (`seats is null` 이고 `table_number is not null`). check가 null로 평가되어 통과하지 않도록 쓴다.
4. `pos_seats`: `check (seat_number between 1 and 12)`, `order_id` not null references pos_orders on delete cascade. 먼저 `revoke all … from public, anon, authenticated`, 그다음 anon에 select, insert, delete만. RLS 켜고 `pos_items_server_access`와 같은 정책.
5. `update_order()` 재정의: 기존 규칙 유지 + `pending→pending`에서 seats 변경 거부 / `pending→cancelled`는 `cancelled_at` 기록 / 상태가 같은 `awaiting_cook`·`cooking`·`dining`에서 `seats`가 달라진 UPDATE만 허용(시각 컬럼 유지) / 결제와 이동 외의 seats 변경은 예외. 메뉴·인원 변경은 `pending→pending`에서만.
6. `pos_private.sync_seats()` after update 트리거 `pos_02_sync_seats`: 결제·이동이면 이 주문의 `pos_seats`를 지우고 `unnest(new.seats)`를 번호순으로 넣음, 퇴실이면 지움. `security invoker`, `search_path = ''`, 기존 함수처럼 execute 권한 정리.
7. `pos_state()` 재정의: 위 active 조건만 바꾸고 history·metrics 정의는 유지.

- [ ] **Step 1: 검증 스크립트 작성** — 스크래치패드 `bar-db/`에 `@electric-sql/pglite` 설치. 역할 `anon`, `authenticated`, publication `supabase_realtime`을 만들고 마이그레이션을 파일명 순으로 실행. 새 마이그레이션 직전에 퇴실까지 끝난 이전 주문 1건(테이블 3, `yeol`)을 넣는다. 서버 토큰은 임의 값의 sha256을 `server_keys`에 넣고, `set role anon`과 `request.headers` 설정으로 앱과 같은 조건에서 실행.
- [ ] **Step 2: 새 마이그레이션 없이 실행해 실패 확인**
- [ ] **Step 3: 마이그레이션 작성**
- [ ] **Step 4: 다음을 모두 확인**
  - 주문 생성 → 결제+`{1,2}` 한 번의 UPDATE → 항목 2개, `pos_seats` 2행, `paid_at` 기록
  - 다른 주문을 `{2,3}`으로 결제 → 23505, 그 주문은 `pending`·seats null·항목 0개 그대로
  - 개수 불일치, `{0,1}`, `{13,1}`, `{1,1}`, `{1,null}`, seats 없이 결제 → 전부 거부
  - `awaiting_cook`·`cooking`·`dining` 각각에서 이동 성공, 상태와 시각 유지, 점유 행 교체, 찬 좌석으로 이동 거부, 이동 뒤 조리 시작·완료 정상
  - 조리 완료 전 퇴실 거부. 퇴실 → 점유 0행, `seats`는 남음, 같은 좌석 재배정 가능, 퇴실 후 seats 변경 거부
  - `pending→cancelled` 성공, active·history에 없음, 취소 후 어떤 변경도 거부. 결제 후 취소 거부
  - 결제와 함께 메뉴·인원을 바꾸는 UPDATE 거부
  - 이전 주문이 history에 `table_number` 3으로 남고 metrics count 유지
  - 토큰이 틀리면 `pos_seats` 조회 0행, 쓰기 실패, `pos_state()` 거부. anon의 `insert(table_number)` 거부
  - 결제·이동·퇴실·취소마다 `pos_signal.revision` 변경
  - 별도 DB: 활성 주문이 있으면 마이그레이션이 중단되고 스키마가 그대로임(트랜잭션으로 실행)

---

### Task 3: 타입, 검증, 서버 API, 훅

**Files:** Modify `src/lib/pos.ts`, `src/lib/validation.ts`, `src/lib/supabase/server.ts`, `src/hooks/use-pos.ts`, `src/app/api/orders/[id]/pay/route.ts`, `src/app/api/sessions/[id]/[action]/route.ts`, `tests/pos.test.ts` · Create `src/app/api/orders/[id]/cancel/route.ts`

**Interfaces — Consumes:** Task 1 전체, Task 2의 DB 계약.

**Produces:**

```ts
// pos.ts: tableCount, tables 제거
type Order = { …; tableNumber: number | null; seats: number[] }; // 결제 전과 이전 기록은 []
type KitchenTicket = OrderItem & { seatNumber: number | null; seats: number[]; guestCount: number; paidAt: string; progress: OrderProgress };
// seatNumber = order.seats[item.itemIndex] ?? null
export function occupiedSeats(active: ActiveOrder[]): number[];

// validation.ts
export const createSchema = editSchema;            // tableNumber 없음
export const paySchema;  // { seats?: number[] }  seats: 1~12 정수, 1~12개, 중복 없음
export const moveSchema; // { from: number[]; seats: number[] } 길이 같음, 집합이 같으면 거부
transitions: pay, cancel(pending→cancelled), depart

// use-pos.ts
export type Mutation = { path: string; method?: "PATCH" | "POST"; version?: string;
  body?: { guestCount: number; selections: Draft[] } | { seats: number[] } | { from: number[]; seats: number[] } };
export type MutationResult = { order?: Order; proposal?: number[]; seats?: number[] };
export type Mutate = (change: Mutation) => Promise<MutationResult | null>;
```

**API 동작:**
- `payOrder(request, id)`: 빈 본문은 `{}`. 주문(`pending`)과 `pos_seats`를 읽는다. 확인된 seats 개수가 인원과 다르면 400. 모두 비었으면 그대로, 아니면 `assignSeats`. `together`만 자동 저장하고 `split`은 `{ proposal }` 200, `full`은 409 `빈자리가 부족합니다. {n}석이 필요하지만 {free}석만 비어 있습니다.` 저장은 `{status:"awaiting_cook", seats}` 한 번의 update에 `id`, `status=pending`, `If-Match`→`updated_at` 조건. 23505·40P01이면 점유를 다시 읽어 총 3회까지 시도하고, 다시 계산할 때는 확인된 seats도 비었는지 재확인한다. 끝내 실패하면 409 `다른 결제와 좌석이 겹쳤습니다. 다시 시도해 주세요.` 주문이 없거나 버전이 다르면 기존 `transition`의 404/409 규칙과 문구 유지. 성공은 `{ order, sessionId }`.
- `moveOrder(request, id)`: `moveSeats(from, seats)`를 계산해 `id`, 상태 3종, `seats = from` 조건으로 update. 23505 → 409 `이미 이용 중인 좌석입니다. 다시 선택해 주세요.` 행 없음 → 409 기존 문구. 성공은 `{ seats }`.
- 취소: `transition(id, "cancel", if-match)`.
- `sessions/[id]/[action]`은 `depart`와 `move`만 받고 나머지는 기존 404 JSON 오류. `pay`와 `cancel`은 이 경로로 불가.
- `snapshot()`: `seats: row.seats ?? []`, `tableCount` 대신 `seatCount`. 주문 생성 400 문구에서 "테이블" 제거, 생성의 23505 처리 제거.

- [ ] **Step 1: `tests/pos.test.ts` 갱신(먼저 실패 확인)** — 메뉴 전 조합은 `createSchema`에 tableNumber 없이 통과; 테이블 번호 테스트는 제거; `paySchema`: `{}`·`{seats:[1,2]}` 통과, `[]`, `[0]`, `[13]`, `[1,1]`, `[1.5]`, `["1"]` 거부; `moveSchema`: 길이 불일치·같은 집합 거부; `kitchenTickets`의 `seatNumber`가 `seats[itemIndex]`(예: seats `[8,6]` → 8, 6); `occupiedSeats`; transitions 키 `["pay","cancel","depart"]`
- [ ] **Step 2:** 구현
- [ ] **Step 3:** `payOrder`의 재시도·확인 좌석 판단은 DB 없이 시험할 수 있도록 순수 함수 `choosePaySeats(guests, occupied, confirmed?): Assignment`(`src/lib/seats.ts`, 확인 좌석이 모두 비면 `split`이 아니라 `together`로 반환)로 분리하고 `tests/seats.test.ts`에 추가: 확인 좌석이 모두 빔 → 그 좌석; 하나가 참 + 연속 가능 → 새 연속 좌석; 하나가 참 + 연속 불가 → split; 자리 부족 → full
- [ ] **Step 4:** `npm test` 통과. `npm run typecheck`의 오류는 `src/features/`와 `src/components/order-info.tsx`에만 남아야 한다(Task 4에서 해소).

---

### Task 4: 카운터와 주방 화면

**Files:** Create `src/features/counter/bar.tsx`, `src/features/counter/order-list.tsx`, `src/features/counter/statistics.tsx` · Delete `src/features/counter/floor.tsx` · Modify `src/features/counter/counter.tsx`, `src/features/orders/order-form.tsx`, `src/features/kitchen/kitchen.tsx`, `src/components/order-info.tsx`, `src/app/pos.css`

동작과 문구는 명세의 "화면" 절 전체가 요구 사항이다. 이 작업의 구현자는 명세를 읽는다.

**접근 가능한 이름(E2E와 공유):**

| 요소 | 이름 | DOM id |
|---|---|---|
| 새 주문 버튼 | `새 주문` | `new-order` |
| 빈 좌석(비활성) | `좌석 5, 비어 있음` | `seat-5` |
| 이용 중 좌석 | `좌석 5, 조리 중, 주문 #123` | `seat-5` |
| 이동 중 좌석 | `좌석 5, 선택됨` / `좌석 5, 선택 가능` + `aria-pressed` | `seat-5` |
| 주문 현황 행 | `주문 #123, 4명, 좌석 5–8번, 식사 중` / `주문 #123, 4명, 결제 대기` | `order-123` |
| 퇴실(행) | `주문 #123 퇴실` | |
| 상세 버튼 | `주문 취소`, `주문 변경`, `결제 완료`, `자리 이동`, `퇴실` | |
| 이동 모드 | `이동 저장`, `이동 취소` | |
| 나눠 앉기 확인 | `나눠 앉기로 결제`, `취소` | |

**결정 사항:**
- 배치: 왼쪽 위→아래 1·2·3, 앞줄 왼→오 4~9, 오른쪽 아래→위 10·11·12, 위쪽 가운데 직원 출입구, 가운데 조리 공간. DOM 순서는 번호순.
- 좁은 화면에서는 앞줄 6석이 전체 폭을 쓰면 375px에서도 44px 이상이 된다.
- 같은 주문의 이웃 좌석(모서리 포함) 사이는 띠로 잇는다. 일행 강조는 hover와 focus 모두에서 동작한다.
- 다른 일행으로 나뉜 상태도 색만으로 전달하지 않는다(주문번호 텍스트).
- 이동 모드는 대화상자를 닫고 배치도 위에 안내 줄(`좌석 {현재 선택}/{인원} 선택`)과 저장·취소를 둔다. 이동 중 다른 일행 좌석, 새 주문, 주문 현황 행은 비활성. 개수가 다르거나 원래와 같으면 저장 비활성. 스냅샷이 바뀌면 찬 좌석을 선택에서 빼고, 일행이 활성 목록에서 사라지면 모드를 끝낸다. 이 두 규칙은 effect에서 setState하지 말고 렌더 중 계산으로 처리한다.
- 결제: `mutate`가 `{proposal}`을 주면 확인 창 → `{seats: proposal}`로 다시 결제. 다시 `{proposal}`이 오면 새 제안으로 확인 창을 갱신한다.
- 완료 창: `payment-title` 유지, 좌석 표기를 크게, 아래에 좌석별 음료 목록(`좌석 5`, 음료, 옵션).
- `Summary`: 좌석이 있으면 각 줄 앞이 `좌석 5`, 결제 전에는 `고객 1`, 이전 기록은 지금처럼.
- `Elapsed`의 aria-label은 `좌석 이용 시간`. `usePos`의 연결 오류 문구도 `주문 상태를 다시 확인해 주세요.`로.
- 창을 닫으면 열었던 요소로, 없어졌거나 비활성이면 `new-order`로 포커스.
- 단축키 `N`: `event.code === "KeyN"`, 창·주문서·이동 모드가 없고 입력 요소에 포커스가 없을 때만. 배치도 머리글에 안내.
- 쓰지 않게 된 `.room`, `.entrance` 등 CSS와 `h2` 문구를 정리하고, 화면에 "테이블"이 남지 않게 한다(이전 기록의 `테이블 03` 제외).
- 컴포넌트를 추가하지 말고 기존 `src/components`를 쓴다.

- [ ] **Step 1:** 구현
- [ ] **Step 2:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`(`.env` 없이 빌드가 실패하면 원인을 보고) 통과
- [ ] **Step 3:** `src/`에서 `테이블`, `tableCount`, `floor` 검색 결과가 의도한 것만 남았는지 확인

---

### Task 5: 문서와 E2E

**Files:** Modify `tests/pos.spec.ts`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`

- [ ] **Step 1:** E2E를 새 흐름으로 고친다. 기존 검증 항목(400/413, 버전 충돌 409, 두 화면 동기화, 조리, 통계 증가, 내역)을 유지하고 추가한다: `n` 키로 시작, 결제 창에 `예상 좌석 1–2번`, 결제 후 좌석 1·2, 나눠 앉기(API로 자리를 채운 뒤 `{proposal}` 확인 → 결제), 자리 부족 409, 자리 이동 후 주방 좌석 번호, 주문 취소 후 active에서 사라짐. 테스트가 만든 주문은 끝에 모두 퇴실·취소로 정리하고, 실패해도 정리되도록 `finally`에서 이 테스트가 만든 id만 정리한다. 실행하지 않는다.
- [ ] **Step 2:** 네 문서에서 테이블 8개, 숫자키, `pos_one_active_table`, `floor.tsx`, API 목록, 상태 흐름(`cancelled` 추가), 변경 시 함께 고칠 곳을 새 내용으로 고친다. AGENTS.md의 Next.js 자동 생성 블록은 건드리지 않는다. `npm test`가 두 파일을 실행한다는 점도 반영한다.
- [ ] **Step 3:** `npm run lint`, `npm run typecheck`

---

### Task 6: 실행 확인 (Haiku 서버 담당, 메인 에이전트 검토)

- [ ] **Step 1:** Haiku가 이 작업 폴더의 개발 서버를 3100번에서 실행하고 응답과 로그를 확인한다. 3000번은 건드리지 않는다.
- [ ] **Step 2:** 메인 에이전트가 `/api/state`를 브라우저에서 가짜 응답으로 바꿔 빈 바, 혼잡, 나뉜 일행, 12명 일행, 이동 모드를 데스크톱·태블릿·375px에서 확인한다.
- [ ] **Step 3:** 사용자 승인 후 Cloud DB에 마이그레이션을 적용하고 E2E를 실행한다.
