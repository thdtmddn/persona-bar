import { useEffect, useRef, useState } from "react";
import { Plus, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { maxGuests, occupiedSeats, type Order, type Snapshot } from "@/lib/pos";
import { blockedSeats, placeLabel } from "@/lib/seats";
import type { Mutate } from "@/hooks/use-pos";
import { OrderForm, type OrderFormData } from "../orders/order-form";
import { GuestCount } from "../orders/guest-count";
import { Bar } from "./bar";
import { OrderList } from "./order-list";
import { Statistics } from "./statistics";
import { Confirm, History, OrderDetail, Receipt, splitTitle } from "./order-dialog";

type Panel =
  | { kind: "guests" }
  | { kind: "form"; data: OrderFormData }
  | { kind: "detail" | "depart" | "cancel"; id: number }
  | { kind: "split"; id: number; seats: number[] }
  | { kind: "receipt"; order: Order }
  | { kind: "history" };

type Move = { id: number; from: number[]; selected: number[] };

// 열었던 요소가 사라졌거나 비활성이면 새 주문 버튼으로 돌아간다.
function focusLater(id: string) {
  // 두 프레임 뒤: 갱신된 좌석·목록이 화면에 반영된 다음에 고른다.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const target = document.getElementById(id);
    (target && !target.matches(":disabled") ? target : document.getElementById("new-order"))?.focus();
  }));
}

