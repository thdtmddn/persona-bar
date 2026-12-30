import { useState } from "react";
import { Check, ChefHat, Citrus, CookingPot, CupSoda, Droplets, Leaf } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/reui/badge";
import { IconTile } from "@/components/reui/icon-tile";
import { Button } from "@/components/ui/button";
import {
  Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
} from "@/components/ui/card";
import {
  Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle,
} from "@/components/ui/empty";
import { LoadingButton } from "@/components/ui/loading-button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ItemStatusBadge, OrderProgressBadge } from "@/components/order-info";
import {
  kitchenTickets, menu, menuName, pad, timeLabel, type KitchenTicket, type Snapshot,
} from "@/lib/pos";
import { seatLabel, seatName, tableOf } from "@/lib/seats";
import type { Mutate } from "@/hooks/use-pos";

type QueueFilter = "all" | "awaiting_cook" | "cooking";

const drinkMeta: Record<string, { icon: typeof CupSoda; color: string; ingredients: readonly string[] }> = {
  "orange-grapefruit-lemon": {
    icon: Citrus,
    color: "text-rose-600 dark:text-rose-400",
    ingredients: ["오렌지", "자몽", "레몬즙"],
  },
  "orange-tea-lemon": {
    icon: Leaf,
    color: "text-primary",
    ingredients: ["오렌지", "홍차", "레몬즙"],
  },
  "grapefruit-lemon": {
    icon: Droplets,
    color: "text-pink-600 dark:text-pink-400",
    ingredients: ["자몽", "레몬즙"],
  },
  "orange-lemon": {
    icon: CupSoda,
    color: "text-amber-600 dark:text-amber-400",
    ingredients: ["오렌지", "레몬즙"],
  },
};

const fallbackDrinkMeta = {
  icon: CupSoda,
  color: "text-primary",
  ingredients: [] as readonly string[],
};

