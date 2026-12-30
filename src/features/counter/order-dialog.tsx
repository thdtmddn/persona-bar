import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Progress } from "@/components/ui/progress";
import { Elapsed, OrderProgressBadge, Summary } from "@/components/order-info";
import { orderProgress, statusNames, timeLabel, type ActiveOrder, type Snapshot } from "@/lib/pos";
import { placeLabel, seatLabel } from "@/lib/seats";

export function History({ history }: Pick<Snapshot, "history">) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>주문 내역</DialogTitle>
        <DialogDescription>최근 확정한 주문을 최대 30건까지 표시합니다.</DialogDescription>
      </DialogHeader>
      <div className="divide-y overflow-auto max-h-[60dvh]">
        {!history.length && <p className="py-10 text-center text-muted-foreground">아직 주문 내역이 없습니다.</p>}
        {history.map((order) => (
          <details key={order.id} className="group">
            <summary className="flex cursor-pointer items-center gap-2 py-4">
              <span>
                <strong>{order.seats.length ? "#" + order.id + " · " + seatLabel(order.seats) : placeLabel(order)}</strong>
                {" · "}{order.guestCount}명
              </span>
              <span className="ml-auto text-xs text-muted-foreground">{timeLabel(order.confirmedAt, true)}</span>
              <ChevronDown size={16} className="shrink-0 group-open:rotate-180" />
            </summary>
            <Summary order={order} />
          </details>
        ))}
      </div>
    </>
  );
}

export function OrderDetail({ order, busy, offline, move, depart }: {
  order: ActiveOrder; busy: boolean; offline: boolean; move: () => void; depart: () => void;
}) {
  const progress = orderProgress(order);
  return (
    <>
      <DialogHeader>
        <DialogTitle>주문 #{order.id} · {statusNames[order.status]}</DialogTitle>
        <DialogDescription>
          {order.guestCount}명{order.seats.length > 0 && " · " + placeLabel(order)} · {order.diningStartedAt
            ? <>식사 시작 {timeLabel(order.diningStartedAt)} · 점유 <Elapsed start={order.diningStartedAt} /></>
            : timeLabel(order.confirmedAt) + " 주문"}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-muted-foreground">조리 진행률</span>
          <OrderProgressBadge completed={progress.completed} total={progress.total} />
        </div>
        <Progress value={progress.total ? Math.round((progress.completed / progress.total) * 100) : 0}
          aria-label={`조리 진행률 ${progress.completed} / ${progress.total}`} />
      </div>
      <Summary order={order} />
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" disabled={busy || offline} onClick={move}>자리 이동</Button>
        {order.status === "dining" && <Button type="button" size="lg" onClick={depart}>퇴실</Button>}
      </DialogFooter>
    </>
  );
}

export function Confirm({ open, title, description, action, busy, disabled, confirm, close }: {
  open: boolean; title: string; description: string; action: string;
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
          <AlertDialogCancel type="button" disabled={busy}>취소</AlertDialogCancel>
          <AlertDialogAction type="button" disabled={busy || disabled} onClick={confirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
