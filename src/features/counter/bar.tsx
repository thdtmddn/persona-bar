import { useState } from "react";
import { Check, ChefHat, DoorOpen, Keyboard, Martini } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { LoadingButton } from "@/components/ui/loading-button";
import { Skeleton } from "@/components/ui/skeleton";
import { pad, statusNames, type ActiveOrder, type Snapshot } from "@/lib/pos";
import { seatNumbers } from "@/lib/seats";

export type SeatMove = {
  order: ActiveOrder;
  selected: number[];
  saving: boolean;
  disabled: boolean;
  toggle: (seat: number) => void;
  save: () => void;
  cancel: () => void;
};

// 왼쪽 위→아래 1~3, 앞줄 왼→오 4~9, 오른쪽 아래→위 10~12
function place(seat: number) {
  if (seat <= 3) return { gridColumn: 1, gridRow: seat };
  if (seat <= 9) return { gridColumn: seat - 3, gridRow: 4 };
  return { gridColumn: 6, gridRow: 13 - seat };
}

// 다음 번호 좌석이 놓인 방향
const towardNext = (seat: number) => (seat <= 3 ? "down" : seat <= 8 ? "right" : "up");
const opposite = { down: "up", right: "left", up: "down" };

function joins(seat: number, linked: (a: number, b: number) => boolean) {
  return [
    linked(seat, seat + 1) && towardNext(seat),
    linked(seat - 1, seat) && opposite[towardNext(seat - 1)],
  ].filter(Boolean).join(" ");
}

export function Bar({ state, move, open }: {
  state?: Snapshot; move?: SeatMove; open: (orderId: number, elementId: string) => void;
}) {
  const [highlight, setHighlight] = useState<number>();
  const orderAt = (seat: number) => state?.active.find((order) => order.seats.includes(seat));
  // 이동 중인 일행은 저장된 좌석 대신 고른 좌석을 묶음으로 보여준다.
  const partyAt = (seat: number) => {
    if (move?.selected.includes(seat)) return move.order;
    const order = orderAt(seat);
    return order?.id === move?.order.id ? undefined : order;
  };
  const linked = (a: number, b: number) => {
    const party = partyAt(a);
    return !!party && party.id === partyAt(b)?.id;
  };

  return (
    <Card className="bar-card">
      <CardHeader>
        <div className="panel-heading">
          <h2><Martini />바 배치도</h2>
          <span className="shortcut"><Keyboard size={16} /><kbd>N</kbd> 새 주문</span>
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
        <section className="blueprint" aria-label="바 좌석 배치도">
          <div className="bar">
            {seatNumbers.map((seat) => {
              const party = partyAt(seat);
              const owner = orderAt(seat);
              const movable = !!move && (!owner || owner.id === move.order.id);
              const selected = movable && move.selected.includes(seat);
              const status = party?.status ?? "empty";
              const label = !state ? "불러오는 중"
                : movable ? (selected ? "선택됨" : "선택 가능")
                  : owner ? statusNames[owner.status] + ", 주문 #" + owner.id : statusNames.empty;
              return (
                <div key={seat} className="stool" style={place(seat)} data-state={status}
                  data-party={party ? "" : undefined} data-join={joins(seat, linked)}
                  data-move={move ? (selected ? "selected" : movable ? "open" : "locked") : undefined}
                  data-highlight={!move && party && party.id === highlight ? "" : undefined}>
                  <button type="button" id={"seat-" + seat} className="stool-seat"
                    aria-label={"좌석 " + seat + ", " + label}
                    aria-pressed={movable ? selected : undefined}
                    disabled={!state || (move ? !movable || move.saving : !owner)}
                    onClick={() => {
                      if (move) move.toggle(seat);
                      else if (owner) open(owner.id, "seat-" + seat);
                    }}
                    onPointerEnter={() => setHighlight(owner?.id)} onPointerLeave={() => setHighlight(undefined)}
                    onFocus={() => setHighlight(owner?.id)} onBlur={() => setHighlight(undefined)}>
                    <b>{pad(seat)}</b>
                    {!state ? <Skeleton className="h-3 w-4/5" /> : movable ? (
                      <span className="stool-status">
                        {selected && <Check aria-hidden size={13} />}{selected ? "선택됨" : "선택 가능"}
                      </span>
                    ) : (
                      <span className="stool-status">
                        {owner && <i className="status-dot" />}{statusNames[status]}
                      </span>
                    )}
                    {!movable && owner && <span className="stool-order">#{owner.id}</span>}
                  </button>
                </div>
              );
            })}
            <div className="bar-counter">
              <div className="bar-kitchen">
                <span className="entrance"><DoorOpen aria-hidden />직원 출입구</span>
                <span className="kitchen-name"><ChefHat aria-hidden />조리 공간</span>
              </div>
            </div>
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
