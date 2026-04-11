// package: turnstyle.support.v1
// file: server/support.proto

/* tslint:disable */
/* eslint-disable */

import * as jspb from "google-protobuf";
import * as common_pb from "../common_pb";
import * as google_protobuf_timestamp_pb from "google-protobuf/google/protobuf/timestamp_pb";

export class Ticket extends jspb.Message { 
    getTicketId(): string;
    setTicketId(value: string): Ticket;
    getTenantId(): string;
    setTenantId(value: string): Ticket;
    getCategory(): TicketCategory;
    setCategory(value: TicketCategory): Ticket;
    getStatus(): TicketStatus;
    setStatus(value: TicketStatus): Ticket;
    getPriority(): TicketPriority;
    setPriority(value: TicketPriority): Ticket;
    getSubject(): string;
    setSubject(value: string): Ticket;
    getDescription(): string;
    setDescription(value: string): Ticket;
    getSubjectRef(): string;
    setSubjectRef(value: string): Ticket;
    getAssigneeUserId(): string;
    setAssigneeUserId(value: string): Ticket;

    hasCreatedAt(): boolean;
    clearCreatedAt(): void;
    getCreatedAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setCreatedAt(value?: google_protobuf_timestamp_pb.Timestamp): Ticket;

    hasUpdatedAt(): boolean;
    clearUpdatedAt(): void;
    getUpdatedAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setUpdatedAt(value?: google_protobuf_timestamp_pb.Timestamp): Ticket;

    hasSlaDueAt(): boolean;
    clearSlaDueAt(): void;
    getSlaDueAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setSlaDueAt(value?: google_protobuf_timestamp_pb.Timestamp): Ticket;
    getVersion(): number;
    setVersion(value: number): Ticket;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): Ticket.AsObject;
    static toObject(includeInstance: boolean, msg: Ticket): Ticket.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: Ticket, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): Ticket;
    static deserializeBinaryFromReader(message: Ticket, reader: jspb.BinaryReader): Ticket;
}

export namespace Ticket {
    export type AsObject = {
        ticketId: string,
        tenantId: string,
        category: TicketCategory,
        status: TicketStatus,
        priority: TicketPriority,
        subject: string,
        description: string,
        subjectRef: string,
        assigneeUserId: string,
        createdAt?: google_protobuf_timestamp_pb.Timestamp.AsObject,
        updatedAt?: google_protobuf_timestamp_pb.Timestamp.AsObject,
        slaDueAt?: google_protobuf_timestamp_pb.Timestamp.AsObject,
        version: number,
    }
}

export class TicketEvent extends jspb.Message { 
    getEventId(): string;
    setEventId(value: string): TicketEvent;
    getTicketId(): string;
    setTicketId(value: string): TicketEvent;

    hasAt(): boolean;
    clearAt(): void;
    getAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setAt(value?: google_protobuf_timestamp_pb.Timestamp): TicketEvent;
    getKind(): string;
    setKind(value: string): TicketEvent;
    getActorId(): string;
    setActorId(value: string): TicketEvent;
    getPayloadJson(): string;
    setPayloadJson(value: string): TicketEvent;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): TicketEvent.AsObject;
    static toObject(includeInstance: boolean, msg: TicketEvent): TicketEvent.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: TicketEvent, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): TicketEvent;
    static deserializeBinaryFromReader(message: TicketEvent, reader: jspb.BinaryReader): TicketEvent;
}

export namespace TicketEvent {
    export type AsObject = {
        eventId: string,
        ticketId: string,
        at?: google_protobuf_timestamp_pb.Timestamp.AsObject,
        kind: string,
        actorId: string,
        payloadJson: string,
    }
}