function KitchenTicketCard({
  ticket,
  busy,
  loading,
  onAction,
}: {
  ticket: KitchenTicket;
  busy: boolean;
  loading: boolean;
  onAction: (ticket: KitchenTicket) => void;
}) {
  const started = ticket.status === "cooking";
  const hasTopping = ticket.topping !== "none";
  const meta = drinkMeta[ticket.ramen] ?? fallbackDrinkMeta;
  const DrinkIcon = meta.icon;
  const seat = ticket.seatNumber === null ? "좌석 미정"
    : tableOf(ticket.seatNumber) ? seatName(ticket.seatNumber) : "좌석 " + pad(ticket.seatNumber);
  return (
    <Card
      className={cn(
        "justify-between transition-colors",
        started && "bg-destructive/5 ring-2 ring-destructive/35",
      )}
    >
      <CardHeader>
        <CardDescription className="flex flex-wrap items-center gap-2 text-sm font-medium text-muted-foreground">
          <span className="font-semibold text-foreground/85 tabular-nums">
            #{ticket.orderId}{ticket.seats.length > 0 && " · " + seatLabel(ticket.seats)}
          </span>
          <span aria-hidden className="size-1 shrink-0 rounded-full bg-muted-foreground/40" />
          <span className="tabular-nums">주문 {timeLabel(ticket.confirmedAt)}</span>
        </CardDescription>
        <CardAction>
          <ItemStatusBadge status={ticket.status} />
        </CardAction>
        <p className="text-3xl font-extrabold tracking-tight tabular-nums">{seat}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <OrderProgressBadge completed={ticket.progress.completed} total={ticket.progress.total} />
          <span className="text-xs text-muted-foreground tabular-nums">
            {ticket.itemIndex + 1}번째 메뉴
          </span>
        </div>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-1 flex-col gap-4">
        <div className="flex items-center gap-3.5">
          <IconTile
            variant="soft"
            size="lg"
            aria-hidden="true"
            className={meta.color}
          >
            <DrinkIcon />
          </IconTile>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">음료 메뉴</p>
            <CardTitle className="text-xl leading-snug font-extrabold tracking-tight text-foreground sm:text-2xl">
              {menuName(ticket.ramen)}
            </CardTitle>
            {meta.ingredients.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {meta.ingredients.map((ingredient) => (
                  <Badge key={ingredient} variant="secondary" radius="full" size="sm">
                    {ingredient}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>
        {hasTopping ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/25 bg-primary/10 px-3.5 py-3 dark:border-primary/35 dark:bg-primary/15">
            <Badge variant="primary-light" radius="full">옵션 추가</Badge>
            <strong className="text-lg font-extrabold tracking-tight text-primary sm:text-xl">
              + {menuName(ticket.topping)}
            </strong>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/50 px-3.5 py-3">
            <Badge variant="outline" radius="full">옵션 없음</Badge>
            <span className="text-base font-semibold text-muted-foreground sm:text-lg">
              레몬슬라이스 없음
            </span>
          </div>
        )}
      </CardContent>
      <CardFooter className="bg-transparent">
        <LoadingButton
          type="button"
          size="lg"
          disabled={busy}
          loading={loading}
          loadingLabel={started ? "조리 완료 처리 중" : "조리 시작 처리 중"}
          aria-label={`${seat} ${menuName(ticket.ramen)} ${hasTopping ? menuName(ticket.topping) + " " : "레몬슬라이스 없음 "}${started ? "조리 완료" : "조리 시작"}`}
          className="min-h-12 w-full text-base font-semibold"
          onClick={() => onAction(ticket)}
        >
          {started ? <><Check />조리 완료</> : <><CookingPot />조리 시작</>}
        </LoadingButton>
      </CardFooter>
    </Card>
  );
}

export function Kitchen({ state, busy, mutate }: { state?: Snapshot; busy: boolean; mutate: Mutate }) {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [actingId, setActingId] = useState<number | null>(null);

  const tickets = state ? kitchenTickets(state.active) : [];
  const cookingCount = tickets.filter((ticket) => ticket.status === "cooking").length;
  const waitingCount = tickets.length - cookingCount;
  const filteredTickets = filter === "all"
    ? tickets
    : tickets.filter((ticket) => ticket.status === filter);
  const ramenCounts = menu.ramen.map((item) => ({
    ...item,
    count: tickets.filter((ticket) => ticket.ramen === item.id).length,
  }));

  async function runItemAction(ticket: KitchenTicket) {
    const action = ticket.status === "cooking" ? "complete" : "start";
    setActingId(ticket.id);
    try {
      await mutate({
        path: "items/" + ticket.id + "/" + action,
        version: ticket.updatedAt,
      });
    } finally {
      setActingId(null);
    }
  }

  return (
    <>
      <div className="title-row">
        <div>
          <h1>주방 주문</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            음료 한 잔 단위로 주문을 수락하고 조리 완료 처리합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label="음료별 남은 수량">
          {state
            ? ramenCounts.map((item) => (
              <Badge key={item.id} variant={item.count > 0 ? "primary-light" : "outline"} radius="full" size="xl" className="gap-1.5 px-3 tabular-nums">
                <span className={item.count > 0 ? "text-primary" : "text-muted-foreground"}>{item.name}</span>
                <strong className={item.count > 0 ? "font-bold text-primary" : "font-bold text-foreground"}>{item.count}잔</strong>
              </Badge>
            ))
            : menu.ramen.map((item) => <Skeleton key={item.id} className="h-6 w-36 rounded-full" />)}
        </div>
      </div>

      <Tabs
        value={filter}
        onValueChange={(value) => setFilter(value as QueueFilter)}
        aria-label="주방 주문 상태 필터"
      >
        <TabsList className="w-full max-w-full flex-wrap justify-start gap-1 p-1 sm:w-fit group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="all" className="min-h-9 flex-none gap-2 px-3">
            전체
            <Badge variant="outline" radius="full" className="tabular-nums">
              {state ? tickets.length : "-"}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="awaiting_cook" className="min-h-9 flex-none gap-2 px-3">
            조리 대기
            <Badge variant="info-light" radius="full" className="tabular-nums">
              {state ? waitingCount : "-"}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="cooking" className="min-h-9 flex-none gap-2 px-3">
            조리 중
            <Badge variant="destructive-light" radius="full" className="tabular-nums">
              {state ? cookingCount : "-"}
            </Badge>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {!state && (
        <div className="grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((slot) => (
            <Card key={slot} className="justify-between">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-6 w-20 rounded-full" />
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <Skeleton className="h-6 w-24 rounded-full" />
                  <Skeleton className="h-4 w-14" />
                </div>
              </CardHeader>
              <Separator />
              <CardContent className="flex flex-col gap-4">
                <div className="flex items-center gap-3.5">
                  <Skeleton className="size-12 rounded-xl" />
                  <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-3.5 w-14" />
                    <Skeleton className="h-8 w-28" />
                  </div>
                </div>
                <Skeleton className="h-14 w-full rounded-lg" />
              </CardContent>
              <CardFooter className="bg-transparent">
                <Skeleton className="h-12 w-full rounded-lg" />
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {state && filteredTickets.length === 0 && (
        <Card className="min-h-[44vh] justify-center">
          <CardContent className="flex flex-1 items-center justify-center">
            <Empty>
              <EmptyHeader>
                <EmptyMedia>
                  <IconTile variant="soft" size="xl" aria-hidden="true">
                    <ChefHat />
                  </IconTile>
                </EmptyMedia>
                <EmptyTitle className="text-lg font-bold">
                  {tickets.length === 0
                    ? "조리할 주문이 없습니다"
                    : filter === "cooking"
                      ? "조리 중인 메뉴가 없습니다"
                      : "대기 중인 메뉴가 없습니다"}
                </EmptyTitle>
                <EmptyDescription>
                  {tickets.length === 0
                    ? "카운터에서 주문을 확정하면 메뉴별 주문이 여기에 표시됩니다."
                    : "다른 상태의 주문을 확인하려면 전체 탭으로 전환해 주세요."}
                </EmptyDescription>
              </EmptyHeader>
              {tickets.length > 0 && (
                <EmptyContent>
                  <Button type="button" variant="outline" onClick={() => setFilter("all")}>
                    전체 주문 보기
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          </CardContent>
        </Card>
      )}

      {state && filteredTickets.length > 0 && (
        <div className="grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredTickets.map((ticket) => (
            <KitchenTicketCard
              key={ticket.id}
              ticket={ticket}
              busy={busy}
              loading={actingId === ticket.id}
              onAction={(item) => void runItemAction(item)}
            />
          ))}
        </div>
      )}
    </>
  );
}