export function Counter({ state, mutate, busy, offline }: {
  state?: Snapshot; mutate: Mutate; busy: boolean; offline: boolean;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  const [count, setCount] = useState(2);
  const [paying, setPaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const nextButton = useRef<HTMLButtonElement>(null);
  const opener = useRef("new-order");
  const current = panel && "id" in panel ? state?.active.find((order) => order.id === panel.id) : undefined;
  // 다른 화면의 처리로 주문이 사라졌거나, 확인 창을 쓸 수 없는 상태가 된 경우
  const stale = !!panel && "id" in panel && (!current
    || ((panel.kind === "split" || panel.kind === "cancel") && current.status !== "pending")
    || (panel.kind === "depart" && current.status !== "dining"));
  const moving = move ? state?.active.find((order) => order.id === move.id) : undefined;

  // 이동 중 화면이 갱신되면 렌더 중에 선택을 맞춘다.
  if (move && state) {
    if (!moving) {
      setMove(null);
    } else if (moving.seats.join() !== move.from.join()) {
      setMove({ id: move.id, from: moving.seats, selected: moving.seats });
    } else {
      const taken = blockedSeats(occupiedSeats(state.active.filter((order) => order.id !== move.id)));
      const selected = move.selected.filter((seat) => !taken.has(seat));
      if (selected.length !== move.selected.length) setMove({ ...move, selected });
    }
  }

  function show(next: Panel, elementId: string) {
    opener.current = elementId;
    setPanel(next);
  }
  const openOrder = (id: number, elementId: string) => show({ kind: "detail", id }, elementId);

  function close() {
    setPanel(null);
    focusLater(opener.current);
  }

  function endMove() {
    setMove(null);
    focusLater(opener.current);
  }

  useEffect(() => {
    if (stale && !busy && !paying) {
      const timer = setTimeout(close, 0);
      return () => clearTimeout(timer);
    }
  }, [stale, busy, paying]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (move) {
        if (event.key === "Escape" && !saving) endMove();
        return;
      }
      if (!state || busy || event.altKey || event.metaKey || event.ctrlKey) return;
      const typing = event.target instanceof HTMLElement
        && (event.target.isContentEditable || event.target.matches("input, textarea, select"));
      if (!panel && !typing && event.code === "KeyN") {
        event.preventDefault();
        document.getElementById("new-order")?.click();
      }
      if (panel?.kind === "guests" && !typing && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault();
        const delta = event.key === "ArrowUp" ? 1 : -1;
        setCount((value) => Math.min(maxGuests, Math.max(1, value + delta)));
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [state, busy, panel, move, saving]);

  if (panel?.kind === "form") {
    return <OrderForm {...panel.data} busy={busy} offline={offline} mutate={mutate} close={close}
      done={(order) => setPanel({ kind: "detail", id: order.id })} />;
  }

  async function pay(seats?: number[]) {
    if (!current || paying || busy || offline) return;
    const id = current.id;
    setPaying(true);
    setPanel({ kind: "detail", id });
    try {
      const result = await mutate({
        path: "orders/" + id + "/pay", version: current.updatedAt, body: seats && { seats },
      });
      if (result?.proposal) setPanel({ kind: "split", id, seats: result.proposal });
      else if (result?.order) setPanel({ kind: "receipt", order: result.order });
    } finally {
      setPaying(false);
    }
  }

  async function cancelOrder() {
    if (!current || busy || offline) return;
    if (await mutate({ path: "orders/" + current.id + "/cancel", version: current.updatedAt })) close();
  }

  async function depart() {
    if (!current?.sessionId || busy || offline) return;
    if (await mutate({ path: "sessions/" + current.sessionId + "/depart" })) close();
  }

  function startMove() {
    if (!current) return;
    setPanel(null);
    setMove({ id: current.id, from: current.seats, selected: current.seats });
    focusLater("seat-" + Math.min(...current.seats));
  }

  async function saveMove() {
    if (!move || saving || busy || offline) return;
    setSaving(true);
    try {
      const body = { from: move.from, seats: move.selected };
      if (await mutate({ path: "sessions/" + move.id + "/move", body })) endMove();
    } finally {
      setSaving(false);
    }
  }

  const detail = panel?.kind === "detail" && !!current;

  return (
    <>
      <div className="title-row">
        <h1>좌석 관리</h1>
        <div className="flex gap-2">
          <Button type="button" size="lg" variant="outline" id="history" disabled={!state || !!move}
            onClick={() => show({ kind: "history" }, "history")}>
            <ReceiptText />결제 내역
          </Button>
        </div>
      </div>
      <Statistics state={state} />
      <div className="counter-layout">
        <Bar state={state} open={openOrder} move={move && moving ? {
          order: moving,
          selected: move.selected,
          saving,
          disabled: busy || offline,
          toggle: (seat) => setMove({
            ...move,
            selected: move.selected.includes(seat)
              ? move.selected.filter((value) => value !== seat) : [...move.selected, seat],
          }),
          save: saveMove,
          cancel: endMove,
        } : undefined} />
        <div className="side-column">
          <OrderList state={state} disabled={!!move} open={openOrder}
            depart={(id, elementId) => show({ kind: "depart", id }, elementId)} />
          <Button type="button" id="new-order" className="new-order-button" disabled={!state || !!move}
            onClick={() => { setCount(2); show({ kind: "guests" }, "new-order"); }}>
            <Plus />새 주문
          </Button>
        </div>
      </div>

      <Dialog open={detail || panel?.kind === "guests" || panel?.kind === "history" || panel?.kind === "receipt"}
        onOpenChange={(value) => { if (!value && !busy && !paying) close(); }}>
        <DialogContent initialFocus={panel?.kind === "guests" ? nextButton : undefined} finalFocus={false}
          className="max-h-[90dvh] overflow-y-auto sm:max-w-md" showCloseButton={!busy && !paying}>
          {panel?.kind === "history" && state && <History history={state.history} />}
          {panel?.kind === "guests" && (
            <>
              <DialogHeader>
                <DialogTitle>새 주문 · 몇 분이 오셨나요?</DialogTitle>
                <DialogDescription>1명부터 {maxGuests}명까지 선택할 수 있습니다.</DialogDescription>
              </DialogHeader>
              <div className="flex justify-center py-4"><GuestCount count={count} change={setCount} /></div>
              <DialogFooter>
                <Button type="button" size="lg" className="w-full" ref={nextButton}
                  onClick={() => setPanel({ kind: "form", data: { count } })}>다음</Button>
              </DialogFooter>
            </>
          )}
          {detail && (
            <OrderDetail order={current} active={state!.active} busy={busy} offline={offline} paying={paying}
              pay={() => pay()}
              edit={() => setPanel({ kind: "form", data: { count: current.guestCount, original: current } })}
              cancel={() => setPanel({ kind: "cancel", id: current.id })}
              move={startMove}
              depart={() => setPanel({ kind: "depart", id: current.id })} />
          )}
          {panel?.kind === "receipt" && <Receipt order={panel.order} close={close} />}
        </DialogContent>
      </Dialog>

      <Confirm open={panel?.kind === "depart" && !stale}
        title={current ? `주문 #${current.id} 퇴실 처리할까요?` : ""}
        description={current ? `일행의 자리(${placeLabel(current)})가 모두 비워집니다.` : ""}
        action="퇴실 처리" busy={busy} disabled={offline} confirm={depart} close={close} />
      <Confirm open={panel?.kind === "cancel" && !stale}
        title={current ? `#${current.id} 주문을 취소할까요?` : ""}
        description="취소한 주문은 되돌릴 수 없습니다." dismiss="돌아가기"
        action="취소 처리" busy={busy} disabled={offline} confirm={cancelOrder}
        close={() => current && setPanel({ kind: "detail", id: current.id })} />
      <Confirm open={panel?.kind === "split" && !stale}
        title={panel?.kind === "split" ? splitTitle(panel.seats) : ""}
        description="손님에게 확인하고 돈을 받은 뒤 결제해 주세요. 취소하면 결제 대기로 남습니다."
        action="나눠 앉기로 결제" busy={busy} disabled={offline}
        confirm={() => panel?.kind === "split" && pay(panel.seats)}
        close={() => current && setPanel({ kind: "detail", id: current.id })} />
    </>
  );
}
