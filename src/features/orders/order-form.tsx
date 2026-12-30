import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, CupSoda, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { LoadingButton } from "@/components/ui/loading-button";
import { Card, CardContent } from "@/components/ui/card";
import { Summary } from "@/components/order-info";
import type { OrderDraft } from "@/lib/draft";
import { menu, seatHolder, type ActiveOrder, type Draft, type Order, type Selection } from "@/lib/pos";
import { guestSeatName, placeLabel } from "@/lib/seats";
import type { Mutate } from "@/hooks/use-pos";

type FormProps = {
  draft: OrderDraft;
  active: ActiveOrder[];
  busy: boolean;
  offline: boolean;
  mutate: Mutate;
  choose: (seat: number, patch: Partial<Draft>) => void;
  done: (order: Order) => void;
  close: () => void;
};

export function OrderForm({ draft, active, busy, offline, mutate, choose, done, close }: FormProps) {
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  // 화면이 다시 그려지기 전의 연속 클릭도 막는다.
  const sending = useRef(false);

  const guests = draft.picks.map((pick) => ({
    seat: pick.seat,
    choice: pick.choice ?? { ramen: "", topping: "none" } satisfies Draft,
    holder: seatHolder(active, pick.seat),
  }));
  const seats = guests.map((guest) => guest.seat);
  const selections: Selection[] = guests.flatMap(({ choice }) =>
    choice.ramen ? [{ ramen: choice.ramen, topping: choice.topping }] : []);
  // 저장 중에는 갱신된 상태에 내 주문이 먼저 나타날 수 있으므로 겹침을 판단하지 않는다.
  const conflict = !submitting && guests.some((guest) => guest.holder);

  if (confirming && conflict) setConfirming(false);

  function review() {
    if (busy || offline || submitting || confirming || conflict) return;
    const missing = guests.findIndex((guest) => !guest.choice.ramen);
    if (missing !== -1) {
      toast.error("모든 고객의 음료를 선택해 주세요.");
      document.getElementById("ramen-" + missing)?.focus();
      return;
    }
    setConfirming(true);
  }

  async function submit() {
    if (sending.current || busy || offline || conflict) return;
    sending.current = true;
    setSubmitting(true);
    const result = await mutate({ path: "orders", body: { seats, selections } });
    sending.current = false;
    setSubmitting(false);
    if (result?.order) done(result.order);
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.ctrlKey && event.key === "Enter") {
        // 팝업의 버튼에 포커스가 있어도 눌리지 않게 한다.
        event.preventDefault();
        if (!confirming && !event.repeat) form.current?.requestSubmit();
        return;
      }
      // 팝업이 처리한 Esc는 defaultPrevented다.
      if (event.key === "Escape" && !event.defaultPrevented && !confirming && !busy && !submitting) close();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [busy, submitting, confirming, close]);

  return (
    <form className="order-form" ref={form} onSubmit={(event) => { event.preventDefault(); review(); }}>
      <fieldset disabled={busy || submitting} className="flex min-w-0 flex-col gap-5">
        <Button type="button" className="min-h-11 self-start" variant="ghost" onClick={close}>
          <ArrowLeft />좌석 배치로
        </Button>
        <div className="title-row">
          <div>
            <h1>주문 받기</h1>
            <p className="mt-2 text-muted-foreground">{selections.length} / {guests.length}명 선택 완료</p>
          </div>
        </div>
        {guests.map(({ seat, choice, holder }, index) => {
          const name = guestSeatName(seat);
          const hasLemonSlice = choice.topping === "lemon-slice";
          return (
            <Card key={seat}>
              <CardContent className="person">
                {holder && !submitting && (
                  <p role="alert" className="col-span-full !mb-0 text-destructive">
                    주문 #{holder.orderId}{holder.shared ? "번과 합석할 수 없는 자리입니다." : "번이 이용 중인 자리입니다."}
                  </p>
                )}
                <h2>{name}</h2>
                <div role="group" aria-label={name + " 음료"}>
                  <p>음료 <span className="text-primary">필수</span></p>
                  <div className="choices drink-choices">
                    {menu.ramen.map((item, i) => (
                      <Button key={item.id} type="button" size="lg" id={i === 0 ? "ramen-" + index : undefined}
                        aria-pressed={choice.ramen === item.id} variant={choice.ramen === item.id ? "default" : "outline"}
                        onClick={() => choose(seat, { ramen: item.id })}>
                        <CupSoda />{item.name}
                      </Button>
                    ))}
                  </div>
                </div>
                <div role="group" aria-label={name + " 레몬슬라이스"}>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="!mb-0">옵션 · 레몬슬라이스</p>
                    <span className={hasLemonSlice ? "text-xs font-semibold text-primary" : "text-xs font-medium text-muted-foreground"}>
                      {hasLemonSlice ? "선택됨" : "미선택"}
                    </span>
                  </div>
                  <div className="choices option-choices">
                    <Button
                      type="button"
                      size="lg"
                      variant={hasLemonSlice ? "default" : "outline"}
                      aria-pressed={hasLemonSlice}
                      onClick={() => choose(seat, { topping: hasLemonSlice ? "none" : "lemon-slice" })}
                    >
                      {hasLemonSlice ? <Check /> : <Plus className="text-muted-foreground" />}넣기
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
        <div className="form-footer flex-wrap gap-3">
          {conflict ? (
            <p className="text-sm font-semibold text-destructive">
              겹친 자리가 있습니다. 좌석 배치에서 자리를 다시 골라 주세요.
            </p>
          ) : <span className="shortcut">Esc 돌아가기 · Ctrl + Enter 확정 창 열기</span>}
          <Button type="submit" size="lg" className="ml-auto min-h-11 min-w-40" disabled={busy || offline || conflict}>
            <Send />{offline && !submitting ? "연결 대기 중" : "주문 확정"}
          </Button>
        </div>
      </fieldset>

      {/* 되돌릴 수 없으므로 처음 포커스는 돌아가기에 둔다. */}
      <AlertDialog open={confirming} onOpenChange={(value) => { if (!value && !submitting) setConfirming(false); }}>
        <AlertDialogContent initialFocus={back}
          className="flex max-h-[90dvh] flex-col data-[size=default]:sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>주문을 확정하겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              확정하면 바로 주방에 전달되며, 수정하거나 취소할 수 없습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="min-h-0 overflow-y-auto">
            <p className="font-semibold tabular-nums">
              {placeLabel({ seats, tableNumber: null })} · {seats.length}명
            </p>
            {selections.length === seats.length && <Summary order={{ seats, selections }} />}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel type="button" ref={back} className="min-h-11" disabled={submitting}>
              돌아가기
            </AlertDialogCancel>
            <LoadingButton type="button" data-slot="alert-dialog-action" className="min-h-11"
              disabled={busy || offline} loading={submitting} loadingLabel="주문 확정 중" onClick={() => void submit()}>
              확정
            </LoadingButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
