import { CheckCircle2, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingButton } from "@/components/ui/loading-button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Progress } from "@/components/ui/progress";
import { Elapsed, OrderProgressBadge, Summary } from "@/components/order-info";
import {
  occupiedSeats, orderProgress, statusNames, timeLabel, type ActiveOrder, type Order, type Snapshot,
} from "@/lib/pos";
import { assignSeats, placeLabel, seatGroups, seatLabel } from "@/lib/seats";

export function History({ history }: Pick<Snapshot, "history">) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>결제 내역</DialogTitle>
        <DialogDescription>최근 결제 완료 주문을 최대 30건까지 표시합니다.</DialogDescription>
      </DialogHeader>
      <div className="divide-y overflow-auto max-h-[60dvh]">
        {!history.length && <p className="py-10 text-center text-muted-foreground">아직 결제 내역이 없습니다.</p>}
        {history.map((order) => (
          <details key={order.id} className="group">
            <summary className="flex cursor-pointer items-center gap-2 py-4">
              <span>
                <strong>{order.seats.length ? "#" + order.id + " · " + seatLabel(order.seats) : placeLabel(order)}</strong>
                {" · "}{order.guestCount}명
              </span>
              <span className="ml-auto text-xs text-muted-foreground">{timeLabel(order.paidAt!, true)}</span>
              <ChevronDown size={16} className="shrink-0 group-open:rotate-180" />
            </summary>
            <Summary order={order} />
          </details>
        ))}
      </div>
    </>
  );
}

const groupLabels = (seats: number[]) => seatGroups(seats).map(seatLabel);

function ExpectedSeats({ guests, active }: { guests: number; active: ActiveOrder[] }) {
  const result = assignSeats(guests, occupiedSeats(active));
  return (
    <p className="expected-seats" data-kind={result.kind} role="status">
      {result.kind === "full" ? `빈자리 ${result.free}석 · ${guests}석이 필요합니다`
        : result.kind === "split" ? "붙은 자리가 없습니다 · 예상 " + groupLabels(result.seats).join(", ")
          : "예상 좌석 " + seatLabel(result.seats)}
    </p>
  );
}

export function OrderDetail({ order, active, busy, offline, paying, pay, edit, cancel, move, depart }: {
  order: ActiveOrder; active: ActiveOrder[]; busy: boolean; offline: boolean; paying: boolean;
  pay: () => void; edit: () => void; cancel: () => void; move: () => void; depart: () => void;
}) {
  const progress = order.status !== "pending" ? orderProgress(order) : undefined;
  const full = order.status === "pending" && assignSeats(order.guestCount, occupiedSeats(active)).kind === "full";
  return (
    <>
      <DialogHeader>
        <DialogTitle>주문 #{order.id} · {statusNames[order.status]}</DialogTitle>
        <DialogDescription>
          {order.guestCount}명{order.seats.length > 0 && " · " + placeLabel(order)} · {order.diningStartedAt
            ? <>식사 시작 {timeLabel(order.diningStartedAt)} · 점유 <Elapsed start={order.diningStartedAt} /></>
            : timeLabel(order.createdAt) + " 주문"}
        </DialogDescription>
      </DialogHeader>
      {order.status === "pending" && <ExpectedSeats guests={order.guestCount} active={active} />}
      {progress && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-muted-foreground">조리 진행률</span>
            <OrderProgressBadge completed={progress.completed} total={progress.total} />
          </div>
          <Progress value={progress.total ? Math.round((progress.completed / progress.total) * 100) : 0}
            aria-label={`조리 진행률 ${progress.completed} / ${progress.total}`} />
        </div>
      )}
      <Summary order={order} />
      {order.status === "pending" || paying ? (
        <DialogFooter>
          <Button type="button" variant="ghost" size="lg" className="text-destructive sm:mr-auto"
            disabled={busy || paying || offline} onClick={cancel}>주문 취소</Button>
          <Button type="button" variant="outline" size="lg" disabled={busy || paying} onClick={edit}>주문 변경</Button>
          <LoadingButton type="button" size="lg" disabled={busy || offline || full}
            loading={paying} loadingLabel="결제 처리 중" onClick={pay}>
            결제 완료
          </LoadingButton>
        </DialogFooter>
      ) : (
        <DialogFooter>
          <Button type="button" variant="outline" size="lg" disabled={busy || offline} onClick={move}>자리 이동</Button>
          {order.status === "dining" && <Button type="button" size="lg" onClick={depart}>퇴실</Button>}
        </DialogFooter>
      )}
    </>
  );
}

export function Receipt({ order, close }: { order: Order; close: () => void }) {
  return (
    <>
      <DialogHeader className="items-center pt-4 text-center">
        <CheckCircle2 aria-hidden className="size-10 text-primary" />
        <DialogTitle className="payment-title">결제 완료</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          주문이 완료되었습니다
        </DialogDescription>
      </DialogHeader>
      <p className="receipt-seats">{placeLabel(order)}</p>
      <Summary order={order} />
      <Button type="button" size="lg" className="min-h-11 w-full" onClick={close}>확인</Button>
    </>
  );
}

export function Confirm({ open, title, description, dismiss = "취소", action, busy, disabled, confirm, close }: {
  open: boolean; title: string; description: string; dismiss?: string; action: string;
  busy: boolean; disabled: boolean; confirm: () => void; close: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(value) => { if (!value && !busy) close(); }}>
      <AlertDialogContent finalFocus={false}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel type="button" disabled={busy}>{dismiss}</AlertDialogCancel>
          <AlertDialogAction type="button" disabled={busy || disabled} onClick={confirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function splitTitle(seats: number[]) {
  const labels = groupLabels(seats);
  return labels.slice(0, -1).join(", ") + "과 " + labels.at(-1) + "으로 나눠 앉습니다";
}
