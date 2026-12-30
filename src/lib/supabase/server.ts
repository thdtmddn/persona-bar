import "server-only";
import { createClient } from "@supabase/supabase-js";
import { maxGuests, menu, type ItemStatus, type OrderItem, type Selection, type Snapshot } from "@/lib/pos";
import { choosePaySeats, moveSeats, seatCount } from "@/lib/seats";
import { createSchema, editSchema, itemTransitions, moveSchema, paySchema, transitions } from "@/lib/validation";

interface ItemRow {
  id: number;
  order_id: number;
  item_index: number;
  ramen: Selection["ramen"];
  topping: Selection["topping"];
  status: ItemStatus;
  cooking_started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

interface Row {
  id: number;
  table_number: number | null;
  seats: number[] | null;
  guest_count: number;
  selections: Selection[];
  created_at: string;
  updated_at: string;
  status: "pending" | "awaiting_cook" | "cooking" | "dining" | "departed";
  paid_at: string | null;
  cooking_started_at: string | null;
  dining_started_at: string | null;
  items?: ItemRow[];
}

function serializeItem(row: ItemRow): OrderItem {
  return {
    id: row.id,
    orderId: row.order_id,
    itemIndex: row.item_index,
    ramen: row.ramen,
    topping: row.topping,
    status: row.status,
    cookingStartedAt: row.cooking_started_at,
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  };
}

function serialize(row: Row) {
  return {
    id: row.id, tableNumber: row.table_number, seats: row.seats ?? [], guestCount: row.guest_count,
    selections: row.selections, createdAt: row.created_at, updatedAt: row.paid_at ?? row.updated_at,
    status: row.paid_at ? "paid" : "pending", paidAt: row.paid_at,
  };
}

function database() {
  const token = process.env.POS_SERVER_TOKEN;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !token) throw new Error("Missing Supabase configuration");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "x-pos-token": token } },
  });
}

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function respond(run: () => Promise<unknown>, status = 200) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await run(), { status, headers });
  } catch (error) {
    if (error instanceof RequestError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("POS database error", error instanceof Error ? error.message : "Supabase request failed");
    return Response.json({ error: "데이터베이스 연결을 확인해 주세요." }, { status: 503, headers });
  }
}

export async function snapshot(healthOnly = false) {
  const { data: result, error } = await database().rpc("pos_state").abortSignal(AbortSignal.timeout(10000));
  if (error) throw error;
  const data = result as { active: Row[]; history: Row[]; metrics: Snapshot["metrics"] };
  if (healthOnly) return { ok: true };
  const active = data.active.map((row) => ({
    ...serialize(row),
    status: row.status,
    ...(row.paid_at && {
      sessionId: row.id,
      cookingStartedAt: row.cooking_started_at,
      diningStartedAt: row.dining_started_at,
      items: (row.items ?? []).map(serializeItem),
    }),
  }));
  return { active, history: data.history.map(serialize), metrics: data.metrics, seatCount, maxGuests, menu };
}

async function readBody(request: Request, emptyBody?: object) {
  const bytes: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        throw new RequestError(413, "주문 정보가 너무 큽니다.");
      }
      bytes.push(value);
    }
  }
  if (!size && emptyBody) return emptyBody;
  try {
    return JSON.parse(Buffer.concat(bytes).toString("utf8"));
  } catch {
    throw new RequestError(400, "JSON 형식의 주문 정보가 필요합니다.");
  }
}

function orderId(value: string) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new RequestError(404, "주문을 찾을 수 없습니다.");
  }
  return Number(value);
}

export async function saveOrder(request: Request, id?: string) {
  const body = await readBody(request);
  const parsed = (id ? editSchema : createSchema).safeParse(body);
  if (!parsed.success) throw new RequestError(400, "인원과 인원별 메뉴를 확인해 주세요.");
  const values = { guest_count: parsed.data.guestCount, selections: parsed.data.selections };
  const orders = database().from("pos_orders");
  const query = id
    ? orders.update(values).eq("id", orderId(id)).eq("status", "pending")
    : orders.insert(values);
  const version = request.headers.get("if-match");
  if (id && version) query.eq("updated_at", version);
  const { data, error } = await query.select().maybeSingle<Row>();
  if (error) throw error;
  if (!data) throw new RequestError(version ? 409 : 404, "다른 화면에서 주문이 변경되었습니다. 다시 열어 주세요.");
  return { order: serialize(data) };
}

