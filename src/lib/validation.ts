import { z } from "zod";
import { maxGuests, menu } from "./pos";
import { seatCount } from "./seats";

const selection = z.object({
  ramen: z.enum(menu.ramen.map((item) => item.id)),
  topping: z.enum(menu.toppings.map((item) => item.id)),
});
export const editSchema = z.object({
  guestCount: z.int().min(1).max(maxGuests),
  selections: z.array(selection).min(1).max(maxGuests),
}).refine((order) => order.guestCount === order.selections.length);
export const createSchema = editSchema;

const seatList = z.array(z.int().min(1).max(seatCount)).min(1).max(seatCount)
  .refine((seats) => new Set(seats).size === seats.length);
export const paySchema = z.object({ seats: seatList.optional() });
export const moveSchema = z.object({ from: seatList, seats: seatList })
  .refine(({ from, seats }) => from.length === seats.length && seats.some((seat) => !from.includes(seat)));

export const transitions = {
  pay: { from: "pending", to: "awaiting_cook" },
  cancel: { from: "pending", to: "cancelled" },
  depart: { from: "dining", to: "departed" },
} as const;

export const itemTransitions = {
  start: { from: "awaiting_cook", to: "cooking" },
  complete: { from: "cooking", to: "completed" },
} as const;
