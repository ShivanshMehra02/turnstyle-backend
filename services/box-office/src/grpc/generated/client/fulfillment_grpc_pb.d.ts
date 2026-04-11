// package: turnstyle.fulfillment.v1
// file: client/fulfillment.proto

/* tslint:disable */
/* eslint-disable */

import * as grpc from "@grpc/grpc-js";
import * as client_fulfillment_pb from "../client/fulfillment_pb";
import * as common_pb from "../common_pb";
import * as google_protobuf_struct_pb from "google-protobuf/google/protobuf/struct_pb";
import * as google_protobuf_timestamp_pb from "google-protobuf/google/protobuf/timestamp_pb";

interface IFulfillmentServiceService extends grpc.ServiceDefinition<grpc.UntypedServiceImplementation> {
    upsertEventInventory: IFulfillmentServiceService_IUpsertEventInventory;
    reserveHolds: IFulfillmentServiceService_IReserveHolds;
    releaseHolds: IFulfillmentServiceService_IReleaseHolds;
    confirmHolds: IFulfillmentServiceService_IConfirmHolds;
    issueTickets: IFulfillmentServiceService_IIssueTickets;
    revokeTickets: IFulfillmentServiceService_IRevokeTickets;
    getOrderFulfillmentState: IFulfillmentServiceService_IGetOrderFulfillmentState;
    listTicketsForOrder: IFulfillmentServiceService_IListTicketsForOrder;
    listAvailableSeats: IFulfillmentServiceService_IListAvailableSeats;
    validateTicketForRedemption: IFulfillmentServiceService_IValidateTicketForRedemption;
    recordRedemption: IFulfillmentServiceService_IRecordRedemption;
}

