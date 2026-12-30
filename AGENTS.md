<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Persona Bar POS 개발 지침

## 프로젝트 개요 및 개발 환경

- 동아리 음료 바(Persona Bar)의 좌석 선택, 현장 주문 확정, 조리(음료 제조), 퇴실 관리용 POS이다. 라면가게 POS(`dongari-noodle`)에서 분기했다. 카운터(`/`)와 주방(`/kitchen`)은 같은 Supabase Cloud DB를 사용한다.
- 결제 기능은 없다. 주문을 확정하면 바로 주방에 전달되고 `paid_at`은 비워 둔다. 선불·후불 결제는 나중에 이 열을 사용해 붙인다. 가격 계산, 결제 금액 저장, PG·카드 결제 연동은 없다.
- Node.js 26, npm, Next.js 16 App Router, React 19, TypeScript(strict), Tailwind CSS v4를 사용한다. UI 기반은 shadcn/ui(Base UI, `base-nova`)와 ReUI이다. 정확한 패키지 버전과 실행 명령은 `package.json` 및 `package-lock.json`을 기준으로 한다.
- 의존성 설치는 `npm ci`, 개발 서버는 `npm run dev`를 사용한다. 환경 설정과 운영 방법은 `README.md` 및 `.env.example`을 참고한다.
- 기존 구조 및 컴포넌트를 우선 재사용하고, 변경 범위를 요청된 기능에 맞춘다. 도메인 규칙은 공통 정의를 사용하고 새 의존성이나 아키텍처는 필요한 경우에만 도입한다.

## 코드 배치 및 책임

| 경로 | 역할 |
| --- | --- |
| `src/app/` | 페이지, 공통 레이아웃, API Route Handler, CSS |
| `src/features/pos.tsx` | 카운터와 주방의 공통 클라이언트 진입점, 화면 전환 및 연결 상태 |
| `src/features/counter/` | 바 배치도, 주문 현황, 주문 상세, 자리 이동, 퇴실, 주문 내역 및 통계 |
| `src/features/orders/` | 자리별 메뉴 선택과 주문 확정 폼 |
| `src/features/kitchen/` | 확정된 주문의 조리 대기열, 조리 시작·완료 |
| `src/components/ui/`, `src/components/reui/` | 재사용 가능한 UI 컴포넌트 |
| `src/components/order-info.tsx` | 공통 주문 요약, 상태 배지 및 경과 시간 |
| `src/hooks/use-pos.ts` | 상태 조회, Realtime 구독, 폴링 및 주문 변경 요청 |
| `src/lib/pos.ts` | 메뉴, 주문 및 상태 타입, 시간·이름 표시 함수 |
| `src/lib/draft.ts` | 확정 전 주문(고른 자리와 메뉴)의 순수 함수 |
| `src/lib/seats.ts` | 좌석 수, 합석 방지·자리 이동 규칙, 좌석 표기 |
| `src/lib/validation.ts` | Zod 주문 입력 검증과 허용 상태 전이 |
| `src/lib/supabase/server.ts` | 서버 전용 DB 접근, 응답 직렬화 및 오류 처리 |
| `supabase/migrations/` | DB 스키마, 제약 조건, RLS, 트리거 및 통계 RPC |
| `tests/` | Vitest 단위 테스트와 Playwright POS 흐름 테스트 |

- 페이지와 Route Handler는 얇게 유지한다. 화면 동작은 기능 컴포넌트, 공통 업무 규칙은 `src/lib/`, DB 접근은 서버 모듈에 둔다.
- 현재 `Pos`의 `"use client"` 경계를 유지하며, 브라우저 API와 React 훅을 사용해야 하는 경우 클라이언트 컴포넌트를 사용한다. 서버 전용 모듈은 클라이언트 경계 밖에 둔다.
- 공통 파일 접근에는 `@/` 경로 별칭을 사용하고, 타입 전용 import에는 `import type` 또는 `type` 지정자를 사용한다. 기존 파일의 코드 스타일을 따른다.

