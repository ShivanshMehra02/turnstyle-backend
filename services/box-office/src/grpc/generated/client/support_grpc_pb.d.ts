// package: turnstyle.support.v1
// file: client/support.proto

/* tslint:disable */
/* eslint-disable */

import * as grpc from "@grpc/grpc-js";
import * as client_support_pb from "../client/support_pb";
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

interface ISupportServiceService_IFileTicket extends grpc.MethodDefinition<client_support_pb.FileTicketRequest, client_support_pb.FileTicketResponse> {
    path: "/turnstyle.support.v1.SupportService/FileTicket";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_support_pb.FileTicketRequest>;
    requestDeserialize: grpc.deserialize<client_support_pb.FileTicketRequest>;
    responseSerialize: grpc.serialize<client_support_pb.FileTicketResponse>;
    responseDeserialize: grpc.deserialize<client_support_pb.FileTicketResponse>;
}
interface ISupportServiceService_IGetTicket extends grpc.MethodDefinition<client_support_pb.GetTicketRequest, client_support_pb.GetTicketResponse> {
    path: "/turnstyle.support.v1.SupportService/GetTicket";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_support_pb.GetTicketRequest>;
    requestDeserialize: grpc.deserialize<client_support_pb.GetTicketRequest>;
    responseSerialize: grpc.serialize<client_support_pb.GetTicketResponse>;
    responseDeserialize: grpc.deserialize<client_support_pb.GetTicketResponse>;
}
interface ISupportServiceService_IUpdateTicketStatus extends grpc.MethodDefinition<client_support_pb.UpdateTicketStatusRequest, client_support_pb.UpdateTicketStatusResponse> {
    path: "/turnstyle.support.v1.SupportService/UpdateTicketStatus";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_support_pb.UpdateTicketStatusRequest>;
    requestDeserialize: grpc.deserialize<client_support_pb.UpdateTicketStatusRequest>;
    responseSerialize: grpc.serialize<client_support_pb.UpdateTicketStatusResponse>;
    responseDeserialize: grpc.deserialize<client_support_pb.UpdateTicketStatusResponse>;
}
interface ISupportServiceService_IAssignTicket extends grpc.MethodDefinition<client_support_pb.AssignTicketRequest, client_support_pb.AssignTicketResponse> {
    path: "/turnstyle.support.v1.SupportService/AssignTicket";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_support_pb.AssignTicketRequest>;
    requestDeserialize: grpc.deserialize<client_support_pb.AssignTicketRequest>;
    responseSerialize: grpc.serialize<client_support_pb.AssignTicketResponse>;
    responseDeserialize: grpc.deserialize<client_support_pb.AssignTicketResponse>;
}
interface ISupportServiceService_IAddComment extends grpc.MethodDefinition<client_support_pb.AddCommentRequest, client_support_pb.AddCommentResponse> {
    path: "/turnstyle.support.v1.SupportService/AddComment";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_support_pb.AddCommentRequest>;
    requestDeserialize: grpc.deserialize<client_support_pb.AddCommentRequest>;
    responseSerialize: grpc.serialize<client_support_pb.AddCommentResponse>;
    responseDeserialize: grpc.deserialize<client_support_pb.AddCommentResponse>;
}
interface ISupportServiceService_IListTickets extends grpc.MethodDefinition<client_support_pb.ListTicketsRequest, client_support_pb.ListTicketsResponse> {
    path: "/turnstyle.support.v1.SupportService/ListTickets";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_support_pb.ListTicketsRequest>;
    requestDeserialize: grpc.deserialize<client_support_pb.ListTicketsRequest>;
    responseSerialize: grpc.serialize<client_support_pb.ListTicketsResponse>;
    responseDeserialize: grpc.deserialize<client_support_pb.ListTicketsResponse>;
}
interface ISupportServiceService_IListTicketEvents extends grpc.MethodDefinition<client_support_pb.ListTicketEventsRequest, client_support_pb.ListTicketEventsResponse> {
    path: "/turnstyle.support.v1.SupportService/ListTicketEvents";
    requestStream: false;
    responseStream: false;
    requestSerialize: grpc.serialize<client_support_pb.ListTicketEventsRequest>;
    requestDeserialize: grpc.deserialize<client_support_pb.ListTicketEventsRequest>;
    responseSerialize: grpc.serialize<client_support_pb.ListTicketEventsResponse>;
    responseDeserialize: grpc.deserialize<client_support_pb.ListTicketEventsResponse>;
}

export const SupportServiceService: ISupportServiceService;

