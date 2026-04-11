// package: turnstyle.sync.v1
// file: server/sync.proto

/* tslint:disable */
/* eslint-disable */

import * as grpc from "@grpc/grpc-js";
import * as server_sync_pb from "../server/sync_pb";
import * as common_pb from "../common_pb";
import * as google_protobuf_timestamp_pb from "google-protobuf/google/protobuf/timestamp_pb";

interface ITenantSyncServiceService extends grpc.ServiceDefinition<grpc.UntypedServiceImplementation> {
    syncTenant: ITenantSyncServiceService_ISyncTenant;
    syncUser: ITenantSyncServiceService_ISyncUser;
    syncMembership: ITenantSyncServiceService_ISyncMembership;
    syncBuyer: ITenantSyncServiceService_ISyncBuyer;
    syncTicket: ITenantSyncServiceService_ISyncTicket;
}

interface ITenantSyncServiceService_ISyncTenant extends grpc.MethodDefinition<server_sync_pb.SyncTenantRequest, server_sync_pb.SyncTenantResponse> {
    path: "/turnstyle.sync.v1.TenantSyncService/SyncTenant";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_sync_pb.SyncTenantRequest>;
    requestDeserialize: grpc.deserialize<server_sync_pb.SyncTenantRequest>;
    responseSerialize: grpc.serialize<server_sync_pb.SyncTenantResponse>;
    responseDeserialize: grpc.deserialize<server_sync_pb.SyncTenantResponse>;
}
interface ITenantSyncServiceService_ISyncUser extends grpc.MethodDefinition<server_sync_pb.SyncUserRequest, server_sync_pb.SyncUserResponse> {
    path: "/turnstyle.sync.v1.TenantSyncService/SyncUser";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_sync_pb.SyncUserRequest>;
    requestDeserialize: grpc.deserialize<server_sync_pb.SyncUserRequest>;
    responseSerialize: grpc.serialize<server_sync_pb.SyncUserResponse>;
    responseDeserialize: grpc.deserialize<server_sync_pb.SyncUserResponse>;
}
interface ITenantSyncServiceService_ISyncMembership extends grpc.MethodDefinition<server_sync_pb.SyncMembershipRequest, server_sync_pb.SyncMembershipResponse> {
    path: "/turnstyle.sync.v1.TenantSyncService/SyncMembership";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_sync_pb.SyncMembershipRequest>;
    requestDeserialize: grpc.deserialize<server_sync_pb.SyncMembershipRequest>;
    responseSerialize: grpc.serialize<server_sync_pb.SyncMembershipResponse>;
    responseDeserialize: grpc.deserialize<server_sync_pb.SyncMembershipResponse>;
}
interface ITenantSyncServiceService_ISyncBuyer extends grpc.MethodDefinition<server_sync_pb.SyncBuyerRequest, server_sync_pb.SyncBuyerResponse> {
    path: "/turnstyle.sync.v1.TenantSyncService/SyncBuyer";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_sync_pb.SyncBuyerRequest>;
    requestDeserialize: grpc.deserialize<server_sync_pb.SyncBuyerRequest>;
    responseSerialize: grpc.serialize<server_sync_pb.SyncBuyerResponse>;
    responseDeserialize: grpc.deserialize<server_sync_pb.SyncBuyerResponse>;
}
interface ITenantSyncServiceService_ISyncTicket extends grpc.MethodDefinition<server_sync_pb.SyncTicketRequest, server_sync_pb.SyncTicketResponse> {
    path: "/turnstyle.sync.v1.TenantSyncService/SyncTicket";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_sync_pb.SyncTicketRequest>;
    requestDeserialize: grpc.deserialize<server_sync_pb.SyncTicketRequest>;
    responseSerialize: grpc.serialize<server_sync_pb.SyncTicketResponse>;
    responseDeserialize: grpc.deserialize<server_sync_pb.SyncTicketResponse>;
}

export const TenantSyncServiceService: ITenantSyncServiceService;

export interface ITenantSyncServiceServer extends grpc.UntypedServiceImplementation {
    syncTenant: grpc.handleUnaryCall<server_sync_pb.SyncTenantRequest, server_sync_pb.SyncTenantResponse>;
    syncUser: grpc.handleUnaryCall<server_sync_pb.SyncUserRequest, server_sync_pb.SyncUserResponse>;
    syncMembership: grpc.handleUnaryCall<server_sync_pb.SyncMembershipRequest, server_sync_pb.SyncMembershipResponse>;
    syncBuyer: grpc.handleUnaryCall<server_sync_pb.SyncBuyerRequest, server_sync_pb.SyncBuyerResponse>;
    syncTicket: grpc.handleUnaryCall<server_sync_pb.SyncTicketRequest, server_sync_pb.SyncTicketResponse>;
}

