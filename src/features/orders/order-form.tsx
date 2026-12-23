import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, CupSoda, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LoadingButton } from "@/components/ui/loading-button";
import { Card, CardContent } from "@/components/ui/card";
import { menu, pad, type Draft, type Order } from "@/lib/pos";
import type { Mutate } from "@/hooks/use-pos";
import { GuestCount } from "./guest-count";

export type OrderFormData = { table: number; count: number; original?: Order };

function emptySelection(): Draft {
  return { ramen: "", topping: "none" };
}

type FormProps = OrderFormData & {
  busy: boolean;
  offline: boolean;
  mutate: Mutate;
  done: (order: Order) => void;
  close: () => void;
};

export function OrderForm({ table, count, original, busy, offline, mutate, done, close }: FormProps) {
  const [draft, setDraft] = useState<Draft[]>(() => original?.selections ?? Array.from({ length: count }, emptySelection));
  const [submitting, setSubmitting] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const completed = draft.filter((person) => person.ramen).length;
  function resize(value: number) {
    setDraft((before) => Array.from({ length: value }, (_, i) => before[i] ?? emptySelection()));
  }
  function update(index: number, patch: Partial<Draft>) {
    setDraft((before) => before.map((person, i) => i === index ? { ...person, ...patch } : person));
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (busy || submitting) return;
      if (event.key === "Escape") close();
      if (event.ctrlKey && event.key === "Enter") {
        event.preventDefault();
        form.current?.requestSubmit();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [busy, submitting, close]);

  async function submit() {
    if (busy || offline || submitting) return;
    const missing = draft.findIndex((person) => !person.ramen);
    if (missing !== -1) {
      toast.error("모든 고객의 음료를 선택해 주세요.");
      document.getElementById("ramen-" + missing)?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const result = await mutate({
        path: original ? "orders/" + original.id : "orders",
        version: original?.updatedAt,
        method: original ? "PATCH" : "POST",
        body: { tableNumber: table, guestCount: draft.length, selections: draft },
      });
      if (result?.order) done(result.order);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="order-form" ref={form} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <fieldset disabled={busy || submitting} className="flex min-w-0 flex-col gap-5">
        <Button type="button" className="self-start" variant="ghost" onClick={close}><ArrowLeft />테이블 배치로</Button>
        <div className="title-row">
          <div>
            <h1>테이블 {pad(table)} · {original ? "주문 변경" : "새 주문"}</h1>
            <p className="mt-2 text-muted-foreground">{completed} / {draft.length}명 선택 완료</p>
          </div>
          <GuestCount count={draft.length} change={resize} />
        </div>
        {draft.map((person, index) => {
          const hasLemonSlice = person.topping === "lemon-slice";
          return (
            <Card key={index}>
              <CardContent className="person">
                <h2>고객 {index + 1}</h2>
                <div role="group" aria-label={"고객 " + (index + 1) + " 음료"}>
                  <p>음료 <span className="text-primary">필수</span></p>
                  <div className="choices drink-choices">
                    {menu.ramen.map((item, i) => (
                      <Button key={item.id} type="button" size="lg" id={i === 0 ? "ramen-" + index : undefined}
                        aria-pressed={person.ramen === item.id} variant={person.ramen === item.id ? "default" : "outline"}
                        onClick={() => update(index, { ramen: item.id })}>
                        <CupSoda />{item.name}
                      </Button>
                    ))}
                  </div>
                </div>
                <div role="group" aria-label={"고객 " + (index + 1) + " 레몬슬라이스"}>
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
                      onClick={() => update(index, { topping: hasLemonSlice ? "none" : "lemon-slice" })}
                    >
                      {hasLemonSlice ? <Check /> : <Plus className="text-muted-foreground" />}넣기
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
        <div className="form-footer">
          <span className="shortcut">Esc 돌아가기 · Ctrl + Enter 보내기</span>
          <LoadingButton type="submit" size="lg" className="min-h-11 min-w-40" disabled={busy || offline}
            loading={submitting} loadingLabel="주문 전송 중">
            <Send />{offline && !submitting ? "연결 대기 중" : original ? "변경 내용 보내기" : "보내기"}
          </LoadingButton>
        </div>
      </fieldset>
    </form>
  );
}
