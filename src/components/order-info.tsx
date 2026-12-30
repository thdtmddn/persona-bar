import { useEffect, useState } from "react";
import { Badge } from "@/components/reui/badge";
import {
  duration, itemStatusNames, menuName, statusNames,
  type ActiveOrder, type ItemStatus, type Order, type Status,
} from "@/lib/pos";
import { guestSeatName } from "@/lib/seats";

const variants = {
  empty: "secondary",
  awaiting_cook: "info-light",
  cooking: "destructive-light",
  dining: "success-light",
} as const;

const itemVariants = {
  awaiting_cook: "info-light",
  cooking: "destructive-light",
  completed: "success-light",
} as const;

export function StatusBadge({ status }: { status: Status }) {
  return (
    <Badge variant={variants[status]} radius="full" size="lg">
      <span className="status-dot" data-state={status} />
      {statusNames[status]}
    </Badge>
  );
}

export function ItemStatusBadge({ status }: { status: ItemStatus }) {
  const dotState = status === "completed" ? "dining" : status;
  return (
    <Badge variant={itemVariants[status]} radius="full" size="lg">
      <span className="status-dot" data-state={dotState} />
      {itemStatusNames[status]}
    </Badge>
  );
}

export function OrderProgressBadge({ completed, total }: { completed: number; total: number }) {
  const done = total > 0 && completed === total;
  return (
    <Badge variant={done ? "success-light" : "outline"} radius="full" size="lg" className="tabular-nums">
      조리 완료 {completed} / {total}
    </Badge>
  );
}

export function Elapsed({ start, compact = false }: { start: string; compact?: boolean }) {
  const [now, setNow] = useState(() => new Date().getTime());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().getTime()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(start)) / 1000));
  return <span className="tabular-nums" aria-label="좌석 이용 시간">{duration(seconds, compact)}</span>;
}

export function Summary({ order }: { order: Pick<Order, "seats" | "selections"> | ActiveOrder }) {
  const items = "items" in order && order.items?.length ? order.items : undefined;
  // 좌석이 있으면 좌석 번호순, 없으면(이전 기록) 고객순
  const rows = (items ?? order.selections.map((selection, itemIndex) => ({ ...selection, itemIndex, status: undefined })))
    .map((row) => ({ ...row, seat: order.seats[row.itemIndex] }))
    .sort((a, b) => (a.seat ?? a.itemIndex) - (b.seat ?? b.itemIndex));
  return (
    <ol className="divide-y">
      {rows.map(({ ramen, topping, itemIndex, seat, status }) => (
        <li className="flex items-center gap-3 py-3" key={itemIndex}>
          <span className="text-sm text-muted-foreground tabular-nums">
            {seat ? guestSeatName(seat) : "고객 " + (itemIndex + 1)}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <strong>{menuName(ramen)}</strong>
            {/* 레몬슬라이스는 항상 들어가므로 이전 기록의 라면 토핑만 표시한다. */}
            {topping !== "none" && topping !== "lemon-slice" && (
              <span className="text-sm text-muted-foreground">+ {menuName(topping)}</span>
            )}
          </span>
          {status ? <ItemStatusBadge status={status} /> : <span />}
        </li>
      ))}
    </ol>
  );
}
