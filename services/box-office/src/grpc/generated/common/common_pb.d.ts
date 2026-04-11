// package: turnstyle.common.v1
// file: common/common.proto

/* tslint:disable */
/* eslint-disable */

import * as jspb from "google-protobuf";

export class RequestContext extends jspb.Message { 
    getTenantId(): string;
    setTenantId(value: string): RequestContext;
    getActorId(): string;
    setActorId(value: string): RequestContext;
    getCorrelationId(): string;
    setCorrelationId(value: string): RequestContext;
    getIdempotencyKey(): string;
    setIdempotencyKey(value: string): RequestContext;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): RequestContext.AsObject;
    static toObject(includeInstance: boolean, msg: RequestContext): RequestContext.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: RequestContext, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): RequestContext;
    static deserializeBinaryFromReader(message: RequestContext, reader: jspb.BinaryReader): RequestContext;
}

export namespace RequestContext {
    export type AsObject = {
        tenantId: string,
        actorId: string,
        correlationId: string,
        idempotencyKey: string,
    }
}

export class Money extends jspb.Message { 
    getMinorUnits(): number;
    setMinorUnits(value: number): Money;
    getCurrencyCode(): string;
    setCurrencyCode(value: string): Money;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): Money.AsObject;
    static toObject(includeInstance: boolean, msg: Money): Money.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: Money, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): Money;
    static deserializeBinaryFromReader(message: Money, reader: jspb.BinaryReader): Money;
}

export namespace Money {
    export type AsObject = {
        minorUnits: number,
        currencyCode: string,
    }
}

export class ErrorDetail extends jspb.Message { 
    getCode(): ErrorCode;
    setCode(value: ErrorCode): ErrorDetail;
    getMessage(): string;
    setMessage(value: string): ErrorDetail;
    getField(): string;
    setField(value: string): ErrorDetail;
    getOriginalResultRef(): string;
    setOriginalResultRef(value: string): ErrorDetail;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ErrorDetail.AsObject;
    static toObject(includeInstance: boolean, msg: ErrorDetail): ErrorDetail.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ErrorDetail, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ErrorDetail;
    static deserializeBinaryFromReader(message: ErrorDetail, reader: jspb.BinaryReader): ErrorDetail;
}

export namespace ErrorDetail {
    export type AsObject = {
        code: ErrorCode,
        message: string,
        field: string,
        originalResultRef: string,
    }
}

export class PageRequest extends jspb.Message { 
    getPageSize(): number;
    setPageSize(value: number): PageRequest;
    getPageToken(): string;
    setPageToken(value: string): PageRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): PageRequest.AsObject;
    static toObject(includeInstance: boolean, msg: PageRequest): PageRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: PageRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): PageRequest;
    static deserializeBinaryFromReader(message: PageRequest, reader: jspb.BinaryReader): PageRequest;
}

export namespace PageRequest {
    export type AsObject = {
        pageSize: number,
        pageToken: string,
    }
}

export class PageResponse extends jspb.Message { 
    getNextPageToken(): string;
    setNextPageToken(value: string): PageResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): PageResponse.AsObject;
    static toObject(includeInstance: boolean, msg: PageResponse): PageResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: PageResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): PageResponse;
    static deserializeBinaryFromReader(message: PageResponse, reader: jspb.BinaryReader): PageResponse;
}

export namespace PageResponse {
    export type AsObject = {
        nextPageToken: string,
    }
}

export enum ErrorCode {
    ERROR_CODE_UNSPECIFIED = 0,
    INVALID_ARGUMENT = 1,
    NOT_FOUND = 2,
    ALREADY_EXISTS = 3,
    PERMISSION_DENIED = 4,
    UNAUTHENTICATED = 5,
    FAILED_PRECONDITION = 6,
    OUT_OF_RANGE = 7,
    INTERNAL = 8,
    UNAVAILABLE = 9,
    IDEMPOTENT_REPLAY = 100,
    VERSION_CONFLICT = 101,
    INSUFFICIENT_INVENTORY = 200,
    SEAT_ALREADY_HELD = 201,
    HOLD_EXPIRED = 202,
    HOLD_NOT_FOUND = 203,
    TICKET_ALREADY_REDEEMED = 204,
    TICKET_REVOKED = 205,
    ORDER_IN_TERMINAL_STATE = 300,
    ORDER_STATE_TRANSITION_NOT_ALLOWED = 301,
    SYNC_VERSION_STALE = 400,
    SYNC_PARENT_MISSING = 401,
}