export async function transition(id: string, action: string, version?: string | null) {
  if (!Object.hasOwn(transitions, action)) throw new RequestError(404, "잘못된 요청입니다.");
  const { from, to } = transitions[action as keyof typeof transitions];
  const query = database().from("pos_orders").update({ status: to })
    .eq("id", orderId(id)).eq("status", from);
  if (version) query.eq("updated_at", version);
  const { data, error } = await query.select().maybeSingle<Row>();
  if (error) throw error;
  if (!data) throw new RequestError(409, "다른 화면에서 주문 상태가 변경되었습니다.");
  return { status: to, changedAt: data.updated_at };
}

// 23505: 같은 좌석, 23P01: 다른 일행이 앉은 테이블, 40P01: 교착
const isSeatConflict = (code?: string) => code === "23505" || code === "23P01" || code === "40P01";

export async function payOrder(request: Request, id: string) {
  const parsed = paySchema.safeParse(await readBody(request, {}));
  if (!parsed.success) throw new RequestError(400, "좌석 정보를 확인해 주세요.");
  const confirmed = parsed.data.seats;
  const key = orderId(id);
  const version = request.headers.get("if-match");
  const { from, to } = transitions.pay;
  const db = database();
  const stale = () => new RequestError(version ? 409 : 404, "다른 화면에서 주문 상태가 변경되었습니다.");

  // 저장 중 다른 결제와 좌석이 겹치면 최신 점유 상태로 다시 계산한다.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const orderQuery = db.from("pos_orders").select().eq("id", key).eq("status", from);
    if (version) orderQuery.eq("updated_at", version);
    const [order, occupied] = await Promise.all([
      orderQuery.maybeSingle<Row>(),
      db.from("pos_seats").select("seat_number"),
    ]);
    if (order.error) throw order.error;
    if (occupied.error) throw occupied.error;
    if (!order.data) throw stale();
    const guests = order.data.guest_count;
    if (confirmed && confirmed.length !== guests) throw new RequestError(400, "좌석 수와 인원이 같아야 합니다.");

    const assignment = choosePaySeats(guests, occupied.data.map((row) => row.seat_number as number), confirmed);
    if (assignment.kind === "full") {
      throw new RequestError(409, `빈자리가 부족합니다. ${guests}석이 필요하지만 ${assignment.free}석만 비어 있습니다.`);
    }
    if (assignment.kind === "split") return { proposal: assignment.seats };

    const query = db.from("pos_orders").update({ status: to, seats: assignment.seats })
      .eq("id", key).eq("status", from);
    if (version) query.eq("updated_at", version);
    const { data, error } = await query.select().maybeSingle<Row>();
    if (isSeatConflict(error?.code)) continue;
    if (error) throw error;
    if (!data) throw stale();
    return { order: serialize(data), sessionId: data.id };
  }
  throw new RequestError(409, "다른 결제와 좌석이 겹쳤습니다. 다시 시도해 주세요.");
}

// 결제 후의 주문 버전은 paid_at이라 If-Match 대신 현재 좌석(from, 고객 순서)으로 충돌을 감지한다.
export async function moveOrder(request: Request, id: string) {
  const parsed = moveSchema.safeParse(await readBody(request));
  if (!parsed.success) throw new RequestError(400, "좌석 정보를 확인해 주세요.");
  const { from, seats } = parsed.data;
  const { data, error } = await database().from("pos_orders").update({ seats: moveSeats(from, seats) })
    .eq("id", orderId(id)).in("status", ["awaiting_cook", "cooking", "dining"])
    .eq("seats", `{${from.join(",")}}`)
    .select("seats").maybeSingle<{ seats: number[] }>();
  if (isSeatConflict(error?.code)) throw new RequestError(409, "이미 이용 중인 좌석입니다. 다시 선택해 주세요.");
  if (error) throw error;
  if (!data) throw new RequestError(409, "다른 화면에서 주문 상태가 변경되었습니다.");
  return { seats: data.seats };
}

export async function transitionItem(id: string, action: string, version?: string | null) {
  if (!Object.hasOwn(itemTransitions, action)) throw new RequestError(404, "잘못된 요청입니다.");
  const { from, to } = itemTransitions[action as keyof typeof itemTransitions];
  const query = database().from("pos_order_items").update({ status: to })
    .eq("id", orderId(id)).eq("status", from);
  if (version) query.eq("updated_at", version);
  const { data, error } = await query.select().maybeSingle<ItemRow>();
  if (error) throw error;
  if (!data) {
    throw new RequestError(409, "다른 화면에서 주문 상태가 변경되었습니다.");
  }
  return { item: serializeItem(data), status: to, changedAt: data.updated_at };
}
