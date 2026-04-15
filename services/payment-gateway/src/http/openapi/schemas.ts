import { zodToJsonSchema } from "zod-to-json-schema";
import { createBody } from "../routes/payment_intents";
import { createRefundBody } from "../routes/refunds";
import { createWebhookEndpointBody } from "../routes/webhook_endpoints";

export const CreatePaymentIntentBody = zodToJsonSchema(createBody, {
  target: "openApi3",
});
export const CreateRefundBody = zodToJsonSchema(createRefundBody, {
  target: "openApi3",
});
export const CreateWebhookEndpointBody = zodToJsonSchema(
  createWebhookEndpointBody,
  { target: "openApi3" },
);