export class FileTicketRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): FileTicketRequest;
    getCategory(): TicketCategory;
    setCategory(value: TicketCategory): FileTicketRequest;
    getPriority(): TicketPriority;
    setPriority(value: TicketPriority): FileTicketRequest;
    getSubject(): string;
    setSubject(value: string): FileTicketRequest;
    getDescription(): string;
    setDescription(value: string): FileTicketRequest;
    getSubjectRef(): string;
    setSubjectRef(value: string): FileTicketRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): FileTicketRequest.AsObject;
    static toObject(includeInstance: boolean, msg: FileTicketRequest): FileTicketRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: FileTicketRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): FileTicketRequest;
    static deserializeBinaryFromReader(message: FileTicketRequest, reader: jspb.BinaryReader): FileTicketRequest;
}

export namespace FileTicketRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        category: TicketCategory,
        priority: TicketPriority,
        subject: string,
        description: string,
        subjectRef: string,
    }
}

export class FileTicketResponse extends jspb.Message { 

    hasTicket(): boolean;
    clearTicket(): void;
    getTicket(): Ticket | undefined;
    setTicket(value?: Ticket): FileTicketResponse;
    getWasAlreadyFiled(): boolean;
    setWasAlreadyFiled(value: boolean): FileTicketResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): FileTicketResponse.AsObject;
    static toObject(includeInstance: boolean, msg: FileTicketResponse): FileTicketResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: FileTicketResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): FileTicketResponse;
    static deserializeBinaryFromReader(message: FileTicketResponse, reader: jspb.BinaryReader): FileTicketResponse;
}

export namespace FileTicketResponse {
    export type AsObject = {
        ticket?: Ticket.AsObject,
        wasAlreadyFiled: boolean,
    }
}

export class GetTicketRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): GetTicketRequest;
    getTicketId(): string;
    setTicketId(value: string): GetTicketRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): GetTicketRequest.AsObject;
    static toObject(includeInstance: boolean, msg: GetTicketRequest): GetTicketRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: GetTicketRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): GetTicketRequest;
    static deserializeBinaryFromReader(message: GetTicketRequest, reader: jspb.BinaryReader): GetTicketRequest;
}

export namespace GetTicketRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        ticketId: string,
    }
}

export class GetTicketResponse extends jspb.Message { 

    hasTicket(): boolean;
    clearTicket(): void;
    getTicket(): Ticket | undefined;
    setTicket(value?: Ticket): GetTicketResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): GetTicketResponse.AsObject;
    static toObject(includeInstance: boolean, msg: GetTicketResponse): GetTicketResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: GetTicketResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): GetTicketResponse;
    static deserializeBinaryFromReader(message: GetTicketResponse, reader: jspb.BinaryReader): GetTicketResponse;
}

export namespace GetTicketResponse {
    export type AsObject = {
        ticket?: Ticket.AsObject,
    }
}

export class UpdateTicketStatusRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): UpdateTicketStatusRequest;
    getTicketId(): string;
    setTicketId(value: string): UpdateTicketStatusRequest;
    getNewStatus(): TicketStatus;
    setNewStatus(value: TicketStatus): UpdateTicketStatusRequest;
    getExpectedVersion(): number;
    setExpectedVersion(value: number): UpdateTicketStatusRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): UpdateTicketStatusRequest.AsObject;
    static toObject(includeInstance: boolean, msg: UpdateTicketStatusRequest): UpdateTicketStatusRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: UpdateTicketStatusRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): UpdateTicketStatusRequest;
    static deserializeBinaryFromReader(message: UpdateTicketStatusRequest, reader: jspb.BinaryReader): UpdateTicketStatusRequest;
}

export namespace UpdateTicketStatusRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        ticketId: string,
        newStatus: TicketStatus,
        expectedVersion: number,
    }
}

export class UpdateTicketStatusResponse extends jspb.Message { 

    hasTicket(): boolean;
    clearTicket(): void;
    getTicket(): Ticket | undefined;
    setTicket(value?: Ticket): UpdateTicketStatusResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): UpdateTicketStatusResponse.AsObject;
    static toObject(includeInstance: boolean, msg: UpdateTicketStatusResponse): UpdateTicketStatusResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: UpdateTicketStatusResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): UpdateTicketStatusResponse;
    static deserializeBinaryFromReader(message: UpdateTicketStatusResponse, reader: jspb.BinaryReader): UpdateTicketStatusResponse;
}