interface IFulfillmentServiceService_IUpsertEventInventory extends grpc.MethodDefinition<client_fulfillment_pb.UpsertEventInventoryRequest, client_fulfillment_pb.UpsertEventInventoryResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/UpsertEventInventory";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.UpsertEventInventoryRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.UpsertEventInventoryRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.UpsertEventInventoryResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.UpsertEventInventoryResponse>;
}
interface IFulfillmentServiceService_IReserveHolds extends grpc.MethodDefinition<client_fulfillment_pb.ReserveHoldsRequest, client_fulfillment_pb.ReserveHoldsResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/ReserveHolds";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.ReserveHoldsRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.ReserveHoldsRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.ReserveHoldsResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.ReserveHoldsResponse>;
}
interface IFulfillmentServiceService_IReleaseHolds extends grpc.MethodDefinition<client_fulfillment_pb.ReleaseHoldsRequest, client_fulfillment_pb.ReleaseHoldsResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/ReleaseHolds";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.ReleaseHoldsRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.ReleaseHoldsRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.ReleaseHoldsResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.ReleaseHoldsResponse>;
}
interface IFulfillmentServiceService_IConfirmHolds extends grpc.MethodDefinition<client_fulfillment_pb.ConfirmHoldsRequest, client_fulfillment_pb.ConfirmHoldsResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/ConfirmHolds";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.ConfirmHoldsRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.ConfirmHoldsRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.ConfirmHoldsResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.ConfirmHoldsResponse>;
}
interface IFulfillmentServiceService_IIssueTickets extends grpc.MethodDefinition<client_fulfillment_pb.IssueTicketsRequest, client_fulfillment_pb.IssueTicketsResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/IssueTickets";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.IssueTicketsRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.IssueTicketsRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.IssueTicketsResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.IssueTicketsResponse>;
}
interface IFulfillmentServiceService_IRevokeTickets extends grpc.MethodDefinition<client_fulfillment_pb.RevokeTicketsRequest, client_fulfillment_pb.RevokeTicketsResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/RevokeTickets";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.RevokeTicketsRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.RevokeTicketsRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.RevokeTicketsResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.RevokeTicketsResponse>;
}
interface IFulfillmentServiceService_IGetOrderFulfillmentState extends grpc.MethodDefinition<client_fulfillment_pb.GetOrderFulfillmentStateRequest, client_fulfillment_pb.GetOrderFulfillmentStateResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/GetOrderFulfillmentState";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.GetOrderFulfillmentStateRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.GetOrderFulfillmentStateRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.GetOrderFulfillmentStateResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.GetOrderFulfillmentStateResponse>;
}
interface IFulfillmentServiceService_IListTicketsForOrder extends grpc.MethodDefinition<client_fulfillment_pb.ListTicketsForOrderRequest, client_fulfillment_pb.ListTicketsForOrderResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/ListTicketsForOrder";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.ListTicketsForOrderRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.ListTicketsForOrderRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.ListTicketsForOrderResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.ListTicketsForOrderResponse>;
}
interface IFulfillmentServiceService_IListAvailableSeats extends grpc.MethodDefinition<client_fulfillment_pb.ListAvailableSeatsRequest, client_fulfillment_pb.ListAvailableSeatsResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/ListAvailableSeats";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.ListAvailableSeatsRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.ListAvailableSeatsRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.ListAvailableSeatsResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.ListAvailableSeatsResponse>;
}
interface IFulfillmentServiceService_IValidateTicketForRedemption extends grpc.MethodDefinition<client_fulfillment_pb.ValidateTicketForRedemptionRequest, client_fulfillment_pb.ValidateTicketForRedemptionResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/ValidateTicketForRedemption";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.ValidateTicketForRedemptionRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.ValidateTicketForRedemptionRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.ValidateTicketForRedemptionResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.ValidateTicketForRedemptionResponse>;
}
interface IFulfillmentServiceService_IRecordRedemption extends grpc.MethodDefinition<client_fulfillment_pb.RecordRedemptionRequest, client_fulfillment_pb.RecordRedemptionResponse> {
    path: "/turnstyle.fulfillment.v1.FulfillmentService/RecordRedemption";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_fulfillment_pb.RecordRedemptionRequest>;
    requestDeserialize: grpc.deserialize<client_fulfillment_pb.RecordRedemptionRequest>;
    responseSerialize: grpc.serialize<client_fulfillment_pb.RecordRedemptionResponse>;
    responseDeserialize: grpc.deserialize<client_fulfillment_pb.RecordRedemptionResponse>;
}

export const FulfillmentServiceService: IFulfillmentServiceService;

export interface IFulfillmentServiceServer extends grpc.UntypedServiceImplementation {
    upsertEventInventory: grpc.handleUnaryCall<client_fulfillment_pb.UpsertEventInventoryRequest, client_fulfillment_pb.UpsertEventInventoryResponse>;
    reserveHolds: grpc.handleUnaryCall<client_fulfillment_pb.ReserveHoldsRequest, client_fulfillment_pb.ReserveHoldsResponse>;
    releaseHolds: grpc.handleUnaryCall<client_fulfillment_pb.ReleaseHoldsRequest, client_fulfillment_pb.ReleaseHoldsResponse>;
    confirmHolds: grpc.handleUnaryCall<client_fulfillment_pb.ConfirmHoldsRequest, client_fulfillment_pb.ConfirmHoldsResponse>;
    issueTickets: grpc.handleUnaryCall<client_fulfillment_pb.IssueTicketsRequest, client_fulfillment_pb.IssueTicketsResponse>;
    revokeTickets: grpc.handleUnaryCall<client_fulfillment_pb.RevokeTicketsRequest, client_fulfillment_pb.RevokeTicketsResponse>;
    getOrderFulfillmentState: grpc.handleUnaryCall<client_fulfillment_pb.GetOrderFulfillmentStateRequest, client_fulfillment_pb.GetOrderFulfillmentStateResponse>;
    listTicketsForOrder: grpc.handleUnaryCall<client_fulfillment_pb.ListTicketsForOrderRequest, client_fulfillment_pb.ListTicketsForOrderResponse>;
    listAvailableSeats: grpc.handleUnaryCall<client_fulfillment_pb.ListAvailableSeatsRequest, client_fulfillment_pb.ListAvailableSeatsResponse>;
    validateTicketForRedemption: grpc.handleUnaryCall<client_fulfillment_pb.ValidateTicketForRedemptionRequest, client_fulfillment_pb.ValidateTicketForRedemptionResponse>;
    recordRedemption: grpc.handleUnaryCall<client_fulfillment_pb.RecordRedemptionRequest, client_fulfillment_pb.RecordRedemptionResponse>;
}

