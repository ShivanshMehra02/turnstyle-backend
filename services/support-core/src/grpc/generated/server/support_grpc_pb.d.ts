// package: turnstyle.support.v1
// file: server/support.proto

/* tslint:disable */
/* eslint-disable */

import * as grpc from "@grpc/grpc-js";
import * as server_support_pb from "../server/support_pb";
import * as common_pb from "../common_pb";
import * as google_protobuf_timestamp_pb from "google-protobuf/google/protobuf/timestamp_pb";

interface ISupportServiceService extends grpc.ServiceDefinition<grpc.UntypedServiceImplementation> {
    fileTicket: ISupportServiceService_IFileTicket;
    getTicket: ISupportServiceService_IGetTicket;
    updateTicketStatus: ISupportServiceService_IUpdateTicketStatus;
    assignTicket: ISupportServiceService_IAssignTicket;
    addComment: ISupportServiceService_IAddComment;
    listTickets: ISupportServiceService_IListTickets;
    listTicketEvents: ISupportServiceService_IListTicketEvents;
}

interface ISupportServiceService_IFileTicket extends grpc.MethodDefinition<server_support_pb.FileTicketRequest, server_support_pb.FileTicketResponse> {
    path: "/turnstyle.support.v1.SupportService/FileTicket";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_support_pb.FileTicketRequest>;
    requestDeserialize: grpc.deserialize<server_support_pb.FileTicketRequest>;
    responseSerialize: grpc.serialize<server_support_pb.FileTicketResponse>;
    responseDeserialize: grpc.deserialize<server_support_pb.FileTicketResponse>;
}
interface ISupportServiceService_IGetTicket extends grpc.MethodDefinition<server_support_pb.GetTicketRequest, server_support_pb.GetTicketResponse> {
    path: "/turnstyle.support.v1.SupportService/GetTicket";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_support_pb.GetTicketRequest>;
    requestDeserialize: grpc.deserialize<server_support_pb.GetTicketRequest>;
    responseSerialize: grpc.serialize<server_support_pb.GetTicketResponse>;
    responseDeserialize: grpc.deserialize<server_support_pb.GetTicketResponse>;
}
interface ISupportServiceService_IUpdateTicketStatus extends grpc.MethodDefinition<server_support_pb.UpdateTicketStatusRequest, server_support_pb.UpdateTicketStatusResponse> {
    path: "/turnstyle.support.v1.SupportService/UpdateTicketStatus";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_support_pb.UpdateTicketStatusRequest>;
    requestDeserialize: grpc.deserialize<server_support_pb.UpdateTicketStatusRequest>;
    responseSerialize: grpc.serialize<server_support_pb.UpdateTicketStatusResponse>;
    responseDeserialize: grpc.deserialize<server_support_pb.UpdateTicketStatusResponse>;
}
interface ISupportServiceService_IAssignTicket extends grpc.MethodDefinition<server_support_pb.AssignTicketRequest, server_support_pb.AssignTicketResponse> {
    path: "/turnstyle.support.v1.SupportService/AssignTicket";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_support_pb.AssignTicketRequest>;
    requestDeserialize: grpc.deserialize<server_support_pb.AssignTicketRequest>;
    responseSerialize: grpc.serialize<server_support_pb.AssignTicketResponse>;
    responseDeserialize: grpc.deserialize<server_support_pb.AssignTicketResponse>;
}
interface ISupportServiceService_IAddComment extends grpc.MethodDefinition<server_support_pb.AddCommentRequest, server_support_pb.AddCommentResponse> {
    path: "/turnstyle.support.v1.SupportService/AddComment";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_support_pb.AddCommentRequest>;
    requestDeserialize: grpc.deserialize<server_support_pb.AddCommentRequest>;
    responseSerialize: grpc.serialize<server_support_pb.AddCommentResponse>;
    responseDeserialize: grpc.deserialize<server_support_pb.AddCommentResponse>;
}
interface ISupportServiceService_IListTickets extends grpc.MethodDefinition<server_support_pb.ListTicketsRequest, server_support_pb.ListTicketsResponse> {
    path: "/turnstyle.support.v1.SupportService/ListTickets";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_support_pb.ListTicketsRequest>;
    requestDeserialize: grpc.deserialize<server_support_pb.ListTicketsRequest>;
    responseSerialize: grpc.serialize<server_support_pb.ListTicketsResponse>;
    responseDeserialize: grpc.deserialize<server_support_pb.ListTicketsResponse>;
}
interface ISupportServiceService_IListTicketEvents extends grpc.MethodDefinition<server_support_pb.ListTicketEventsRequest, server_support_pb.ListTicketEventsResponse> {
    path: "/turnstyle.support.v1.SupportService/ListTicketEvents";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<server_support_pb.ListTicketEventsRequest>;
    requestDeserialize: grpc.deserialize<server_support_pb.ListTicketEventsRequest>;
    responseSerialize: grpc.serialize<server_support_pb.ListTicketEventsResponse>;
    responseDeserialize: grpc.deserialize<server_support_pb.ListTicketEventsResponse>;
}

