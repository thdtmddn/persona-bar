# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## 명령

```powershell
npm ci
npm run dev                  # http://localhost:3000 (카운터), /kitchen (주방)
npm run lint
npm run typecheck            # next typegen 후 tsc
npm test                     # Vitest (tests/pos.test.ts, tests/seats.test.ts)
npx vitest run tests/pos.test.ts -t "주문 검증"   # 이름으로 일부 테스트만
npm run build
```

E2E(`npm run test:e2e`)는 `POS_E2E_URL`이 없으면 건너뛴다. 실제 주문을 쓰므로 활성 주문이 없는 테스트 DB에서만 실행한다(AGENTS.md "검증").

`.env.local`은 Supabase **Cloud**에 연결되며 로컬 DB는 구성되어 있지 않다. 개발 서버에서 누르는 주문·결제·조리·퇴실은 그 DB에 그대로 기록된다. 확인만 할 때는 `GET /api/health`, `GET /api/state`와 화면 조회까지만 한다. 새 프로젝트 연결 절차(서버 토큰 해시 등록)는 `README.md`에 있다.

## 여러 파일에 걸친 구조

- 변경 흐름: `usePos().mutate()` → Route Handler → `src/lib/supabase/server.ts` → Postgres. 상태 규칙은 DB 트리거가 최종 강제하고, 트리거가 `pos_signal`을 갱신하면 모든 화면이 `/api/state`를 다시 읽는다.
- 상태는 두 층이다. 주문(`pos_orders`)과 음료 한 잔(`pos_order_items`). API가 직접 바꾸는 주문 상태는 `pay`, `cancel`, `depart`뿐이고(`transitions`), 음료의 `start`, `complete`(`itemTransitions`)가 트리거를 통해 주문을 `cooking`, `dining`으로 옮긴다. 음료 행도 결제 시 트리거가 만든다.
- 좌석 규칙은 `src/lib/seats.ts`의 순수 함수이고 서버(확정)와 화면(예상)이 함께 쓴다. 서버가 결제 때 `pos_orders.seats`를 상태와 한 번에 저장하면 트리거가 `pos_seats`를 맞춘다. 자리 이동은 상태를 바꾸지 않고 `seats`만 바꾼다.
- 응답의 `updatedAt`은 DB의 `updated_at`과 다를 수 있다. `server.ts`의 `serialize()`는 결제된 주문에 `paid_at`을 넣으므로, 결제 후의 주문 버전으로 `If-Match`를 비교하면 안 된다(자리 이동은 `from` 좌석으로 비교한다). 음료 항목의 `updatedAt`은 DB 값 그대로다.
- 마이그레이션은 시간순으로 함수(`pos_state()`, `update_order()`)를 다시 정의한다. 현재 동작은 가장 나중의 정의를 확인한다.

## 메뉴를 바꿀 때 함께 고칠 곳

- `src/lib/pos.ts`: `menu`. 과거 ID는 `legacyMenuNames`에 남겨 결제 내역이 읽히게 한다.
- `supabase/migrations/`: `pos_order_items`의 `ramen`/`topping` check 제약을 새 마이그레이션으로 교체한다. 빠뜨리면 주문 생성은 되고 결제에서 실패한다.
- `src/features/kitchen/kitchen.tsx`: 음료 ID별 아이콘·색·재료 표시 맵.
- `src/features/orders/order-form.tsx`: 옵션은 `lemon-slice` / `none` 토글 하나로 고정되어 있다.
- `tests/pos.test.ts`, `tests/pos.spec.ts`: 메뉴명 기대값.

좌석 수를 바꿀 때는 `src/lib/seats.ts`(`barSeatCount`, `tableCount`)와 함께 `src/features/counter/bar.tsx` 및 `src/app/pos.css`의 바·테이블 배치, `pos_orders.seats`와 `pos_seats`의 SQL check 제약 및 테이블 exclusion 제약(새 마이그레이션)도 고쳐야 한다.
