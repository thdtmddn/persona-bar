import { z } from "zod";
import { menu } from "./pos";
import { seatCount } from "./seats";

const selection = z.object({
  ramen: z.enum(menu.ramen.map((item) => item.id)),
  topping: z.enum(menu.toppings.map((item) => item.id)),
});
const seatList = z.array(z.int().min(1).max(seatCount)).min(1).max(seatCount)
  .refine((seats) => new Set(seats).size === seats.length);
// selections[i]는 seats[i]의 음료다.
export const createSchema = z.object({ seats: seatList, selections: z.array(selection).min(1).max(seatCount) })
  .refine((order) => order.seats.length === order.selections.length);
export const moveSchema = z.object({ from: seatList, seats: seatList })
  .refine(({ from, seats }) => from.length === seats.length && seats.some((seat) => !from.includes(seat)));

export const transitions = {
  depart: { from: "dining", to: "departed" },
} as const;

export const itemTransitions = {
  start: { from: "awaiting_cook", to: "cooking" },
  complete: { from: "cooking", to: "completed" },
} as const;
