import { createOrder, respond } from "@/lib/supabase/server";

export function POST(request: Request) {
  return respond(() => createOrder(request), 201);
}