## 주문 업무 규칙

- 좌석은 ㄷ자 바의 1인석 1~12번과 바에서 떨어진 2인 테이블 T1~T4(좌석 번호 13~20, T1이 13·14번)이다. 한 자리가 고객 한 명이며 인원 입력은 없고 전체 20석이 한계다. 고객마다 음료 하나가 필수다. 레몬슬라이스는 항상 들어가므로 선택·표시하지 않고 `lemon-slice`로 저장한다(`none`은 이전 기록). 코드와 DB에서는 음료를 `ramen`, 옵션을 `topping` 필드에 저장한다. 메뉴는 `src/lib/pos.ts`의 정의를 활용하며, 이전 라면 메뉴 ID는 과거 주문 내역 표시와 DB 제약을 위해 남아 있다.
- 주문 상태는 다음 순서로 진행된다. UI의 `empty`는 표시용 상태이며 DB의 주문 상태가 아니다.

  `awaiting_cook`(조리 대기) → `cooking`(조리 중) → `dining`(식사 중) → `departed`(퇴실)

  확정 전 주문은 화면에만 있고 DB에 저장하지 않는다. 확정한 주문은 수정·취소할 수 없고 추가 주문은 없다. `pending`은 더 이상 쓰지 않으며 `cancelled`는 이전 기록에만 남는다(활성 목록에서 제외).

- 주문과 점유 세션은 동일한 ID를 사용한다. 직원이 빈자리를 골라 메뉴를 받고, 확정(`POST /api/orders`) 한 번으로 주문·좌석 점유·주방 항목을 한 트랜잭션에 저장한다. 번호가 이어지면 옆자리이고(12번과 1번은 아니다) 떨어진 자리도 함께 고를 수 있다. 한 테이블에는 한 일행만 앉으며 DB의 exclusion 제약이 강제한다.
- 좌석은 `pos_orders.seats`(`seats[i]`가 고객 `i`의 좌석)에 저장한다. 점유 중인 좌석만 `pos_seats`에 행이 있으며 DB 트리거가 관리한다. 퇴실 전에는 자리 이동이 가능하고, 퇴실은 일행 전체 단위다.
- INSERT 트리거가 `confirmed_at`을 기록하고 `pos_order_items`에 메뉴별(잔별) 조리 항목을 생성한다. 주방은 미완료 메뉴 항목을 확정 시각·주문·항목순으로 개별 표시한다. 첫 메뉴가 조리 시작되면 주문 상태가 `cooking`이 되고, 모든 메뉴가 조리 완료되면 `dining`(식사 중)으로 전환된다. 카운터와 주방은 `조리 완료 / 주문 메뉴 갯수`를 함께 표시한다. 식사 및 점유 시간은 조리 완료 시각부터 계산한다.
- 확정·조리 시작·조리 완료·퇴실 시각은 DB 트리거가 기록한다. 통계는 서버의 `pos_state()`에서 확정 시각 기준으로 계산하며, 최근 주문 내역 최대 30건과 전체 기록의 평균(`waitToComplete`/`cookingToComplete`는 메뉴 항목별, `waitToDeparture`는 주문별)을 제공한다. 각 평균에는 해당 종료 시각이 기록된 항목/주문만 포함한다.
- 메뉴 ID, 상태, 좌석 수 또는 인원 제한을 변경할 때는 Zod, SQL 제약·트리거, 화면 배치 및 단축키, 기존 주문 내역, 관련 테스트의 영향까지 확인한다.

## API, 동기화 및 데이터 무결성

