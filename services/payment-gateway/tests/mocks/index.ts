// Barrel for mock counterparties. payment-gateway only has one external
// counterparty (box-office, via outbound HTTP webhook delivery), so this
// is a one-line re-export today. New mocks land here.
export {
  startBoxOfficeMock,
  type BoxOfficeMock,
  type BoxOfficeMockKind,
  type ReceivedWebhook,
} from "./box-office.http.webhooks";
