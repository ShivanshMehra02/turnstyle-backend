// GENERATED CODE -- DO NOT EDIT!

'use strict';
var grpc = require('@grpc/grpc-js');
var server_sync_pb = require('../server/sync_pb.js');
var common_pb = require('../common_pb.js');
var google_protobuf_timestamp_pb = require('google-protobuf/google/protobuf/timestamp_pb.js');

function serialize_turnstyle_sync_v1_SyncBuyerRequest(arg) {
  if (!(arg instanceof server_sync_pb.SyncBuyerRequest)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncBuyerRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncBuyerRequest(buffer_arg) {
  return server_sync_pb.SyncBuyerRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncBuyerResponse(arg) {
  if (!(arg instanceof server_sync_pb.SyncBuyerResponse)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncBuyerResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncBuyerResponse(buffer_arg) {
  return server_sync_pb.SyncBuyerResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncMembershipRequest(arg) {
  if (!(arg instanceof server_sync_pb.SyncMembershipRequest)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncMembershipRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncMembershipRequest(buffer_arg) {
  return server_sync_pb.SyncMembershipRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncMembershipResponse(arg) {
  if (!(arg instanceof server_sync_pb.SyncMembershipResponse)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncMembershipResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncMembershipResponse(buffer_arg) {
  return server_sync_pb.SyncMembershipResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncTenantRequest(arg) {
  if (!(arg instanceof server_sync_pb.SyncTenantRequest)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncTenantRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncTenantRequest(buffer_arg) {
  return server_sync_pb.SyncTenantRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncTenantResponse(arg) {
  if (!(arg instanceof server_sync_pb.SyncTenantResponse)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncTenantResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncTenantResponse(buffer_arg) {
  return server_sync_pb.SyncTenantResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncTicketRequest(arg) {
  if (!(arg instanceof server_sync_pb.SyncTicketRequest)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncTicketRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncTicketRequest(buffer_arg) {
  return server_sync_pb.SyncTicketRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncTicketResponse(arg) {
  if (!(arg instanceof server_sync_pb.SyncTicketResponse)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncTicketResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncTicketResponse(buffer_arg) {
  return server_sync_pb.SyncTicketResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncUserRequest(arg) {
  if (!(arg instanceof server_sync_pb.SyncUserRequest)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncUserRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncUserRequest(buffer_arg) {
  return server_sync_pb.SyncUserRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_sync_v1_SyncUserResponse(arg) {
  if (!(arg instanceof server_sync_pb.SyncUserResponse)) {
    throw new Error('Expected argument of type turnstyle.sync.v1.SyncUserResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_sync_v1_SyncUserResponse(buffer_arg) {
  return server_sync_pb.SyncUserResponse.deserializeBinary(new Uint8Array(buffer_arg));
}


// TenantSyncService is the receiver-side contract implemented by EVERY
// downstream service that holds a projection of identity-core data:
//
//   * box-office
//   * fulfillment-core
//   * support-core
//   * scanner-ingest (Python — cross-language participant)
//
// identity-core is the ONLY caller. The call order for tenant
// bootstrapping is sequential and is documented in SETUP.md
// (interviewer-only). The key idempotency rule: receivers upsert IFF
// the incoming `version` is strictly greater than the locally-stored
// version for the entity. Equal-or-lower is a no-op that returns OK.
// See backend/docs/architecture/STATE_SYNC.md.
var TenantSyncServiceService = exports.TenantSyncServiceService = {
  syncTenant: {
    path: '/turnstyle.sync.v1.TenantSyncService/SyncTenant',
    requestStream: false,
    responseStream: false,
    requestType: server_sync_pb.SyncTenantRequest,
    responseType: server_sync_pb.SyncTenantResponse,
    requestSerialize: serialize_turnstyle_sync_v1_SyncTenantRequest,
    requestDeserialize: deserialize_turnstyle_sync_v1_SyncTenantRequest,
    responseSerialize: serialize_turnstyle_sync_v1_SyncTenantResponse,
    responseDeserialize: deserialize_turnstyle_sync_v1_SyncTenantResponse,
  },
  syncUser: {
    path: '/turnstyle.sync.v1.TenantSyncService/SyncUser',
    requestStream: false,
    responseStream: false,
    requestType: server_sync_pb.SyncUserRequest,
    responseType: server_sync_pb.SyncUserResponse,
    requestSerialize: serialize_turnstyle_sync_v1_SyncUserRequest,
    requestDeserialize: deserialize_turnstyle_sync_v1_SyncUserRequest,
    responseSerialize: serialize_turnstyle_sync_v1_SyncUserResponse,
    responseDeserialize: deserialize_turnstyle_sync_v1_SyncUserResponse,
  },
  syncMembership: {
    path: '/turnstyle.sync.v1.TenantSyncService/SyncMembership',
    requestStream: false,
    responseStream: false,
    requestType: server_sync_pb.SyncMembershipRequest,
    responseType: server_sync_pb.SyncMembershipResponse,
    requestSerialize: serialize_turnstyle_sync_v1_SyncMembershipRequest,
    requestDeserialize: deserialize_turnstyle_sync_v1_SyncMembershipRequest,
    responseSerialize: serialize_turnstyle_sync_v1_SyncMembershipResponse,
    responseDeserialize: deserialize_turnstyle_sync_v1_SyncMembershipResponse,
  },
  syncBuyer: {
    path: '/turnstyle.sync.v1.TenantSyncService/SyncBuyer',
    requestStream: false,
    responseStream: false,
    requestType: server_sync_pb.SyncBuyerRequest,
    responseType: server_sync_pb.SyncBuyerResponse,
    requestSerialize: serialize_turnstyle_sync_v1_SyncBuyerRequest,
    requestDeserialize: deserialize_turnstyle_sync_v1_SyncBuyerRequest,
    responseSerialize: serialize_turnstyle_sync_v1_SyncBuyerResponse,
    responseDeserialize: deserialize_turnstyle_sync_v1_SyncBuyerResponse,
  },
  // Ticket projections. Pushed by fulfillment-core when a ticket is
// issued, redeemed, or revoked. Scanner-ingest is the primary
// consumer (hot scan path needs a local row); box-office implements
// a no-op stub so the fan-out doesn't crash if fulfillment-core ever
// pushes tickets our way. No ticket projection is stored locally —
// box-office reads tickets on-demand via fulfillment-core RPCs.
syncTicket: {
    path: '/turnstyle.sync.v1.TenantSyncService/SyncTicket',
    requestStream: false,
    responseStream: false,
    requestType: server_sync_pb.SyncTicketRequest,
    responseType: server_sync_pb.SyncTicketResponse,
    requestSerialize: serialize_turnstyle_sync_v1_SyncTicketRequest,
    requestDeserialize: deserialize_turnstyle_sync_v1_SyncTicketRequest,
    responseSerialize: serialize_turnstyle_sync_v1_SyncTicketResponse,
    responseDeserialize: deserialize_turnstyle_sync_v1_SyncTicketResponse,
  },
};

exports.TenantSyncServiceClient = grpc.makeGenericClientConstructor(TenantSyncServiceService, 'TenantSyncService');
