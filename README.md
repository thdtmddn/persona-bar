> 이 프로젝트는 [dongari-noodle](https://github.com/thdtmddn/dongari-noodle)에서 분기되었습니다.

# Persona Bar POS

동아리 음료 바(**Persona Bar**)의 좌석 선택, 현장 주문 확정, 주방(제조) 대기열 및 퇴실을 실시간으로 관리하기 위해 만든 웹 POS 애플리케이션입니다.

카운터(`/`)와 주방(`/kitchen`)이 하나의 Supabase Cloud PostgreSQL 데이터베이스를 공유하며, 여러 기기(PC·태블릿)에서 주문과 조리 상태를 실시간으로 동기화합니다.

> 현재 버전에는 **결제 기능이 없습니다**. 주문을 확정하면 바로 주방에 전달되며 결제 기록(`paid_at`)은 비워 둡니다. 선불·후불 결제는 나중에 붙일 예정입니다. 로그인 인증 기능도 없으므로 운영 기기만 접근할 수 있는 신뢰된 네트워크에서 사용하세요.

---

## 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| **프레임워크 / 런타임** | Next.js 16.5.3 (App Router, Turbopack), React 19.3.1, TypeScript (strict), Node.js 26 |
| **UI / 스타일링** | Tailwind CSS v4 (`@tailwindcss/turbopack`), shadcn/ui (`base-nova`, `@base-ui/react`), ReUI, Pretendard, Lucide React, Sonner |
| **백엔드 / DB / 검증** | Supabase Cloud (PostgreSQL, Realtime, RLS, RPC, 트리거), `@supabase/supabase-js` v2, Zod v4, `server-only` |
| **테스트 / 품질** | Vitest (단위 테스트), Playwright (E2E 테스트), ESLint |

---

## 메뉴 및 주문 규칙

- **좌석 / 인원**: ㄷ자 바의 1인석 `1~12`번과 바에서 떨어진 2인 테이블 `T1~T4`(총 20석). 직원이 빈자리를 직접 고르며 한 자리가 고객 한 명입니다. 인원 입력은 없고 전체 20석이 한계입니다. 떨어진 자리도 함께 고를 수 있고, 한 테이블에는 한 일행만 앉습니다. 번호가 이어지면 옆자리이며 12번과 1번은 옆자리가 아닙니다.
- **음료 (고객당 1개 필수 선택)**:
  - 오렌지 + 자몽 + 레몬즙 (`orange-grapefruit-lemon`)
  - 오렌지 + 홍차 + 레몬즙 (`orange-tea-lemon`)
  - 자몽 + 레몬즙 (`grapefruit-lemon`)
  - 오렌지 + 레몬즙 (`orange-lemon`)
- **추가 옵션**: `레몬슬라이스` 넣기 / 없음 토글 (`lemon-slice` / `none`)
- **주문 상태 흐름**:
  `조리 대기(awaiting_cook)` → `조리 중(cooking)` → `식사 중(dining)` → `퇴실(departed)`
  확정한 주문은 수정하거나 취소할 수 없고, 추가 주문은 없습니다.

---

## 실행 및 사용 방법

### 1. 설치 및 개발 서버 실행

```powershell
npm ci
npm run dev
```

> Windows PowerShell 실행 정책으로 `npm.ps1`이 차단된 환경에서는 `npm.cmd`를 사용하세요.

### 2. 카운터 (`/`)

- 배치도에서 빈자리를 눌러 고른 뒤 **주문 받기 · n명** 버튼 또는 키보드 `N`으로 메뉴 화면을 엽니다. 고른 자리가 없으면 동작하지 않으며, **선택 해제**로 고른 자리를 비웁니다.
- 자리마다 음료(필수)와 레몬슬라이스 옵션을 선택합니다.
- **주문 확정** 버튼 또는 `Ctrl+Enter`는 확인 팝업을 엽니다. 팝업의 **확정**을 눌러야 저장되며 `Ctrl+Enter`로는 확정되지 않습니다. `Esc`는 팝업만 닫고, 메뉴 화면에서는 고른 자리와 메뉴를 유지한 채 배치도로 돌아갑니다.
- 확정하면 주문·좌석·메뉴별(잔별) 조리 티켓이 한 번에 저장되어 주방에 전달됩니다.
- 메뉴를 고르는 중 다른 기기가 같은 자리를 먼저 확정하면 겹침을 알리고 확정을 막습니다. 배치도에서 자리를 다시 고르면 겹친 자리의 메뉴가 새 자리로 옮겨집니다.
- 퇴실 전에는 주문 상세의 **자리 이동**으로 좌석을 바꿀 수 있습니다.
- 모든 음료가 완료되어 **식사 중** 상태가 되면 점유 경과 시간이 흐르기 시작하며, **퇴실 처리** 시 일행의 좌석이 모두 비워집니다.
- 상단 대시보드에서 이용 중인 좌석 수, 구간별 평균 시간(`조리 대기 → 완료`, `조리 시작 → 완료`, `조리 대기 → 퇴실`, 모두 확정 시각 기준), 주문 내역(최대 30건)을 확인할 수 있습니다.

### 3. 주방 (`/kitchen`)

- 확정된 주문의 개별 음료 티켓을 좌석 번호와 함께 **확정 시각 · 주문 · 항목 순번** 오름차순으로 표시합니다. (`전체`, `조리 대기`, `조리 중` 탭 필터 제공)
- 각 티켓에서 **조리 시작**과 **조리 완료**를 처리합니다.
- 첫 음료가 조리 시작되면 해당 주문이 `조리 중` 상태로 바뀌고, 주문의 모든 음료가 조리 완료되면 `식사 중` 상태로 자동 전환됩니다.
- 카운터와 주방 모두 `완료 / 전체` 진행 배지를 함께 표시합니다.

---

## 기술 아키텍처 및 동기화

### 디렉터리 구조

| 경로 | 역할 |
| --- | --- |
| `src/app/` | 페이지(`/`, `/kitchen`), 공통 레이아웃, API Route Handler, CSS(`globals.css`, `pos.css`) |
| `src/features/pos.tsx` | 카운터·주방 공통 클라이언트 진입점, 네비게이션, 연결 상태 표시, 실시간 시계 |
| `src/features/counter/` | 바 배치도, 주문 현황 목록, 통계 카드, 주문 상세, 퇴실·주문 내역 팝업, 키보드 단축키 |
| `src/features/orders/` | 자리별 음료·옵션 선택과 주문 확정 팝업 |
| `src/features/kitchen/` | 확정된 주문의 개별 음료 조리 대기열, 상태 필터, 조리 시작·완료 처리 |
| `src/components/` | `StatusBadge`, `Elapsed`, `Summary` 등 공용 컴포넌트 및 shadcn/ui · ReUI |
| `src/hooks/use-pos.ts` | 상태 조회, Realtime 구독, 보완 폴링, 변경 요청 직렬화/잠금 |
| `src/lib/pos.ts` | 메뉴 상수, 주문/스냅샷 타입, 시간·메뉴명 포맷 함수 |
| `src/lib/draft.ts` | 확정 전 주문(고른 자리와 메뉴)의 순수 함수 |
| `src/lib/seats.ts` | 좌석 수, 합석 방지·자리 이동 규칙, 좌석 표기 (서버와 화면이 함께 사용) |
| `src/lib/validation.ts` | Zod 입력 검증 스키마 및 허용 상태 전이 규칙 |
| `src/lib/supabase/server.ts` | `server-only` DB 접근, `respond()` 공통 응답·오류 처리 |
| `supabase/migrations/` | DB 스키마, 제약, 부분 유일 인덱스, RLS, 트리거, `pos_state()` 통계 RPC |

### 실시간 동기화 및 데이터 무결성

- **DB 단일 진실 공급원**: `usePos()`는 Supabase Realtime(`public.pos_signal`)으로 갱신 신호만 수신하고, 실제 스냅샷은 `GET /api/state`(`Cache-Control: no-store`)로 다시 조회합니다.
- **응답 순서 보장 및 폴링**: 조회 요청을 Promise 큐로 직렬화해 느린 응답이 최신 상태를 덮어쓰지 않도록 합니다. Realtime 연결 중에는 15초, 연결 끊김 시에는 3초 간격으로 보완 폴링하며 `online`, `pageshow`, `visibilitychange` 이벤트 시 즉시 재조회합니다.
- **동시성 제어 및 충돌 방지**:
  - 조리 상태 변경(`POST /api/items/[id]/[action]`)에 `If-Match`(`updatedAt`)를 사용해 오래된 요청의 충돌(`409`)을 감지합니다.
  - 주문 확정(`POST /api/orders`, `{ seats, selections }`)은 이용 중인 자리나 다른 일행이 앉은 테이블이면 `409`이며 아무것도 저장하지 않습니다.
  - 클라이언트 변경 잠금(`lock`, `busy`)으로 중복 클릭을 차단하며, 확정 전 주문 초안은 백그라운드 스냅샷 갱신과 독립적으로 유지됩니다.
  - 고른 좌석은 `pos_orders.seats`에 저장하고, `pos_seats`의 기본 키로 한 좌석의 중복 배정을 막습니다. 확정(`confirmed_at`)·조리·퇴실 시각은 DB 트리거가 기록합니다.
  - 자리 이동(`POST /api/sessions/[id]/move`)은 `{ from, seats }`를 보내며, 현재 좌석이 `from`과 다르면 `409`입니다.
- **서버 토큰 인증**: `POS_SERVER_TOKEN`은 서버 전용(`server-only`)으로만 사용하며, SHA-256 해시를 `pos_private.server_keys`에 저장해 RLS와 `pos_state()` RPC에서 검증합니다.

---

## 클라우드 연결 (새 Supabase 프로젝트 설정)

스키마 마이그레이션은 시간순으로 적용합니다. 주문 확정 마이그레이션(`20261230044431_order_confirm.sql`)은 퇴실하지 않은 주문이 하나도 없어야 적용됩니다. 이전 앱과 새 DB는 호환되지 않으므로 영업하지 않는 시간에 서버 중지 → 마이그레이션 → 새 버전 실행 순서로 적용합니다.

1. Supabase SQL Editor에서 `supabase/migrations`의 SQL 파일을 시간순으로 실행합니다.
2. `.env.example`을 `.env.local`로 복사하고 `NEXT_PUBLIC_SUPABASE_URL`과 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`를 채웁니다.
3. 아래 명령을 한 번 실행해 `POS_SERVER_TOKEN`을 `.env.local`에 생성하고, 출력된 64자리 SHA-256 해시를 복사합니다.

```powershell
node -e "const c=require('node:crypto'),fs=require('node:fs');const t=c.randomBytes(32).toString('hex');const file='.env.local';const env=fs.readFileSync(file,'utf8');if(!/^POS_SERVER_TOKEN=\r?$/m.test(env))throw Error('Check token field');fs.writeFileSync(file,env.replace(/^POS_SERVER_TOKEN=/m,'POS_SERVER_TOKEN='+t));console.log(c.createHash('sha256').update(t).digest('hex'))"
```

4. Supabase SQL Editor에서 출력된 해시를 등록합니다.

```sql
insert into pos_private.server_keys(digest) values ('여기에_64자리_해시');
```

5. 서버를 실행한 뒤 `/api/health`에서 `{"ok":true}` 응답을 확인합니다. `POS_SERVER_TOKEN`은 브라우저에 노출하거나 Git에 커밋하지 마세요.

---

## 검증

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

개발과 시험에는 로컬 DB를 쓰지 않고 운영 Supabase Cloud DB를 그대로 사용합니다(2026-12-30 사용자 결정). 시험 주문은 주문 내역과 통계에 남으므로 꼭 필요한 만큼만 만들고 퇴실까지 처리합니다.

Playwright E2E 테스트(`npm run test:e2e`)는 Chrome으로 실제 주문 2건을 생성해 퇴실까지 처리합니다. **활성 주문이 하나도 없을 때만** 서버 주소를 지정해 실행하세요.

```powershell
$env:POS_E2E_URL = 'http://127.0.0.1:3000'
npm run test:e2e
```
