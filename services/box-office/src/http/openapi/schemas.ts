import { zodToJsonSchema } from "zod-to-json-schema";
import { flatOrderSchema, nestedOrderSchema } from "../routes/orders";
import { tiersQuerySchema } from "../routes/events";
import { seatsQuerySchema } from "../routes/seats";

export const FlatOrderBody = zodToJsonSchema(flatOrderSchema, {
  target: "openApi3",
});
export const NestedOrderBody = zodToJsonSchema(nestedOrderSchema, {
  target: "openApi3",
});
export const TiersQuery = zodToJsonSchema(tiersQuerySchema, {
  target: "openApi3",
});
export const SeatsQuery = zodToJsonSchema(seatsQuerySchema, {
  target: "openApi3",
});
