// GENERATED CODE -- DO NOT EDIT!

'use strict';
var grpc = require('@grpc/grpc-js');
var client_fulfillment_pb = require('../client/fulfillment_pb.js');
var common_pb = require('../common_pb.js');
var google_protobuf_struct_pb = require('google-protobuf/google/protobuf/struct_pb.js');
var google_protobuf_timestamp_pb = require('google-protobuf/google/protobuf/timestamp_pb.js');

function serialize_turnstyle_fulfillment_v1_ConfirmHoldsRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.ConfirmHoldsRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ConfirmHoldsRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ConfirmHoldsRequest(buffer_arg) {
  return client_fulfillment_pb.ConfirmHoldsRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ConfirmHoldsResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.ConfirmHoldsResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ConfirmHoldsResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ConfirmHoldsResponse(buffer_arg) {
  return client_fulfillment_pb.ConfirmHoldsResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_GetOrderFulfillmentStateRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.GetOrderFulfillmentStateRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.GetOrderFulfillmentStateRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_GetOrderFulfillmentStateRequest(buffer_arg) {
  return client_fulfillment_pb.GetOrderFulfillmentStateRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_GetOrderFulfillmentStateResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.GetOrderFulfillmentStateResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.GetOrderFulfillmentStateResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_GetOrderFulfillmentStateResponse(buffer_arg) {
  return client_fulfillment_pb.GetOrderFulfillmentStateResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_IssueTicketsRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.IssueTicketsRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.IssueTicketsRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_IssueTicketsRequest(buffer_arg) {
  return client_fulfillment_pb.IssueTicketsRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_IssueTicketsResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.IssueTicketsResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.IssueTicketsResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_IssueTicketsResponse(buffer_arg) {
  return client_fulfillment_pb.IssueTicketsResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ListAvailableSeatsRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.ListAvailableSeatsRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ListAvailableSeatsRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ListAvailableSeatsRequest(buffer_arg) {
  return client_fulfillment_pb.ListAvailableSeatsRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ListAvailableSeatsResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.ListAvailableSeatsResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ListAvailableSeatsResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ListAvailableSeatsResponse(buffer_arg) {
  return client_fulfillment_pb.ListAvailableSeatsResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ListTicketsForOrderRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.ListTicketsForOrderRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ListTicketsForOrderRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ListTicketsForOrderRequest(buffer_arg) {
  return client_fulfillment_pb.ListTicketsForOrderRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ListTicketsForOrderResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.ListTicketsForOrderResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ListTicketsForOrderResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ListTicketsForOrderResponse(buffer_arg) {
  return client_fulfillment_pb.ListTicketsForOrderResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_RecordRedemptionRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.RecordRedemptionRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.RecordRedemptionRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_RecordRedemptionRequest(buffer_arg) {
  return client_fulfillment_pb.RecordRedemptionRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_RecordRedemptionResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.RecordRedemptionResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.RecordRedemptionResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_RecordRedemptionResponse(buffer_arg) {
  return client_fulfillment_pb.RecordRedemptionResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ReleaseHoldsRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.ReleaseHoldsRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ReleaseHoldsRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ReleaseHoldsRequest(buffer_arg) {
  return client_fulfillment_pb.ReleaseHoldsRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ReleaseHoldsResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.ReleaseHoldsResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ReleaseHoldsResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ReleaseHoldsResponse(buffer_arg) {
  return client_fulfillment_pb.ReleaseHoldsResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ReserveHoldsRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.ReserveHoldsRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ReserveHoldsRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ReserveHoldsRequest(buffer_arg) {
  return client_fulfillment_pb.ReserveHoldsRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ReserveHoldsResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.ReserveHoldsResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ReserveHoldsResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ReserveHoldsResponse(buffer_arg) {
  return client_fulfillment_pb.ReserveHoldsResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_RevokeTicketsRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.RevokeTicketsRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.RevokeTicketsRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_RevokeTicketsRequest(buffer_arg) {
  return client_fulfillment_pb.RevokeTicketsRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_RevokeTicketsResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.RevokeTicketsResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.RevokeTicketsResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_RevokeTicketsResponse(buffer_arg) {
  return client_fulfillment_pb.RevokeTicketsResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_UpsertEventInventoryRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.UpsertEventInventoryRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.UpsertEventInventoryRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_UpsertEventInventoryRequest(buffer_arg) {
  return client_fulfillment_pb.UpsertEventInventoryRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_UpsertEventInventoryResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.UpsertEventInventoryResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.UpsertEventInventoryResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_UpsertEventInventoryResponse(buffer_arg) {
  return client_fulfillment_pb.UpsertEventInventoryResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ValidateTicketForRedemptionRequest(arg) {
  if (!(arg instanceof client_fulfillment_pb.ValidateTicketForRedemptionRequest)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ValidateTicketForRedemptionRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ValidateTicketForRedemptionRequest(buffer_arg) {
  return client_fulfillment_pb.ValidateTicketForRedemptionRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_fulfillment_v1_ValidateTicketForRedemptionResponse(arg) {
  if (!(arg instanceof client_fulfillment_pb.ValidateTicketForRedemptionResponse)) {
    throw new Error('Expected argument of type turnstyle.fulfillment.v1.ValidateTicketForRedemptionResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_fulfillment_v1_ValidateTicketForRedemptionResponse(buffer_arg) {
  return client_fulfillment_pb.ValidateTicketForRedemptionResponse.deserializeBinary(new Uint8Array(buffer_arg));
}


// FulfillmentService is owned by fulfillment-core. It is a PARTICIPANT
// in the order saga orchestrated by box-office. Critical invariant:
//
//   fulfillment-core knows NOTHING about money, payments, or orders-as-
//   financial-objects. It owns seat inventory, holds, tickets, and
//   redemption. It never writes to the `orders` table. box-office is
//   the only writer of order state.
//
// Every mutating RPC is idempotent on ctx.idempotency_key. Replays
// return the original result with `was_already_*` set to true, AND an
// ErrorDetail with code IDEMPOTENT_REPLAY is attached to the trailer
// for callers that want the explicit signal. See
// backend/docs/architecture/IDEMPOTENCY.md.
var FulfillmentServiceService = exports.FulfillmentServiceService = {
  // --- Inventory setup ---
// Called by box-office when an organizer publishes or updates an
// event. Upserts the event's inventory (tiers + seat mappings or GA
// counters). Idempotent on (event_id, version).
upsertEventInventory: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/UpsertEventInventory',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.UpsertEventInventoryRequest,
    responseType: client_fulfillment_pb.UpsertEventInventoryResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_UpsertEventInventoryRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_UpsertEventInventoryRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_UpsertEventInventoryResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_UpsertEventInventoryResponse,
  },
  // --- Holds (saga phase 1: reserve) ---
reserveHolds: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/ReserveHolds',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.ReserveHoldsRequest,
    responseType: client_fulfillment_pb.ReserveHoldsResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_ReserveHoldsRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_ReserveHoldsRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_ReserveHoldsResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_ReserveHoldsResponse,
  },
  releaseHolds: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/ReleaseHolds',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.ReleaseHoldsRequest,
    responseType: client_fulfillment_pb.ReleaseHoldsResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_ReleaseHoldsRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_ReleaseHoldsRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_ReleaseHoldsResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_ReleaseHoldsResponse,
  },
  // --- Holds -> Tickets (saga phase 2: confirm + issue) ---
// ConfirmHolds locks the held inventory to the order; IssueTickets
// materialises ticket rows. box-office calls them in sequence and
// both must be idempotent. Splitting them (rather than fusing) is
// deliberate: it lets the `pending_resolution` recovery worker retry
// only the step that failed.
confirmHolds: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/ConfirmHolds',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.ConfirmHoldsRequest,
    responseType: client_fulfillment_pb.ConfirmHoldsResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_ConfirmHoldsRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_ConfirmHoldsRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_ConfirmHoldsResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_ConfirmHoldsResponse,
  },
  issueTickets: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/IssueTickets',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.IssueTicketsRequest,
    responseType: client_fulfillment_pb.IssueTicketsResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_IssueTicketsRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_IssueTicketsRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_IssueTicketsResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_IssueTicketsResponse,
  },
  // --- Refunds (participant side) ---
revokeTickets: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/RevokeTickets',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.RevokeTicketsRequest,
    responseType: client_fulfillment_pb.RevokeTicketsResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_RevokeTicketsRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_RevokeTicketsRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_RevokeTicketsResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_RevokeTicketsResponse,
  },
  // --- Read side ---
getOrderFulfillmentState: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/GetOrderFulfillmentState',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.GetOrderFulfillmentStateRequest,
    responseType: client_fulfillment_pb.GetOrderFulfillmentStateResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_GetOrderFulfillmentStateRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_GetOrderFulfillmentStateRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_GetOrderFulfillmentStateResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_GetOrderFulfillmentStateResponse,
  },
  listTicketsForOrder: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/ListTicketsForOrder',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.ListTicketsForOrderRequest,
    responseType: client_fulfillment_pb.ListTicketsForOrderResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_ListTicketsForOrderRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_ListTicketsForOrderRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_ListTicketsForOrderResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_ListTicketsForOrderResponse,
  },
  // Box-office's /v1/events/:id/seats REST surface reads this. Returns
// every seat for the event whose status is 'available'. Optional
// tier filter for screens that want to show only one price tier.
listAvailableSeats: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/ListAvailableSeats',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.ListAvailableSeatsRequest,
    responseType: client_fulfillment_pb.ListAvailableSeatsResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_ListAvailableSeatsRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_ListAvailableSeatsRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_ListAvailableSeatsResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_ListAvailableSeatsResponse,
  },
  // --- Redemption (called by scanner-ingest) ---
validateTicketForRedemption: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/ValidateTicketForRedemption',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.ValidateTicketForRedemptionRequest,
    responseType: client_fulfillment_pb.ValidateTicketForRedemptionResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_ValidateTicketForRedemptionRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_ValidateTicketForRedemptionRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_ValidateTicketForRedemptionResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_ValidateTicketForRedemptionResponse,
  },
  recordRedemption: {
    path: '/turnstyle.fulfillment.v1.FulfillmentService/RecordRedemption',
    requestStream: false,
    responseStream: false,
    requestType: client_fulfillment_pb.RecordRedemptionRequest,
    responseType: client_fulfillment_pb.RecordRedemptionResponse,
    requestSerialize: serialize_turnstyle_fulfillment_v1_RecordRedemptionRequest,
    requestDeserialize: deserialize_turnstyle_fulfillment_v1_RecordRedemptionRequest,
    responseSerialize: serialize_turnstyle_fulfillment_v1_RecordRedemptionResponse,
    responseDeserialize: deserialize_turnstyle_fulfillment_v1_RecordRedemptionResponse,
  },
};

exports.FulfillmentServiceClient = grpc.makeGenericClientConstructor(FulfillmentServiceService, 'FulfillmentService');