export interface ITenantSyncServiceClient {
    syncTenant(request: server_sync_pb.SyncTenantRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTenantResponse) => void): grpc.ClientUnaryCall;
    syncTenant(request: server_sync_pb.SyncTenantRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTenantResponse) => void): grpc.ClientUnaryCall;
    syncTenant(request: server_sync_pb.SyncTenantRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTenantResponse) => void): grpc.ClientUnaryCall;
    syncUser(request: server_sync_pb.SyncUserRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncUserResponse) => void): grpc.ClientUnaryCall;
    syncUser(request: server_sync_pb.SyncUserRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncUserResponse) => void): grpc.ClientUnaryCall;
    syncUser(request: server_sync_pb.SyncUserRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncUserResponse) => void): grpc.ClientUnaryCall;
    syncMembership(request: server_sync_pb.SyncMembershipRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncMembershipResponse) => void): grpc.ClientUnaryCall;
    syncMembership(request: server_sync_pb.SyncMembershipRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncMembershipResponse) => void): grpc.ClientUnaryCall;
    syncMembership(request: server_sync_pb.SyncMembershipRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncMembershipResponse) => void): grpc.ClientUnaryCall;
    syncBuyer(request: server_sync_pb.SyncBuyerRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncBuyerResponse) => void): grpc.ClientUnaryCall;
    syncBuyer(request: server_sync_pb.SyncBuyerRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncBuyerResponse) => void): grpc.ClientUnaryCall;
    syncBuyer(request: server_sync_pb.SyncBuyerRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncBuyerResponse) => void): grpc.ClientUnaryCall;
    syncTicket(request: server_sync_pb.SyncTicketRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTicketResponse) => void): grpc.ClientUnaryCall;
    syncTicket(request: server_sync_pb.SyncTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTicketResponse) => void): grpc.ClientUnaryCall;
    syncTicket(request: server_sync_pb.SyncTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTicketResponse) => void): grpc.ClientUnaryCall;
}

export class TenantSyncServiceClient extends grpc.Client implements ITenantSyncServiceClient {
    constructor(address: string, credentials: grpc.ChannelCredentials, options?: Partial<grpc.ClientOptions>);
    public syncTenant(request: server_sync_pb.SyncTenantRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTenantResponse) => void): grpc.ClientUnaryCall;
    public syncTenant(request: server_sync_pb.SyncTenantRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTenantResponse) => void): grpc.ClientUnaryCall;
    public syncTenant(request: server_sync_pb.SyncTenantRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTenantResponse) => void): grpc.ClientUnaryCall;
    public syncUser(request: server_sync_pb.SyncUserRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncUserResponse) => void): grpc.ClientUnaryCall;
    public syncUser(request: server_sync_pb.SyncUserRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncUserResponse) => void): grpc.ClientUnaryCall;
    public syncUser(request: server_sync_pb.SyncUserRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncUserResponse) => void): grpc.ClientUnaryCall;
    public syncMembership(request: server_sync_pb.SyncMembershipRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncMembershipResponse) => void): grpc.ClientUnaryCall;
    public syncMembership(request: server_sync_pb.SyncMembershipRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncMembershipResponse) => void): grpc.ClientUnaryCall;
    public syncMembership(request: server_sync_pb.SyncMembershipRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncMembershipResponse) => void): grpc.ClientUnaryCall;
    public syncBuyer(request: server_sync_pb.SyncBuyerRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncBuyerResponse) => void): grpc.ClientUnaryCall;
    public syncBuyer(request: server_sync_pb.SyncBuyerRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncBuyerResponse) => void): grpc.ClientUnaryCall;
    public syncBuyer(request: server_sync_pb.SyncBuyerRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncBuyerResponse) => void): grpc.ClientUnaryCall;
    public syncTicket(request: server_sync_pb.SyncTicketRequest, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTicketResponse) => void): grpc.ClientUnaryCall;
    public syncTicket(request: server_sync_pb.SyncTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTicketResponse) => void): grpc.ClientUnaryCall;
    public syncTicket(request: server_sync_pb.SyncTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_sync_pb.SyncTicketResponse) => void): grpc.ClientUnaryCall;
}