export namespace UpdateTicketStatusResponse {
    export type AsObject = {
        ticket?: Ticket.AsObject,
    }
}

export class AssignTicketRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): AssignTicketRequest;
    getTicketId(): string;
    setTicketId(value: string): AssignTicketRequest;
    getAssigneeUserId(): string;
    setAssigneeUserId(value: string): AssignTicketRequest;
    getExpectedVersion(): number;
    setExpectedVersion(value: number): AssignTicketRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): AssignTicketRequest.AsObject;
    static toObject(includeInstance: boolean, msg: AssignTicketRequest): AssignTicketRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: AssignTicketRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): AssignTicketRequest;
    static deserializeBinaryFromReader(message: AssignTicketRequest, reader: jspb.BinaryReader): AssignTicketRequest;
}

export namespace AssignTicketRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        ticketId: string,
        assigneeUserId: string,
        expectedVersion: number,
    }
}

export class AssignTicketResponse extends jspb.Message { 

    hasTicket(): boolean;
    clearTicket(): void;
    getTicket(): Ticket | undefined;
    setTicket(value?: Ticket): AssignTicketResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): AssignTicketResponse.AsObject;
    static toObject(includeInstance: boolean, msg: AssignTicketResponse): AssignTicketResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: AssignTicketResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): AssignTicketResponse;
    static deserializeBinaryFromReader(message: AssignTicketResponse, reader: jspb.BinaryReader): AssignTicketResponse;
}

export namespace AssignTicketResponse {
    export type AsObject = {
        ticket?: Ticket.AsObject,
    }
}

export class AddCommentRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): AddCommentRequest;
    getTicketId(): string;
    setTicketId(value: string): AddCommentRequest;
    getBody(): string;
    setBody(value: string): AddCommentRequest;
    getInternalOnly(): boolean;
    setInternalOnly(value: boolean): AddCommentRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): AddCommentRequest.AsObject;
    static toObject(includeInstance: boolean, msg: AddCommentRequest): AddCommentRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: AddCommentRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): AddCommentRequest;
    static deserializeBinaryFromReader(message: AddCommentRequest, reader: jspb.BinaryReader): AddCommentRequest;
}

export namespace AddCommentRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        ticketId: string,
        body: string,
        internalOnly: boolean,
    }
}

export class AddCommentResponse extends jspb.Message { 
    getCommentId(): string;
    setCommentId(value: string): AddCommentResponse;

    hasTicket(): boolean;
    clearTicket(): void;
    getTicket(): Ticket | undefined;
    setTicket(value?: Ticket): AddCommentResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): AddCommentResponse.AsObject;
    static toObject(includeInstance: boolean, msg: AddCommentResponse): AddCommentResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: AddCommentResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): AddCommentResponse;
    static deserializeBinaryFromReader(message: AddCommentResponse, reader: jspb.BinaryReader): AddCommentResponse;
}

export namespace AddCommentResponse {
    export type AsObject = {
        commentId: string,
        ticket?: Ticket.AsObject,
    }
}

export class ListTicketsRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): ListTicketsRequest;
    clearStatusInList(): void;
    getStatusInList(): Array<TicketStatus>;
    setStatusInList(value: Array<TicketStatus>): ListTicketsRequest;
    addStatusIn(value: TicketStatus, index?: number): TicketStatus;
    clearCategoryInList(): void;
    getCategoryInList(): Array<TicketCategory>;
    setCategoryInList(value: Array<TicketCategory>): ListTicketsRequest;
    addCategoryIn(value: TicketCategory, index?: number): TicketCategory;
    getAssigneeUserId(): string;
    setAssigneeUserId(value: string): ListTicketsRequest;

    hasPage(): boolean;
    clearPage(): void;
    getPage(): common_pb.PageRequest | undefined;
    setPage(value?: common_pb.PageRequest): ListTicketsRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ListTicketsRequest.AsObject;
    static toObject(includeInstance: boolean, msg: ListTicketsRequest): ListTicketsRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ListTicketsRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ListTicketsRequest;
    static deserializeBinaryFromReader(message: ListTicketsRequest, reader: jspb.BinaryReader): ListTicketsRequest;
}