export interface ISupportServiceServer extends grpc.UntypedServiceImplementation {
    fileTicket: grpc.handleUnaryCall<client_support_pb.FileTicketRequest, client_support_pb.FileTicketResponse>;
    getTicket: grpc.handleUnaryCall<client_support_pb.GetTicketRequest, client_support_pb.GetTicketResponse>;
    updateTicketStatus: grpc.handleUnaryCall<client_support_pb.UpdateTicketStatusRequest, client_support_pb.UpdateTicketStatusResponse>;
    assignTicket: grpc.handleUnaryCall<client_support_pb.AssignTicketRequest, client_support_pb.AssignTicketResponse>;
    addComment: grpc.handleUnaryCall<client_support_pb.AddCommentRequest, client_support_pb.AddCommentResponse>;
    listTickets: grpc.handleUnaryCall<client_support_pb.ListTicketsRequest, client_support_pb.ListTicketsResponse>;
    listTicketEvents: grpc.handleUnaryCall<client_support_pb.ListTicketEventsRequest, client_support_pb.ListTicketEventsResponse>;
}

export interface ISupportServiceClient {
    fileTicket(request: client_support_pb.FileTicketRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    fileTicket(request: client_support_pb.FileTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    fileTicket(request: client_support_pb.FileTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    getTicket(request: client_support_pb.GetTicketRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    getTicket(request: client_support_pb.GetTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    getTicket(request: client_support_pb.GetTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    updateTicketStatus(request: client_support_pb.UpdateTicketStatusRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    updateTicketStatus(request: client_support_pb.UpdateTicketStatusRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    updateTicketStatus(request: client_support_pb.UpdateTicketStatusRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    assignTicket(request: client_support_pb.AssignTicketRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    assignTicket(request: client_support_pb.AssignTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    assignTicket(request: client_support_pb.AssignTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    addComment(request: client_support_pb.AddCommentRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    addComment(request: client_support_pb.AddCommentRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    addComment(request: client_support_pb.AddCommentRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    listTickets(request: client_support_pb.ListTicketsRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    listTickets(request: client_support_pb.ListTicketsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    listTickets(request: client_support_pb.ListTicketsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    listTicketEvents(request: client_support_pb.ListTicketEventsRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
    listTicketEvents(request: client_support_pb.ListTicketEventsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
    listTicketEvents(request: client_support_pb.ListTicketEventsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
}

export class SupportServiceClient extends grpc.Client implements ISupportServiceClient {
    constructor(address: string, credentials: grpc.ChannelCredentials, options?: Partial<grpc.ClientOptions>);
    public fileTicket(request: client_support_pb.FileTicketRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    public fileTicket(request: client_support_pb.FileTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    public fileTicket(request: client_support_pb.FileTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.FileTicketResponse) => void): grpc.ClientUnaryCall;
    public getTicket(request: client_support_pb.GetTicketRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    public getTicket(request: client_support_pb.GetTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    public getTicket(request: client_support_pb.GetTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.GetTicketResponse) => void): grpc.ClientUnaryCall;
    public updateTicketStatus(request: client_support_pb.UpdateTicketStatusRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    public updateTicketStatus(request: client_support_pb.UpdateTicketStatusRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    public updateTicketStatus(request: client_support_pb.UpdateTicketStatusRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.UpdateTicketStatusResponse) => void): grpc.ClientUnaryCall;
    public assignTicket(request: client_support_pb.AssignTicketRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    public assignTicket(request: client_support_pb.AssignTicketRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    public assignTicket(request: client_support_pb.AssignTicketRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.AssignTicketResponse) => void): grpc.ClientUnaryCall;
    public addComment(request: client_support_pb.AddCommentRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    public addComment(request: client_support_pb.AddCommentRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    public addComment(request: client_support_pb.AddCommentRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.AddCommentResponse) => void): grpc.ClientUnaryCall;
    public listTickets(request: client_support_pb.ListTicketsRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    public listTickets(request: client_support_pb.ListTicketsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    public listTickets(request: client_support_pb.ListTicketsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketsResponse) => void): grpc.ClientUnaryCall;
    public listTicketEvents(request: client_support_pb.ListTicketEventsRequest, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
    public listTicketEvents(request: client_support_pb.ListTicketEventsRequest, metadata: grpc.Metadata, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
    public listTicketEvents(request: client_support_pb.ListTicketEventsRequest, metadata: grpc.Metadata, options: Partial<grpc.CallOptions>, callback: (error: grpc.ServiceError | null, response: client_support_pb.ListTicketEventsResponse) => void): grpc.ClientUnaryCall;
}
