import { List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Elapsed, StatusBadge } from "@/components/order-info";
import { orderProgress, statusNames, type ActiveOrder, type Snapshot } from "@/lib/pos";
import { placeLabel } from "@/lib/seats";

type RowActions = {
  disabled: boolean;
  open: (orderId: number, elementId: string) => void;
  depart: (orderId: number, elementId: string) => void;
};

function OrderRow({ order, disabled, open, depart }: RowActions & { order: ActiveOrder }) {
  const place = order.seats.length ? placeLabel(order) : undefined;
  const progress = order.status === "awaiting_cook" || order.status === "cooking" ? orderProgress(order) : undefined;
  const since = order.diningStartedAt ?? order.paidAt ?? order.createdAt;
  return (
    <li className="order-row">
      <button type="button" id={"order-" + order.id} className="status-row" disabled={disabled}
        aria-label={["주문 #" + order.id, order.guestCount + "명", place, statusNames[order.status]]
          .filter(Boolean).join(", ")}
        onClick={() => open(order.id, "order-" + order.id)}>
        <span className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left">
          <span className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <strong className="tabular-nums">#{order.id}{place && <> · {place}</>}</strong>
            <StatusBadge status={order.status} />
          </span>
          <span className="flex flex-wrap gap-x-1 text-xs text-muted-foreground tabular-nums">
            {order.guestCount}명 · <Elapsed start={since} compact />
            {progress && <span>· 조리 완료 {progress.completed}/{progress.total}</span>}
          </span>
        </span>
      </button>
      {order.status === "dining" && (
        <Button type="button" id={"depart-" + order.id} variant="outline" className="depart-button" disabled={disabled}
          aria-label={"주문 #" + order.id + " 퇴실"} onClick={() => depart(order.id, "depart-" + order.id)}>퇴실</Button>
      )}
    </li>
  );
}

export function OrderList({ state, ...actions }: RowActions & { state?: Snapshot }) {
  const active = state?.active ?? [];
  const firstSeat = (order: ActiveOrder) => Math.min(...order.seats);
  const sections = [
    {
      title: "결제 대기",
      orders: active.filter((order) => order.status === "pending")
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id),
    },
    {
      title: "이용 중",
      orders: active.filter((order) => order.status !== "pending").sort((a, b) => firstSeat(a) - firstSeat(b)),
    },
  ];
  return (
    <Card className="status-panel">
      <CardHeader>
        <div className="panel-heading">
          <h2><List />주문 현황</h2>
        </div>
      </CardHeader>
      <div className="order-sections">
        {sections.map(({ title, orders }) => (
          <section key={title} aria-label={title}>
            <h3>{title}{state && <span>{orders.length}건</span>}</h3>
            {!state ? (
              <div className="flex flex-col gap-2 px-4 py-3"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
            ) : orders.length ? (
              <ul className="divide-y">
                {orders.map((order) => <OrderRow key={order.id} order={order} {...actions} />)}
              </ul>
            ) : (
              <p className="px-4 py-4 text-sm text-muted-foreground">{title} 주문이 없습니다.</p>
            )}
          </section>
        ))}
      </div>
    </Card>
  );
}
