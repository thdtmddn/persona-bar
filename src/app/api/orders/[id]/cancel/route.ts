import { respond, transition } from "@/lib/supabase/server";

export async function POST(request: Request, context: RouteContext<"/api/orders/[id]/cancel">) {
  const { id } = await context.params;
  return respond(() => transition(id, "cancel", request.headers.get("if-match")));
}