- 화면에서는 `usePos()`의 `state`, `mutate()`, `refresh()`를 사용한다. 주문 확정은 `POST /api/orders`(`{ seats, selections }`, `selections[i]`는 `seats[i]`의 음료), 자리 이동은 `POST /api/sessions/[id]/move`(`{ from, seats }`), 메뉴별 조리 시작·완료는 `POST /api/items/[id]/[action]`, 퇴실은 `POST /api/sessions/[id]/depart`를 사용한다. 주문 수정·결제·취소 API는 없다.
- DB를 주문 상태의 기준으로 삼는다. Realtime의 `pos_signal`은 갱신 신호만 제공하며, 실제 주문 데이터는 `/api/state`에서 다시 조회한다. 상태 및 health 응답은 캐시 없이 제공한다.
- 조회 응답 순서, 변경 요청 잠금, 요청 완료 후 재조회, 연결 상태 표시를 유지한다. Realtime 연결 시 15초, 연결 끊김 시 3초의 보완 폴링과 재연결·화면 복귀 시 갱신 처리를 고려한다. 확정 전 주문 초안은 갱신된 스냅샷과 독립적으로 유지한다.
- 조리 상태 변경에는 `If-Match` 및 항목의 `updatedAt`을 사용해 오래된 요청의 충돌을 감지한다. 주문 확정의 좌석 충돌은 `pos_seats` 기본 키와 테이블 exclusion 제약이 409로 막는다. 상태 변경 쿼리의 이전 상태 조건과 전이 트리거를 유지한다. 자리 이동은 `from`으로 충돌을 감지한다. 중복 클릭, 여러 기기의 동시 조작, 요청 실패 시에도 일관된 상태를 유지한다.
- 외부 입력은 서버에서 Zod와 ID 검증을 거친다. `respond()`를 활용해 성공 및 오류 응답 형식을 유지하고, 충돌(409), 잘못된 입력(400), 없는 주문·경로(404), 64 KiB 초과 요청(413), DB 연결 실패(503) 등 기존 오류 처리와 한국어 메시지를 보존한다.

## Supabase 및 환경 설정

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`는 공개 가능한 연결 정보이다. `POS_SERVER_TOKEN`과 `x-pos-token` 헤더는 서버 모듈에서만 사용한다. 비밀값을 클라이언트 코드, `NEXT_PUBLIC_` 변수, 로그, Git에 노출하지 않는다.
- `pos_orders`, `pos_seats`와 `pos_state()`의 서버 토큰 검증 및 RLS를 유지한다. 브라우저의 Supabase 접근은 `pos_signal` 구독에 사용한다. 현재 POS 앱과 HTTP API는 로그인 없이 동작하며 운영 기기가 접근하는 네트워크에서 사용할 것을 전제로 한다.
- 스키마 변경은 기존 적용된 마이그레이션 이후의 새 타임스탬프 SQL 파일로 추가하고, 기존 주문 기록도 처리할 수 있도록 작성한다. RLS, 권한, 트리거 및 RPC의 영향도 검토한다.
- 개발과 시험에는 로컬 DB를 쓰지 않고 운영 Supabase Cloud DB를 그대로 사용한다(2026-12-30 사용자 결정). 시험 주문은 주문 내역과 통계에 남으므로 꼭 필요한 만큼만 만들고 퇴실까지 처리한다. DB 초기화, 기록 삭제, 마이그레이션 적용은 연결 대상을 확인하고 요청 범위에 포함된 경우에만 실행한다. 주문 확정 마이그레이션(`20261230044431_order_confirm.sql`)은 퇴실하지 않은 주문이 하나도 없어야 적용된다. 이전 앱과 새 DB는 호환되지 않으므로 영업하지 않는 시간에 서버 중지 → 마이그레이션 → 새 버전 실행 순서로 적용한다.
- `NEXT_PUBLIC_` 변수는 브라우저 빌드에 포함되므로 값을 바꾸면 다시 빌드한다. 연결 상태는 `/api/health`의 `{"ok":true}`로 확인한다.

## 운영 및 문제 확인

- 운영은 `npm run build` 후 `npm start`로 실행한다. 카운터 PC를 서버로 쓰면 다른 기기는 같은 네트워크에서 `http://<서버 PC의 IPv4>:3000/kitchen`처럼 접속한다. 접속되지 않으면 IPv4(`ipconfig`), 실제 수신 포트, `--hostname 0.0.0.0` 지정, 방화벽을 확인한다.
- 로그인 없이 동작하므로 신뢰된 네트워크 밖으로 공개하려면 인증과 접근 제어를 먼저 설계해야 한다.
- "데이터베이스 연결을 확인해 주세요."가 나오면 `.env.local`의 세 변수, 서버 토큰 해시 등록, 마이그레이션 적용 여부를 확인한다.
- 주방에 주문이 보이지 않으면 확정 여부, `/api/state`의 `active`, Realtime publication의 `pos_signal`을 확인한다.

