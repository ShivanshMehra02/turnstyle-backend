// GENERATED CODE -- DO NOT EDIT!

'use strict';
var grpc = require('@grpc/grpc-js');
var client_support_pb = require('../client/support_pb.js');
var common_pb = require('../common_pb.js');
var google_protobuf_timestamp_pb = require('google-protobuf/google/protobuf/timestamp_pb.js');

function serialize_turnstyle_support_v1_AddCommentRequest(arg) {
  if (!(arg instanceof client_support_pb.AddCommentRequest)) {
    throw new Error('Expected argument of type turnstyle.support.v1.AddCommentRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_AddCommentRequest(buffer_arg) {
  return client_support_pb.AddCommentRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_AddCommentResponse(arg) {
  if (!(arg instanceof client_support_pb.AddCommentResponse)) {
    throw new Error('Expected argument of type turnstyle.support.v1.AddCommentResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_AddCommentResponse(buffer_arg) {
  return client_support_pb.AddCommentResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_AssignTicketRequest(arg) {
  if (!(arg instanceof client_support_pb.AssignTicketRequest)) {
    throw new Error('Expected argument of type turnstyle.support.v1.AssignTicketRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_AssignTicketRequest(buffer_arg) {
  return client_support_pb.AssignTicketRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_AssignTicketResponse(arg) {
  if (!(arg instanceof client_support_pb.AssignTicketResponse)) {
    throw new Error('Expected argument of type turnstyle.support.v1.AssignTicketResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_AssignTicketResponse(buffer_arg) {
  return client_support_pb.AssignTicketResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_FileTicketRequest(arg) {
  if (!(arg instanceof client_support_pb.FileTicketRequest)) {
    throw new Error('Expected argument of type turnstyle.support.v1.FileTicketRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_FileTicketRequest(buffer_arg) {
  return client_support_pb.FileTicketRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_FileTicketResponse(arg) {
  if (!(arg instanceof client_support_pb.FileTicketResponse)) {
    throw new Error('Expected argument of type turnstyle.support.v1.FileTicketResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_FileTicketResponse(buffer_arg) {
  return client_support_pb.FileTicketResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_GetTicketRequest(arg) {
  if (!(arg instanceof client_support_pb.GetTicketRequest)) {
    throw new Error('Expected argument of type turnstyle.support.v1.GetTicketRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_GetTicketRequest(buffer_arg) {
  return client_support_pb.GetTicketRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_GetTicketResponse(arg) {
  if (!(arg instanceof client_support_pb.GetTicketResponse)) {
    throw new Error('Expected argument of type turnstyle.support.v1.GetTicketResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_GetTicketResponse(buffer_arg) {
  return client_support_pb.GetTicketResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_ListTicketEventsRequest(arg) {
  if (!(arg instanceof client_support_pb.ListTicketEventsRequest)) {
    throw new Error('Expected argument of type turnstyle.support.v1.ListTicketEventsRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_ListTicketEventsRequest(buffer_arg) {
  return client_support_pb.ListTicketEventsRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_ListTicketEventsResponse(arg) {
  if (!(arg instanceof client_support_pb.ListTicketEventsResponse)) {
    throw new Error('Expected argument of type turnstyle.support.v1.ListTicketEventsResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_ListTicketEventsResponse(buffer_arg) {
  return client_support_pb.ListTicketEventsResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_ListTicketsRequest(arg) {
  if (!(arg instanceof client_support_pb.ListTicketsRequest)) {
    throw new Error('Expected argument of type turnstyle.support.v1.ListTicketsRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_ListTicketsRequest(buffer_arg) {
  return client_support_pb.ListTicketsRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_ListTicketsResponse(arg) {
  if (!(arg instanceof client_support_pb.ListTicketsResponse)) {
    throw new Error('Expected argument of type turnstyle.support.v1.ListTicketsResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_ListTicketsResponse(buffer_arg) {
  return client_support_pb.ListTicketsResponse.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_UpdateTicketStatusRequest(arg) {
  if (!(arg instanceof client_support_pb.UpdateTicketStatusRequest)) {
    throw new Error('Expected argument of type turnstyle.support.v1.UpdateTicketStatusRequest');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_UpdateTicketStatusRequest(buffer_arg) {
  return client_support_pb.UpdateTicketStatusRequest.deserializeBinary(new Uint8Array(buffer_arg));
}

function serialize_turnstyle_support_v1_UpdateTicketStatusResponse(arg) {
  if (!(arg instanceof client_support_pb.UpdateTicketStatusResponse)) {
    throw new Error('Expected argument of type turnstyle.support.v1.UpdateTicketStatusResponse');
  }
  return Buffer.from(arg.serializeBinary());
}

function deserialize_turnstyle_support_v1_UpdateTicketStatusResponse(buffer_arg) {
  return client_support_pb.UpdateTicketStatusResponse.deserializeBinary(new Uint8Array(buffer_arg));
}


// SupportService is owned by support-core. It has two distinct roles:
//
//  1. User-facing support tickets (buyer complaints, agent workflows).
//  2. System-of-last-resort for failures elsewhere in the platform.
//     When the order saga exhausts retries on `pending_resolution`, or
//     when a refund fails, or when tenant provisioning fails, the
//     offending service files a ticket here. This is why support-core
//     MUST be first in the state-sync bootstrap chain — it is the
//     fallback for when the rest of the chain breaks.
//
// See backend/docs/architecture/STATE_SYNC.md and
// backend/docs/architecture/ORDER_SAGA.md.
var SupportServiceService = exports.SupportServiceService = {
  fileTicket: {
    path: '/turnstyle.support.v1.SupportService/FileTicket',
    requestStream: false,
    responseStream: false,
    requestType: client_support_pb.FileTicketRequest,
    responseType: client_support_pb.FileTicketResponse,
    requestSerialize: serialize_turnstyle_support_v1_FileTicketRequest,
    requestDeserialize: deserialize_turnstyle_support_v1_FileTicketRequest,
    responseSerialize: serialize_turnstyle_support_v1_FileTicketResponse,
    responseDeserialize: deserialize_turnstyle_support_v1_FileTicketResponse,
  },
  getTicket: {
    path: '/turnstyle.support.v1.SupportService/GetTicket',
    requestStream: false,
    responseStream: false,
    requestType: client_support_pb.GetTicketRequest,
    responseType: client_support_pb.GetTicketResponse,
    requestSerialize: serialize_turnstyle_support_v1_GetTicketRequest,
    requestDeserialize: deserialize_turnstyle_support_v1_GetTicketRequest,
    responseSerialize: serialize_turnstyle_support_v1_GetTicketResponse,
    responseDeserialize: deserialize_turnstyle_support_v1_GetTicketResponse,
  },
  updateTicketStatus: {
    path: '/turnstyle.support.v1.SupportService/UpdateTicketStatus',
    requestStream: false,
    responseStream: false,
    requestType: client_support_pb.UpdateTicketStatusRequest,
    responseType: client_support_pb.UpdateTicketStatusResponse,
    requestSerialize: serialize_turnstyle_support_v1_UpdateTicketStatusRequest,
    requestDeserialize: deserialize_turnstyle_support_v1_UpdateTicketStatusRequest,
    responseSerialize: serialize_turnstyle_support_v1_UpdateTicketStatusResponse,
    responseDeserialize: deserialize_turnstyle_support_v1_UpdateTicketStatusResponse,
  },
  assignTicket: {
    path: '/turnstyle.support.v1.SupportService/AssignTicket',
    requestStream: false,
    responseStream: false,
    requestType: client_support_pb.AssignTicketRequest,
    responseType: client_support_pb.AssignTicketResponse,
    requestSerialize: serialize_turnstyle_support_v1_AssignTicketRequest,
    requestDeserialize: deserialize_turnstyle_support_v1_AssignTicketRequest,
    responseSerialize: serialize_turnstyle_support_v1_AssignTicketResponse,
    responseDeserialize: deserialize_turnstyle_support_v1_AssignTicketResponse,
  },
  addComment: {
    path: '/turnstyle.support.v1.SupportService/AddComment',
    requestStream: false,
    responseStream: false,
    requestType: client_support_pb.AddCommentRequest,
    responseType: client_support_pb.AddCommentResponse,
    requestSerialize: serialize_turnstyle_support_v1_AddCommentRequest,
    requestDeserialize: deserialize_turnstyle_support_v1_AddCommentRequest,
    responseSerialize: serialize_turnstyle_support_v1_AddCommentResponse,
    responseDeserialize: deserialize_turnstyle_support_v1_AddCommentResponse,
  },
  listTickets: {
    path: '/turnstyle.support.v1.SupportService/ListTickets',
    requestStream: false,
    responseStream: false,
    requestType: client_support_pb.ListTicketsRequest,
    responseType: client_support_pb.ListTicketsResponse,
    requestSerialize: serialize_turnstyle_support_v1_ListTicketsRequest,
    requestDeserialize: deserialize_turnstyle_support_v1_ListTicketsRequest,
    responseSerialize: serialize_turnstyle_support_v1_ListTicketsResponse,
    responseDeserialize: deserialize_turnstyle_support_v1_ListTicketsResponse,
  },
  listTicketEvents: {
    path: '/turnstyle.support.v1.SupportService/ListTicketEvents',
    requestStream: false,
    responseStream: false,
    requestType: client_support_pb.ListTicketEventsRequest,
    responseType: client_support_pb.ListTicketEventsResponse,
    requestSerialize: serialize_turnstyle_support_v1_ListTicketEventsRequest,
    requestDeserialize: deserialize_turnstyle_support_v1_ListTicketEventsRequest,
    responseSerialize: serialize_turnstyle_support_v1_ListTicketEventsResponse,
    responseDeserialize: deserialize_turnstyle_support_v1_ListTicketEventsResponse,
  },
};

exports.SupportServiceClient = grpc.makeGenericClientConstructor(SupportServiceService, 'SupportService');