export const SupportServiceService: ISupportServiceService;

export interface ISupportServiceServer extends grpc.UntypedServiceImplementation {
    fileTicket: grpc.handleUnaryCall<server_support_pb.FileTicketRequest, server_support_pb.FileTicketResponse>;
    getTicket: grpc.handleUnaryCall<server_support_pb.GetTicketRequest, server_support_pb.GetTicketResponse>;
    updateTicketStatus: grpc.handleUnaryCall<server_support_pb.UpdateTicketStatusRequest, server_support_pb.UpdateTicketStatusResponse>;
    assignTicket: grpc.handleUnaryCall<server_support_pb.AssignTicketRequest, server_support_pb.AssignTicketResponse>;
    addComment: grpc.handleUnaryCall<server_support_pb.AddCommentRequest, server_support_pb.AddCommentResponse>;
    listTickets: grpc.handleUnaryCall<server_support_pb.ListTicketsRequest, server_support_pb.ListTicketsResponse>;
    listTicketEvents: grpc.handleUnaryCall<server_support_pb.ListTicketEventsRequest, server_support_pb.ListTicketEventsResponse>;
}

export interface ISupportServiceClient {
    fileTicket(request: server_support_pb.FileTicketRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    fileTicket(request: server_support_pb.FileTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    fileTicket(request: server_support_pb.FileTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    getTicket(request: server_support_pb.GetTicketRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    getTicket(request: server_support_pb.GetTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    getTicket(request: server_support_pb.GetTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    updateTicketStatus(request: server_support_pb.UpdateTicketStatusRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    updateTicketStatus(request: server_support_pb.UpdateTicketStatusRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    updateTicketStatus(request: server_support_pb.UpdateTicketStatusRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    assignTicket(request: server_support_pb.AssignTicketRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    assignTicket(request: server_support_pb.AssignTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    assignTicket(request: server_support_pb.AssignTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    addComment(request: server_support_pb.AddCommentRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    addComment(request: server_support_pb.AddCommentRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    addComment(request: server_support_pb.AddCommentRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    listTickets(request: server_support_pb.ListTicketsRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    listTickets(request: server_support_pb.ListTicketsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    listTickets(request: server_support_pb.ListTicketsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    listTicketEvents(request: server_support_pb.ListTicketEventsRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
    listTicketEvents(request: server_support_pb.ListTicketEventsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
    listTicketEvents(request: server_support_pb.ListTicketEventsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
}

export class SupportServiceClient extends grpc.Client implements ISupportServiceClient {
    constructor(address: string, credentials: grpc.ChannelCredentials, options?: Partial<grpc.ClientOptions>);
    public fileTicket(request: server_support_pb.FileTicketRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    public fileTicket(request: server_support_pb.FileTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    public fileTicket(request: server_support_pb.FileTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    public getTicket(request: server_support_pb.GetTicketRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    public getTicket(request: server_support_pb.GetTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    public getTicket(request: server_support_pb.GetTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    public updateTicketStatus(request: server_support_pb.UpdateTicketStatusRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    public updateTicketStatus(request: server_support_pb.UpdateTicketStatusRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    public updateTicketStatus(request: server_support_pb.UpdateTicketStatusRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    public assignTicket(request: server_support_pb.AssignTicketRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    public assignTicket(request: server_support_pb.AssignTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    public assignTicket(request: server_support_pb.AssignTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    public addComment(request: server_support_pb.AddCommentRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    public addComment(request: server_support_pb.AddCommentRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    public addComment(request: server_support_pb.AddCommentRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    public listTickets(request: server_support_pb.ListTicketsRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    public listTickets(request: server_support_pb.ListTicketsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    public listTickets(request: server_support_pb.ListTicketsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    public listTicketEvents(request: server_support_pb.ListTicketEventsRequest, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
    public listTicketEvents(request: server_support_pb.ListTicketEventsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
    public listTicketEvents(request: server_support_pb.ListTicketEventsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: server_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
}
