import { useState } from "react";
import { Check, ChefHat, DoorOpen, Keyboard, Martini } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { LoadingButton } from "@/components/ui/loading-button";
import { Skeleton } from "@/components/ui/skeleton";
import { pad, statusNames, type ActiveOrder, type Snapshot } from "@/lib/pos";
import { barSeatCount, blockedSeats, seatName, seatNumbers, tableCount, tableOf, tableSeats } from "@/lib/seats";

export type SeatMove = {
  order: ActiveOrder;
  selected: number[];
  saving: boolean;
  disabled: boolean;
  toggle: (seat: number) => void;
  save: () => void;
  cancel: () => void;
};

// 왼쪽 위→아래 1~4, 앞줄 왼→오 5~8, 오른쪽 아래→위 9~12. 모서리 칸은 비운다.
function place(seat: number) {
  if (seat <= 4) return { gridColumn: 1, gridRow: seat };
  if (seat <= 8) return { gridColumn: seat - 3, gridRow: 5 };
  return { gridColumn: 6, gridRow: 13 - seat };
}

const barSeats = seatNumbers.slice(0, barSeatCount);
// T1·T2는 바 오른쪽에 가로로, T3·T4는 바 아래에 세로로 놓는다.
const sideTables = [1, 2];
const frontTables = Array.from({ length: tableCount - sideTables.length }, (_, index) => index + 3);

// 다음 번호 좌석이 놓인 방향. 4→5, 8→9는 모서리를 대각선으로 건넌다.
function towardNext(seat: number) {
  const table = tableOf(seat);
  if (table) return sideTables.includes(table) ? "right" : "down";
  if (seat === 4) return "down-right";
  if (seat === 8) return "up-right";
  return seat < 4 ? "down" : seat < 8 ? "right" : "up";
}
// 대각선 연결은 앞 번호 좌석에서만 그리므로 반대 방향이 없다.
const opposite: Record<string, string> = { down: "up", right: "left", up: "down" };

function joins(seat: number, linked: (a: number, b: number) => boolean) {
  return [
    linked(seat, seat + 1) && towardNext(seat),
    linked(seat - 1, seat) && opposite[towardNext(seat - 1)],
  ].filter(Boolean).join(" ");
}