export interface IFulfillmentServiceClient {
    upsertEventInventory(request: client_fulfillment_pb.UpsertEventInventoryRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.UpsertEventInventoryResponse) => void): grpc.ClientUnaryCall;
    upsertEventInventory(request: client_fulfillment_pb.UpsertEventInventoryRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.UpsertEventInventoryResponse) => void): grpc.ClientUnaryCall;
    upsertEventInventory(request: client_fulfillment_pb.UpsertEventInventoryRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.UpsertEventInventoryResponse) => void): grpc.ClientUnaryCall;
    reserveHolds(request: client_fulfillment_pb.ReserveHoldsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReserveHoldsResponse) => void): grpc.ClientUnaryCall;
    reserveHolds(request: client_fulfillment_pb.ReserveHoldsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReserveHoldsResponse) => void): grpc.ClientUnaryCall;
    reserveHolds(request: client_fulfillment_pb.ReserveHoldsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReserveHoldsResponse) => void): grpc.ClientUnaryCall;
    releaseHolds(request: client_fulfillment_pb.ReleaseHoldsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReleaseHoldsResponse) => void): grpc.ClientUnaryCall;
    releaseHolds(request: client_fulfillment_pb.ReleaseHoldsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReleaseHoldsResponse) => void): grpc.ClientUnaryCall;
    releaseHolds(request: client_fulfillment_pb.ReleaseHoldsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReleaseHoldsResponse) => void): grpc.ClientUnaryCall;
    confirmHolds(request: client_fulfillment_pb.ConfirmHoldsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ConfirmHoldsResponse) => void): grpc.ClientUnaryCall;
    confirmHolds(request: client_fulfillment_pb.ConfirmHoldsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ConfirmHoldsResponse) => void): grpc.ClientUnaryCall;
    confirmHolds(request: client_fulfillment_pb.ConfirmHoldsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ConfirmHoldsResponse) => void): grpc.ClientUnaryCall;
    issueTickets(request: client_fulfillment_pb.IssueTicketsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.IssueTicketsResponse) => void): grpc.ClientUnaryCall;
    issueTickets(request: client_fulfillment_pb.IssueTicketsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.IssueTicketsResponse) => void): grpc.ClientUnaryCall;
    issueTickets(request: client_fulfillment_pb.IssueTicketsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.IssueTicketsResponse) => void): grpc.ClientUnaryCall;
    revokeTickets(request: client_fulfillment_pb.RevokeTicketsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RevokeTicketsResponse) => void): grpc.ClientUnaryCall;
    revokeTickets(request: client_fulfillment_pb.RevokeTicketsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RevokeTicketsResponse) => void): grpc.ClientUnaryCall;
    revokeTickets(request: client_fulfillment_pb.RevokeTicketsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RevokeTicketsResponse) => void): grpc.ClientUnaryCall;
    getOrderFulfillmentState(request: client_fulfillment_pb.GetOrderFulfillmentStateRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.GetOrderFulfillmentStateResponse) => void): grpc.ClientUnaryCall;
    getOrderFulfillmentState(request: client_fulfillment_pb.GetOrderFulfillmentStateRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.GetOrderFulfillmentStateResponse) => void): grpc.ClientUnaryCall;
    getOrderFulfillmentState(request: client_fulfillment_pb.GetOrderFulfillmentStateRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.GetOrderFulfillmentStateResponse) => void): grpc.ClientUnaryCall;
    listTicketsForOrder(request: client_fulfillment_pb.ListTicketsForOrderRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListTicketsForOrderResponse) => void): grpc.ClientUnaryCall;
    listTicketsForOrder(request: client_fulfillment_pb.ListTicketsForOrderRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListTicketsForOrderResponse) => void): grpc.ClientUnaryCall;
    listTicketsForOrder(request: client_fulfillment_pb.ListTicketsForOrderRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListTicketsForOrderResponse) => void): grpc.ClientUnaryCall;
    listAvailableSeats(request: client_fulfillment_pb.ListAvailableSeatsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListAvailableSeatsResponse) => void): grpc.ClientUnaryCall;
    listAvailableSeats(request: client_fulfillment_pb.ListAvailableSeatsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListAvailableSeatsResponse) => void): grpc.ClientUnaryCall;
    listAvailableSeats(request: client_fulfillment_pb.ListAvailableSeatsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListAvailableSeatsResponse) => void): grpc.ClientUnaryCall;
    validateTicketForRedemption(request: client_fulfillment_pb.ValidateTicketForRedemptionRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ValidateTicketForRedemptionResponse) => void): grpc.ClientUnaryCall;
    validateTicketForRedemption(request: client_fulfillment_pb.ValidateTicketForRedemptionRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ValidateTicketForRedemptionResponse) => void): grpc.ClientUnaryCall;
    validateTicketForRedemption(request: client_fulfillment_pb.ValidateTicketForRedemptionRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ValidateTicketForRedemptionResponse) => void): grpc.ClientUnaryCall;
    recordRedemption(request: client_fulfillment_pb.RecordRedemptionRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RecordRedemptionResponse) => void): grpc.ClientUnaryCall;
    recordRedemption(request: client_fulfillment_pb.RecordRedemptionRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RecordRedemptionResponse) => void): grpc.ClientUnaryCall;
    recordRedemption(request: client_fulfillment_pb.RecordRedemptionRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RecordRedemptionResponse) => void): grpc.ClientUnaryCall;
}

