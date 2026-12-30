> 이 프로젝트는 [dongari-noodle](https://github.com/thdtmddn/dongari-noodle)에서 분기되었습니다.

# Persona Bar POS

동아리 음료 바(**Persona Bar**)의 현장 주문 접수, 결제 확인, 주방(제조) 대기열, 좌석 배정 및 퇴실을 실시간으로 관리하기 위해 만든 웹 POS 애플리케이션입니다.

카운터(`/`)와 주방(`/kitchen`)이 하나의 Supabase Cloud PostgreSQL 데이터베이스를 공유하며, 여러 기기(PC·태블릿)에서 주문과 조리 상태를 실시간으로 동기화합니다.

> 현재 버전은 직원이 현장에서 결제를 확인하면 **결제 사실과 시각만 기록**하는 경량 POS입니다. 가격 계산, PG·카드 결제 연동, 로그인 인증 기능은 포함되어 있지 않으므로 운영 기기만 접근할 수 있는 신뢰된 네트워크에서 사용하세요.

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

- **좌석 / 인원**: ㄷ자 바의 1인석 `1~12`번과 바에서 떨어진 2인 테이블 `T1~T4`(총 20석), 주문당 인원 `1~12`명. 좌석은 고르지 않고 결제할 때 일행이 붙어 앉도록 자동 배정합니다. 번호가 이어지면 옆자리이며 12번과 1번은 옆자리가 아닙니다. 바에 붙은 자리가 없으면 테이블을 배정하고, 한 테이블에는 한 일행만 앉습니다.
- **음료 (고객당 1개 필수 선택)**:
  - 오렌지 + 자몽 + 레몬즙 (`orange-grapefruit-lemon`)
  - 오렌지 + 홍차 + 레몬즙 (`orange-tea-lemon`)
  - 자몽 + 레몬즙 (`grapefruit-lemon`)
  - 오렌지 + 레몬즙 (`orange-lemon`)
- **추가 옵션**: `레몬슬라이스` 넣기 / 없음 토글 (`lemon-slice` / `none`)
- **주문 상태 흐름**:
  `결제 대기(pending)` → `조리 대기(awaiting_cook)` → `조리 중(cooking)` → `식사 중(dining)` → `퇴실(departed)`
  결제 전에는 `결제 대기(pending)` → `주문 취소(cancelled)`도 가능합니다.

---

## 실행 및 사용 방법

### 1. 설치 및 개발 서버 실행

```powershell
npm ci
npm run dev
```

> Windows PowerShell 실행 정책으로 `npm.ps1`이 차단된 환경에서는 `npm.cmd`를 사용하세요.

### 2. 카운터 (`/`)

- **새 주문** 버튼 또는 키보드 `N`으로 주문을 시작합니다. 좌석은 고르지 않습니다.
- 인원(`1~12`명)을 입력(`↑` / `↓` 키 조절 가능)하고 고객별 음료와 레몬슬라이스 옵션을 선택합니다.
- `Ctrl+Enter`로 주문을 전송하고, `Esc`로 창을 닫거나 바 배치도로 돌아갑니다.
- **결제 대기** 상태에서는 인원과 메뉴를 수정하거나 주문을 취소할 수 있고, 예상 좌석이 표시됩니다.
- **결제 완료**를 누르면 결제 시각이 기록되고 메뉴별(잔별) 조리 티켓이 생성되어 주방에 전달됩니다. 이때 좌석이 배정됩니다.
  - 붙은 자리가 없으면 나눠 앉을 좌석을 보여 주며, 직원이 확인해야 결제됩니다.
  - 빈자리가 인원보다 적으면 결제할 수 없고 주문은 결제 대기로 남습니다.
- 결제 후 퇴실 전에는 주문 상세의 **자리 이동**으로 좌석을 바꿀 수 있습니다.
- 모든 음료가 완료되어 **식사 중** 상태가 되면 점유 경과 시간이 흐르기 시작하며, **퇴실 처리** 시 일행의 좌석이 모두 비워집니다.
- 상단 대시보드에서 이용 중인 좌석 수, 구간별 평균 시간(`조리 대기 → 완료`, `조리 시작 → 완료`, `조리 대기 → 퇴실`), 최근 결제 내역(최대 30건)을 확인할 수 있습니다.

### 3. 주방 (`/kitchen`)

- 결제 완료된 주문의 개별 음료 티켓을 좌석 번호와 함께 **결제 시각 · 주문 · 항목 순번** 오름차순으로 표시합니다. (`전체`, `조리 대기`, `조리 중` 탭 필터 제공)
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
| `src/features/counter/` | 바 배치도, 주문 현황 목록, 통계 카드, 주문 상세, 결제·퇴실·결제 내역 팝업, 키보드 단축키 |
| `src/features/orders/` | 인원 입력(`NumberField`)과 고객별 음료·옵션 선택 폼 |
| `src/features/kitchen/` | 결제된 주문의 개별 음료 조리 대기열, 상태 필터, 조리 시작·완료 처리 |
| `src/components/` | `StatusBadge`, `Elapsed`, `Summary` 등 공용 컴포넌트 및 shadcn/ui · ReUI |
| `src/hooks/use-pos.ts` | 상태 조회, Realtime 구독, 보완 폴링, 변경 요청 직렬화/잠금 |
| `src/lib/pos.ts` | 메뉴·인원 상수, 주문/스냅샷 타입, 시간·메뉴명 포맷 함수 |
| `src/lib/seats.ts` | 좌석 수, 자동 배정·자리 이동 규칙, 좌석 표기 (서버와 화면이 함께 사용) |
| `src/lib/validation.ts` | Zod 입력 검증 스키마 및 허용 상태 전이 규칙 |
| `src/lib/supabase/server.ts` | `server-only` DB 접근, `respond()` 공통 응답·오류 처리 |
| `supabase/migrations/` | DB 스키마, 제약, 부분 유일 인덱스, RLS, 트리거, `pos_state()` 통계 RPC |

### 실시간 동기화 및 데이터 무결성

- **DB 단일 진실 공급원**: `usePos()`는 Supabase Realtime(`public.pos_signal`)으로 갱신 신호만 수신하고, 실제 스냅샷은 `GET /api/state`(`Cache-Control: no-store`)로 다시 조회합니다.
- **응답 순서 보장 및 폴링**: 조회 요청을 Promise 큐로 직렬화해 느린 응답이 최신 상태를 덮어쓰지 않도록 합니다. Realtime 연결 중에는 15초, 연결 끊김 시에는 3초 간격으로 보완 폴링하며 `online`, `pageshow`, `visibilitychange` 이벤트 시 즉시 재조회합니다.
- **동시성 제어 및 충돌 방지**:
  - 주문 수정(`PATCH /api/orders/[id]`), 결제(`POST /api/orders/[id]/pay`), 취소(`POST /api/orders/[id]/cancel`), 조리 상태 변경(`POST /api/items/[id]/[action]`)에 `If-Match`(`updatedAt`)를 사용해 오래된 요청의 충돌(`409`)을 감지합니다.
  - 클라이언트 변경 잠금(`lock`, `busy`)으로 중복 클릭을 차단하며, 작성 중인 주문 초안은 백그라운드 스냅샷 갱신과 독립적으로 유지됩니다.
  - 배정된 좌석은 `pos_orders.seats`에 저장하고, `pos_seats`의 기본 키로 한 좌석의 중복 배정을 막습니다. 결제·조리·취소·퇴실 시각은 DB 트리거가 기록합니다.
  - 자리 이동(`POST /api/sessions/[id]/move`)은 `{ from, seats }`를 보내며, 현재 좌석이 `from`과 다르면 `409`입니다.
- **서버 토큰 인증**: `POS_SERVER_TOKEN`은 서버 전용(`server-only`)으로만 사용하며, SHA-256 해시를 `pos_private.server_keys`에 저장해 RLS와 `pos_state()` RPC에서 검증합니다.

---

## 클라우드 연결 (새 Supabase 프로젝트 설정)

현재 연결된 DB에는 테이블 마이그레이션(`20261230035523_bar_tables.sql`)까지 적용되어 있습니다. 좌석 마이그레이션(`20261230002828_bar_seats.sql`)은 활성 주문이 하나도 없어야 적용되며, 이전 앱은 새 스키마에서 주문을 만들 수 없으므로 영업하지 않는 시간에 새 앱 배포와 함께 적용합니다. 새 Supabase 프로젝트를 연결하려면 다음 순서로 설정합니다.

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

Playwright E2E 테스트(`npm run test:e2e`)는 Chrome으로 실제 주문을 생성하고 결제 기록 2건을 남깁니다. 반드시 **활성 주문이 없는 별도 테스트용 DB**에 연결된 서버 주소를 지정해 실행하세요.

```powershell
$env:POS_E2E_URL = 'http://127.0.0.1:3000'
npm run test:e2e
```