## UI 및 접근성

- 한국어 운영 화면과 기존 Pretendard 글꼴, 짙은 초록색 주요 액션, 상태별 배지·색상, 바 배치 및 주방 카드 스타일을 따른다. 공통 디자인 토큰은 `globals.css`, POS 화면의 레이아웃 및 상태별 스타일은 `pos.css`에 둔다. Tailwind 유틸리티와 기존 컴포넌트의 variant를 활용한다.
- 버튼, 다이얼로그, 카드, 로딩 표시, 숫자 입력, 상태 배지는 기존 UI 컴포넌트를 활용한다. 처리 중에는 `LoadingButton` 또는 기존 `busy` 상태로 중복 실행을 막고, 연결 장애 시 상태를 변경하는 동작을 제한하며 오류는 Sonner로 안내한다.
- 카운터 PC의 주문 받기 단축키 `N`(고른 자리가 있을 때), 확인 팝업을 여는 Ctrl+Enter(팝업에서는 확정되지 않음), 창 닫기와 배치도 복귀 Esc 및 창을 닫을 때의 포커스 복귀를 유지한다. 단축키는 현재 입력 필드와 모달의 상태를 고려한다.
- 태블릿 터치 조작도 고려한다. 버튼은 누르기 쉽도록 배치하고, 작은 화면에서 가로 넘침과 다이얼로그 내용 잘림을 확인한다. 버튼의 접근 가능한 이름, 다이얼로그 제목·설명, 포커스 표시 및 색상 외의 상태 텍스트를 제공한다.

## 검증

- 코드 변경 후 영향에 따라 `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`를 실행한다. `typecheck`는 Next.js 라우트 타입 생성(`next typegen`)을 포함한다. 문서만 변경한 경우 문서와 실제 코드의 일치 여부를 확인한다.
- 검증 로직과 표시 함수의 테스트는 `tests/pos.test.ts`, 좌석 규칙 테스트는 `tests/seats.test.ts`, 확정 전 주문 테스트는 `tests/draft.test.ts`(`npm test`는 세 파일을 실행), 두 화면의 업무 흐름은 `tests/pos.spec.ts`에 있다. 업무 규칙 변경 시 관련 테스트의 기대값도 함께 확인한다.
- E2E는 실제 주문 2건을 만들어 퇴실까지 처리하며 기록이 남는다. 활성 주문이 하나도 없을 때만, 서버 주소를 `POS_E2E_URL`에 지정한 뒤 `npm run test:e2e`를 실행한다. Chrome이 필요하다.
- 주문 흐름 변경 시 자리 선택 → 메뉴 선택 → 확정 → 주방 동기화 → 자리 이동 → 조리 → 퇴실, 겹친 자리의 메뉴 이전, 잘못된 입력, 중복 좌석 및 상태 충돌을 확인한다. UI 변경 시 카운터와 주방의 해당 동작 및 데스크톱·태블릿 레이아웃을 확인한다.
- 실행하지 못한 검증은 완료 보고에 사유와 함께 명시한다. 설치·환경 설정·운영 방법을 변경하면 `README.md`와 `.env.example`의 관련 내용도 함께 확인한다.