export function Bar({ state, move, open, picked, pick }: {
  state?: Snapshot; move?: SeatMove; open: (orderId: number, elementId: string) => void;
  picked: number[]; pick: (seat: number) => void;
}) {
  const [highlight, setHighlight] = useState<number>();
  const orderAt = (seat: number) => state?.active.find((order) => order.seats.includes(seat));
  // 이동 중인 일행은 저장된 좌석 대신 고른 좌석을 묶음으로 보여준다.
  const partyAt = (seat: number) => {
    if (move?.selected.includes(seat)) return move.order;
    const order = orderAt(seat);
    return order?.id === move?.order.id ? undefined : order;
  };
  // 다른 일행이 앉은 테이블의 남은 자리는 쓸 수 없다.
  const blocked = blockedSeats(
    (state?.active ?? []).filter((order) => order.id !== move?.order.id).flatMap((order) => order.seats),
  );
  // 12번과 13번, 서로 다른 테이블의 자리는 이어 그리지 않는다.
  const linked = (a: number, b: number) => {
    if (a === barSeatCount || tableOf(a) !== tableOf(b)) return false;
    const party = partyAt(a);
    return !!party && party.id === partyAt(b)?.id;
  };

  function stool(seat: number) {
    const table = tableOf(seat);
    const party = partyAt(seat);
    const owner = orderAt(seat);
    const movable = !!move && !blocked.has(seat);
    const status = party?.status ?? "empty";
    const shared = !owner && blocked.has(seat);
    // 자리 이동 중이 아니면 빈자리를 눌러 주문받을 자리를 고른다.
    const pickable = !move && !!state && !owner && !shared;
    const selected = movable ? move.selected.includes(seat) : pickable && picked.includes(seat);
    const name = table ? seatName(seat) + " 자리 " + (tableSeats(table).indexOf(seat) + 1) : "좌석 " + seat;
    const label = !state ? "불러오는 중"
      : movable || pickable ? (selected ? "선택됨" : "선택 가능")
        : owner ? statusNames[owner.status] + ", 주문 #" + owner.id : shared ? "합석 불가" : statusNames.empty;
    return (
      <div key={seat} className="stool" style={table ? undefined : place(seat)} data-state={status}
        data-party={party ? "" : undefined} data-join={joins(seat, linked)}
        data-move={selected ? "selected" : move ? (movable ? "open" : "locked") : undefined}
        data-highlight={!move && party && party.id === highlight ? "" : undefined}>
        <button type="button" id={"seat-" + seat} className="stool-seat"
          aria-label={name + ", " + label}
          aria-pressed={movable || pickable ? selected : undefined}
          disabled={!state || (move ? !movable || move.saving : !owner && !pickable)}
          onClick={() => {
            if (move) move.toggle(seat);
            else if (owner) open(owner.id, "seat-" + seat);
            else pick(seat);
          }}
          onPointerEnter={() => setHighlight(owner?.id)} onPointerLeave={() => setHighlight(undefined)}
          onFocus={() => setHighlight(owner?.id)} onBlur={() => setHighlight(undefined)}>
          {!table && <b>{pad(seat)}</b>}
          {!state ? <Skeleton className="h-3 w-4/5" /> : movable || selected ? (
            <span className="stool-status">
              {selected && <Check aria-hidden size={13} />}{selected ? "선택됨" : "선택 가능"}
            </span>
          ) : (
            <span className="stool-status">
              {owner && <i className="status-dot" />}{shared ? "합석 불가" : statusNames[status]}
            </span>
          )}
          {!movable && owner && <span className="stool-order">#{owner.id}</span>}
        </button>
      </div>
    );
  }

  const tableCard = (table: number) => (
    <div key={table} className="bar-table" role="group" aria-label={"테이블 T" + table}
      data-layout={sideTables.includes(table) ? "side" : "front"}>
      <b aria-hidden>T{table}</b>
      <div className="table-seats">{tableSeats(table).map((seat) => stool(seat))}</div>
    </div>
  );

  return (
    <Card className="bar-card">
      <CardHeader>
        <div className="panel-heading">
          <h2><Martini />바 배치도</h2>
          <span className="shortcut"><Keyboard size={16} /><kbd>N</kbd> 주문 받기</span>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {move && (
          <div className="move-bar">
            <p role="status">
              <strong>주문 #{move.order.id} 자리 이동</strong>
              <span className="tabular-nums">좌석 {move.selected.length}/{move.order.guestCount} 선택</span>
            </p>
            <Button type="button" variant="outline" disabled={move.saving} onClick={move.cancel}>이동 취소</Button>
            <LoadingButton type="button" loading={move.saving} loadingLabel="자리 저장 중" onClick={move.save}
              disabled={move.disabled || move.selected.length !== move.order.guestCount
                || move.selected.every((seat) => move.order.seats.includes(seat))}>
              이동 저장
            </LoadingButton>
          </div>
        )}
        <section className="blueprint" aria-label="바와 테이블 배치도">
          <div className="floor">
            <div className="bar">
              {barSeats.map((seat) => stool(seat))}
              <div className="bar-counter">
                <div className="bar-kitchen">
                  <span className="entrance"><DoorOpen aria-hidden />직원 출입구</span>
                  <span className="kitchen-name"><ChefHat aria-hidden />조리 공간</span>
                </div>
              </div>
            </div>
            <div className="side-tables">{sideTables.map(tableCard)}</div>
            <div className="front-tables">{frontTables.map(tableCard)}</div>
          </div>
        </section>
        <div className="legend">
          {Object.entries(statusNames).map(([id, label]) => (
            <span key={id}><i className="status-dot" data-state={id} />{label}</span>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