export class FulfillmentServiceClient extends grpc.Client implements IFulfillmentServiceClient {
    constructor(address: string, credentials: grpc.ChannelCredentials, options?: Partial<grpc.ClientOptions>);
    public upsertEventInventory(request: client_fulfillment_pb.UpsertEventInventoryRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.UpsertEventInventoryResponse) => void): grpc.ClientUnaryCall;
    public upsertEventInventory(request: client_fulfillment_pb.UpsertEventInventoryRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.UpsertEventInventoryResponse) => void): grpc.ClientUnaryCall;
    public upsertEventInventory(request: client_fulfillment_pb.UpsertEventInventoryRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.UpsertEventInventoryResponse) => void): grpc.ClientUnaryCall;
    public reserveHolds(request: client_fulfillment_pb.ReserveHoldsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReserveHoldsResponse) => void): grpc.ClientUnaryCall;
    public reserveHolds(request: client_fulfillment_pb.ReserveHoldsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReserveHoldsResponse) => void): grpc.ClientUnaryCall;
    public reserveHolds(request: client_fulfillment_pb.ReserveHoldsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReserveHoldsResponse) => void): grpc.ClientUnaryCall;
    public releaseHolds(request: client_fulfillment_pb.ReleaseHoldsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReleaseHoldsResponse) => void): grpc.ClientUnaryCall;
    public releaseHolds(request: client_fulfillment_pb.ReleaseHoldsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReleaseHoldsResponse) => void): grpc.ClientUnaryCall;
    public releaseHolds(request: client_fulfillment_pb.ReleaseHoldsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ReleaseHoldsResponse) => void): grpc.ClientUnaryCall;
    public confirmHolds(request: client_fulfillment_pb.ConfirmHoldsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ConfirmHoldsResponse) => void): grpc.ClientUnaryCall;
    public confirmHolds(request: client_fulfillment_pb.ConfirmHoldsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ConfirmHoldsResponse) => void): grpc.ClientUnaryCall;
    public confirmHolds(request: client_fulfillment_pb.ConfirmHoldsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ConfirmHoldsResponse) => void): grpc.ClientUnaryCall;
    public issueTickets(request: client_fulfillment_pb.IssueTicketsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.IssueTicketsResponse) => void): grpc.ClientUnaryCall;
    public issueTickets(request: client_fulfillment_pb.IssueTicketsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.IssueTicketsResponse) => void): grpc.ClientUnaryCall;
    public issueTickets(request: client_fulfillment_pb.IssueTicketsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.IssueTicketsResponse) => void): grpc.ClientUnaryCall;
    public revokeTickets(request: client_fulfillment_pb.RevokeTicketsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RevokeTicketsResponse) => void): grpc.ClientUnaryCall;
    public revokeTickets(request: client_fulfillment_pb.RevokeTicketsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RevokeTicketsResponse) => void): grpc.ClientUnaryCall;
    public revokeTickets(request: client_fulfillment_pb.RevokeTicketsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RevokeTicketsResponse) => void): grpc.ClientUnaryCall;
    public getOrderFulfillmentState(request: client_fulfillment_pb.GetOrderFulfillmentStateRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.GetOrderFulfillmentStateResponse) => void): grpc.ClientUnaryCall;
    public getOrderFulfillmentState(request: client_fulfillment_pb.GetOrderFulfillmentStateRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.GetOrderFulfillmentStateResponse) => void): grpc.ClientUnaryCall;
    public getOrderFulfillmentState(request: client_fulfillment_pb.GetOrderFulfillmentStateRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.GetOrderFulfillmentStateResponse) => void): grpc.ClientUnaryCall;
    public listTicketsForOrder(request: client_fulfillment_pb.ListTicketsForOrderRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListTicketsForOrderResponse) => void): grpc.ClientUnaryCall;
    public listTicketsForOrder(request: client_fulfillment_pb.ListTicketsForOrderRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListTicketsForOrderResponse) => void): grpc.ClientUnaryCall;
    public listTicketsForOrder(request: client_fulfillment_pb.ListTicketsForOrderRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListTicketsForOrderResponse) => void): grpc.ClientUnaryCall;
    public listAvailableSeats(request: client_fulfillment_pb.ListAvailableSeatsRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListAvailableSeatsResponse) => void): grpc.ClientUnaryCall;
    public listAvailableSeats(request: client_fulfillment_pb.ListAvailableSeatsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListAvailableSeatsResponse) => void): grpc.ClientUnaryCall;
    public listAvailableSeats(request: client_fulfillment_pb.ListAvailableSeatsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ListAvailableSeatsResponse) => void): grpc.ClientUnaryCall;
    public validateTicketForRedemption(request: client_fulfillment_pb.ValidateTicketForRedemptionRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ValidateTicketForRedemptionResponse) => void): grpc.ClientUnaryCall;
    public validateTicketForRedemption(request: client_fulfillment_pb.ValidateTicketForRedemptionRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ValidateTicketForRedemptionResponse) => void): grpc.ClientUnaryCall;
    public validateTicketForRedemption(request: client_fulfillment_pb.ValidateTicketForRedemptionRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.ValidateTicketForRedemptionResponse) => void): grpc.ClientUnaryCall;
    public recordRedemption(request: client_fulfillment_pb.RecordRedemptionRequest, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RecordRedemptionResponse) => void): grpc.ClientUnaryCall;
    public recordRedemption(request: client_fulfillment_pb.RecordRedemptionRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RecordRedemptionResponse) => void): grpc.ClientUnaryCall;
    public recordRedemption(request: client_fulfillment_pb.RecordRedemptionRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_fulfillment_pb.RecordRedemptionResponse) => void): grpc.ClientUnaryCall;
}
