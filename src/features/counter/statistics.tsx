import { Armchair, Clock3, CookingPot, Timer } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { duration, occupiedSeats, type Snapshot } from "@/lib/pos";
import { seatCount } from "@/lib/seats";

const metrics = [
  { key: "waitToComplete", title: "조리 대기 → 완료 평균", icon: Timer, tone: "violet" },
  { key: "cookingToComplete", title: "조리 시작 → 완료 평균", icon: CookingPot, tone: "gold" },
  { key: "waitToDeparture", title: "조리 대기 → 퇴실 평균", icon: Clock3, tone: "green" },
] as const;

export function Statistics({ state }: { state?: Snapshot }) {
  return (
    <section className="metrics" aria-label="이용 통계">
      <Card>
        <CardContent className="stat">
          <span className="icon-box"><Armchair /></span>
          <div>
            <p>이용 중인 좌석</p>
            <div className="flex items-baseline gap-2">
              {state ? (
                <strong className="text-primary">{occupiedSeats(state.active).length}</strong>
              ) : (
                <Skeleton className="h-8 w-7 self-center" />
              )}
              <span className="text-lg font-semibold text-muted-foreground">/ {seatCount}</span>
            </div>
          </div>
        </CardContent>
      </Card>
      {metrics.map(({ key, title, tone, icon: Icon }) => {
        const metric = state?.metrics[key];
        return (
          <Card key={key}>
            <CardContent className="stat">
              <span className="icon-box" data-tone={tone}><Icon /></span>
              <div>
                <p>{title}</p>
                <div className="flex flex-wrap items-baseline gap-x-2" aria-label="평균 시간">
                  {metric ? (
                    <>
                      <strong>{metric.averageSeconds === null ? "기록 없음" : duration(metric.averageSeconds)}</strong>
                      <span className="text-xs text-muted-foreground">{metric.count}건</span>
                    </>
                  ) : (
                    <>
                      <Skeleton className="h-7 w-24 self-center" />
                      <Skeleton className="h-4 w-8 self-center" />
                    </>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
