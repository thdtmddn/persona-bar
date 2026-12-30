import { useEffect, useRef, useState } from "react";
import { Plus, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { choose, emptyDraft, releaseSeats, startMenu, toggleSeat } from "@/lib/draft";
import { occupiedSeats, type Order, type Snapshot } from "@/lib/pos";
import { blockedSeats, placeLabel } from "@/lib/seats";
import type { Mutate } from "@/hooks/use-pos";
import { OrderForm } from "../orders/order-form";
import { Bar } from "./bar";
import { OrderList } from "./order-list";
import { Statistics } from "./statistics";
import { Confirm, History, OrderDetail } from "./order-dialog";

type Panel =
  | { kind: "form" }
  | { kind: "detail" | "depart"; id: number }
  | { kind: "history" };

type Move = { id: number; from: number[]; selected: number[] };

// 열었던 요소가 사라졌거나 비활성이면 주문 받기 버튼으로, 그것도 비활성이면 배치도의 첫 좌석으로 돌아간다.
function focusLater(id: string) {
  // 두 프레임 뒤: 갱신된 좌석·목록이 화면에 반영된 다음에 고른다.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const usable = (target: HTMLElement | null) => (target && !target.matches(":disabled") ? target : null);
    (usable(document.getElementById(id)) ?? usable(document.getElementById("new-order"))
      ?? document.querySelector<HTMLElement>(".stool-seat:not(:disabled)"))?.focus();
  }));
}

export function Counter({ state, mutate, busy, offline }: {
  state?: Snapshot; mutate: Mutate; busy: boolean; offline: boolean;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const opener = useRef("new-order");
  const current = panel && "id" in panel ? state?.active.find((order) => order.id === panel.id) : undefined;
  // 다른 화면의 처리로 주문이 사라졌거나, 확인 창을 쓸 수 없는 상태가 된 경우
  const stale = !!panel && "id" in panel && (!current || (panel.kind === "depart" && current.status !== "dining"));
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

  // 배치도가 보이는 동안 다른 일행이 차지한 자리를 고른 자리에서 뺀다. 메뉴 화면에서는 겹침만 알린다.
  if (state && panel?.kind !== "form") {
    const released = releaseSeats(draft, blockedSeats(occupiedSeats(state.active)));
    if (released !== draft) setDraft(released);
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
    if (stale && !busy) {
      const timer = setTimeout(close, 0);
      return () => clearTimeout(timer);
    }
  }, [stale, busy]);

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
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [state, busy, panel, move, saving]);

  function takeOrder() {
    setDraft(startMenu(draft));
    show({ kind: "form" }, "new-order");
  }

  function sent(order: Order) {
    setDraft(emptyDraft);
    setPanel(null);
    focusLater("new-order");
    toast.success("주문 #" + order.id + "번을 주방에 전달했습니다.");
  }

  if (panel?.kind === "form") {
    return <OrderForm draft={draft} active={state?.active ?? []} busy={busy} offline={offline} mutate={mutate}
      choose={(seat, patch) => setDraft((before) => choose(before, seat, patch))} done={sent} close={close} />;
  }

  async function depart() {
    if (!current || busy || offline) return;
    if (await mutate({ path: "sessions/" + current.id + "/depart" })) close();
  }

  function startMove() {
    if (!current) return;
    setDraft(emptyDraft);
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
  const pickedSeats = draft.picks.map((pick) => pick.seat);

  return (
    <>
      <div className="title-row">
        <h1>좌석 관리</h1>
        <div className="flex gap-2">
          <Button type="button" size="lg" variant="outline" id="history" disabled={!state || !!move}
            onClick={() => show({ kind: "history" }, "history")}>
            <ReceiptText />주문 내역
          </Button>
        </div>
      </div>
      <Statistics state={state} />
      <div className="counter-layout">
        <Bar state={state} open={openOrder} picked={pickedSeats}
          pick={(seat) => setDraft((before) => toggleSeat(before, seat))} move={move && moving ? {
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
          {(pickedSeats.length > 0 || draft.spare.length > 0) && (
            <div className="move-bar">
              <p role="status">
                {pickedSeats.length > 0 && <strong>{placeLabel({ seats: pickedSeats, tableNumber: null })}</strong>}
                {draft.spare.length > 0 && <span className="tabular-nums">옮길 메뉴 {draft.spare.length}잔</span>}
              </p>
              <Button type="button" variant="outline"
                onClick={() => { setDraft(emptyDraft); focusLater("new-order"); }}>선택 해제</Button>
            </div>
          )}
          <Button type="button" id="new-order" className="new-order-button"
            disabled={!state || !!move || !pickedSeats.length} onClick={takeOrder}>
            <Plus />주문 받기{pickedSeats.length > 0 && ` · ${pickedSeats.length}명`}
          </Button>
        </div>
      </div>

      <Dialog open={detail || panel?.kind === "history"}
        onOpenChange={(value) => { if (!value && !busy) close(); }}>
        <DialogContent finalFocus={false}
          className="max-h-[90dvh] overflow-y-auto sm:max-w-md" showCloseButton={!busy}>
          {panel?.kind === "history" && state && <History history={state.history} />}
          {detail && (
            <OrderDetail order={current} busy={busy} offline={offline} move={startMove}
              depart={() => setPanel({ kind: "depart", id: current.id })} />
          )}
        </DialogContent>
      </Dialog>

      <Confirm open={panel?.kind === "depart" && !stale}
        title={current ? `주문 #${current.id} 퇴실 처리할까요?` : ""}
        description={current ? `일행의 자리(${placeLabel(current)})가 모두 비워집니다.` : ""}
        action="퇴실 처리" busy={busy} disabled={offline} confirm={depart} close={close} />
    </>
  );
}