export namespace ListTicketsRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        statusInList: Array<TicketStatus>,
        categoryInList: Array<TicketCategory>,
        assigneeUserId: string,
        page?: common_pb.PageRequest.AsObject,
    }
}

export class ListTicketsResponse extends jspb.Message { 
    clearTicketsList(): void;
    getTicketsList(): Array<Ticket>;
    setTicketsList(value: Array<Ticket>): ListTicketsResponse;
    addTickets(value?: Ticket, index?: number): Ticket;

    hasPage(): boolean;
    clearPage(): void;
    getPage(): common_pb.PageResponse | undefined;
    setPage(value?: common_pb.PageResponse): ListTicketsResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ListTicketsResponse.AsObject;
    static toObject(includeInstance: boolean, msg: ListTicketsResponse): ListTicketsResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ListTicketsResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ListTicketsResponse;
    static deserializeBinaryFromReader(message: ListTicketsResponse, reader: jspb.BinaryReader): ListTicketsResponse;
}

export namespace ListTicketsResponse {
    export type AsObject = {
        ticketsList: Array<Ticket.AsObject>,
        page?: common_pb.PageResponse.AsObject,
    }
}

export class ListTicketEventsRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): ListTicketEventsRequest;
    getTicketId(): string;
    setTicketId(value: string): ListTicketEventsRequest;

    hasPage(): boolean;
    clearPage(): void;
    getPage(): common_pb.PageRequest | undefined;
    setPage(value?: common_pb.PageRequest): ListTicketEventsRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ListTicketEventsRequest.AsObject;
    static toObject(includeInstance: boolean, msg: ListTicketEventsRequest): ListTicketEventsRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ListTicketEventsRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ListTicketEventsRequest;
    static deserializeBinaryFromReader(message: ListTicketEventsRequest, reader: jspb.BinaryReader): ListTicketEventsRequest;
}

export namespace ListTicketEventsRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        ticketId: string,
        page?: common_pb.PageRequest.AsObject,
    }
}

export class ListTicketEventsResponse extends jspb.Message { 
    clearEventsList(): void;
    getEventsList(): Array<TicketEvent>;
    setEventsList(value: Array<TicketEvent>): ListTicketEventsResponse;
    addEvents(value?: TicketEvent, index?: number): TicketEvent;

    hasPage(): boolean;
    clearPage(): void;
    getPage(): common_pb.PageResponse | undefined;
    setPage(value?: common_pb.PageResponse): ListTicketEventsResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ListTicketEventsResponse.AsObject;
    static toObject(includeInstance: boolean, msg: ListTicketEventsResponse): ListTicketEventsResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ListTicketEventsResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ListTicketEventsResponse;
    static deserializeBinaryFromReader(message: ListTicketEventsResponse, reader: jspb.BinaryReader): ListTicketEventsResponse;
}

export namespace ListTicketEventsResponse {
    export type AsObject = {
        eventsList: Array<TicketEvent.AsObject>,
        page?: common_pb.PageResponse.AsObject,
    }
}

export enum TicketCategory {
    TICKET_CATEGORY_UNSPECIFIED = 0,
    BUYER_INQUIRY = 1,
    DISPUTE = 2,
    REFUND_FAILURE = 10,
    PAYMENT_STUCK = 11,
    MANUAL_REVIEW = 12,
    DATA_CORRECTION = 13,
    TENANT_PROVISIONING_FAILURE = 14,
}

export enum TicketStatus {
    TICKET_STATUS_UNSPECIFIED = 0,
    OPEN = 1,
    IN_PROGRESS = 2,
    WAITING_ON_USER = 3,
    RESOLVED = 4,
    CLOSED = 5,
}

export enum TicketPriority {
    TICKET_PRIORITY_UNSPECIFIED = 0,
    LOW = 1,
    NORMAL = 2,
    HIGH = 3,
    URGENT = 4,
}
