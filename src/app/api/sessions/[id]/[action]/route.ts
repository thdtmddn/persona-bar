import { moveOrder, respond, transition } from "@/lib/supabase/server";

export async function POST(request: Request, context: RouteContext<"/api/sessions/[id]/[action]">) {
  const { id, action } = await context.params;
  if (action === "move") return respond(() => moveOrder(request, id));
  // depart 외의 값은 빈 동작명으로 넘겨 404 JSON 오류를 돌려준다.
  return respond(() => transition(id, action === "depart" ? action : ""));
}
