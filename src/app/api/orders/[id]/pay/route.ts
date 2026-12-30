import { payOrder, respond } from "@/lib/supabase/server";

export async function POST(request: Request, context: RouteContext<"/api/orders/[id]/pay">) {
  const { id } = await context.params;
  return respond(() => payOrder(request, id));
}
