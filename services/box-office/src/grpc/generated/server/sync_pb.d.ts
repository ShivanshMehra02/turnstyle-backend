// package: turnstyle.sync.v1
// file: server/sync.proto

/* tslint:disable */
/* eslint-disable */

import * as jspb from "google-protobuf";
import * as common_pb from "../common_pb";
import * as google_protobuf_timestamp_pb from "google-protobuf/google/protobuf/timestamp_pb";

export class TenantProjection extends jspb.Message { 
    getTenantId(): string;
    setTenantId(value: string): TenantProjection;
    getDisplayName(): string;
    setDisplayName(value: string): TenantProjection;
    getSlug(): string;
    setSlug(value: string): TenantProjection;
    getStatus(): string;
    setStatus(value: string): TenantProjection;
    getVersion(): number;
    setVersion(value: number): TenantProjection;

    hasUpdatedAt(): boolean;
    clearUpdatedAt(): void;
    getUpdatedAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setUpdatedAt(value?: google_protobuf_timestamp_pb.Timestamp): TenantProjection;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): TenantProjection.AsObject;
    static toObject(includeInstance: boolean, msg: TenantProjection): TenantProjection.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: TenantProjection, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): TenantProjection;
    static deserializeBinaryFromReader(message: TenantProjection, reader: jspb.BinaryReader): TenantProjection;
}

export namespace TenantProjection {
    export type AsObject = {
        tenantId: string,
        displayName: string,
        slug: string,
        status: string,
        version: number,
        updatedAt?: google_protobuf_timestamp_pb.Timestamp.AsObject,
    }
}

export class UserProjection extends jspb.Message { 
    getUserId(): string;
    setUserId(value: string): UserProjection;
    getEmail(): string;
    setEmail(value: string): UserProjection;
    getDisplayName(): string;
    setDisplayName(value: string): UserProjection;
    getVersion(): number;
    setVersion(value: number): UserProjection;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): UserProjection.AsObject;
    static toObject(includeInstance: boolean, msg: UserProjection): UserProjection.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: UserProjection, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): UserProjection;
    static deserializeBinaryFromReader(message: UserProjection, reader: jspb.BinaryReader): UserProjection;
}

export namespace UserProjection {
    export type AsObject = {
        userId: string,
        email: string,
        displayName: string,
        version: number,
    }
}

export class MembershipProjection extends jspb.Message { 
    getMembershipId(): string;
    setMembershipId(value: string): MembershipProjection;
    getTenantId(): string;
    setTenantId(value: string): MembershipProjection;
    getUserId(): string;
    setUserId(value: string): MembershipProjection;
    clearRolesList(): void;
    getRolesList(): Array<string>;
    setRolesList(value: Array<string>): MembershipProjection;
    addRoles(value: string, index?: number): string;
    getVersion(): number;
    setVersion(value: number): MembershipProjection;
    getRevoked(): boolean;
    setRevoked(value: boolean): MembershipProjection;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): MembershipProjection.AsObject;
    static toObject(includeInstance: boolean, msg: MembershipProjection): MembershipProjection.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: MembershipProjection, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): MembershipProjection;
    static deserializeBinaryFromReader(message: MembershipProjection, reader: jspb.BinaryReader): MembershipProjection;
}

export namespace MembershipProjection {
    export type AsObject = {
        membershipId: string,
        tenantId: string,
        userId: string,
        rolesList: Array<string>,
        version: number,
        revoked: boolean,
    }
}

export class BuyerProjection extends jspb.Message { 
    getBuyerId(): string;
    setBuyerId(value: string): BuyerProjection;
    getEmail(): string;
    setEmail(value: string): BuyerProjection;
    getDisplayName(): string;
    setDisplayName(value: string): BuyerProjection;
    getVersion(): number;
    setVersion(value: number): BuyerProjection;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): BuyerProjection.AsObject;
    static toObject(includeInstance: boolean, msg: BuyerProjection): BuyerProjection.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: BuyerProjection, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): BuyerProjection;
    static deserializeBinaryFromReader(message: BuyerProjection, reader: jspb.BinaryReader): BuyerProjection;
}

export namespace BuyerProjection {
    export type AsObject = {
        buyerId: string,
        email: string,
        displayName: string,
        version: number,
    }
}

export class SyncAck extends jspb.Message { 
    getOutcome(): SyncAck.Outcome;
    setOutcome(value: SyncAck.Outcome): SyncAck;
    getLocalVersion(): number;
    setLocalVersion(value: number): SyncAck;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncAck.AsObject;
    static toObject(includeInstance: boolean, msg: SyncAck): SyncAck.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncAck, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncAck;
    static deserializeBinaryFromReader(message: SyncAck, reader: jspb.BinaryReader): SyncAck;
}

export namespace SyncAck {
    export type AsObject = {
        outcome: SyncAck.Outcome,
        localVersion: number,
    }

    export enum Outcome {
    OUTCOME_UNSPECIFIED = 0,
    APPLIED = 1,
    NOOP_STALE = 2,
    PARENT_MISSING = 3,
    }

}

export class SyncTenantRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): SyncTenantRequest;

    hasTenant(): boolean;
    clearTenant(): void;
    getTenant(): TenantProjection | undefined;
    setTenant(value?: TenantProjection): SyncTenantRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncTenantRequest.AsObject;
    static toObject(includeInstance: boolean, msg: SyncTenantRequest): SyncTenantRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncTenantRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncTenantRequest;
    static deserializeBinaryFromReader(message: SyncTenantRequest, reader: jspb.BinaryReader): SyncTenantRequest;
}

export namespace SyncTenantRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        tenant?: TenantProjection.AsObject,
    }
}

export class SyncTenantResponse extends jspb.Message { 

    hasAck(): boolean;
    clearAck(): void;
    getAck(): SyncAck | undefined;
    setAck(value?: SyncAck): SyncTenantResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncTenantResponse.AsObject;
    static toObject(includeInstance: boolean, msg: SyncTenantResponse): SyncTenantResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncTenantResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncTenantResponse;
    static deserializeBinaryFromReader(message: SyncTenantResponse, reader: jspb.BinaryReader): SyncTenantResponse;
}

export namespace SyncTenantResponse {
    export type AsObject = {
        ack?: SyncAck.AsObject,
    }
}

export class SyncUserRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): SyncUserRequest;

    hasUser(): boolean;
    clearUser(): void;
    getUser(): UserProjection | undefined;
    setUser(value?: UserProjection): SyncUserRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncUserRequest.AsObject;
    static toObject(includeInstance: boolean, msg: SyncUserRequest): SyncUserRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncUserRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncUserRequest;
    static deserializeBinaryFromReader(message: SyncUserRequest, reader: jspb.BinaryReader): SyncUserRequest;
}

export namespace SyncUserRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        user?: UserProjection.AsObject,
    }
}

export class SyncUserResponse extends jspb.Message { 

    hasAck(): boolean;
    clearAck(): void;
    getAck(): SyncAck | undefined;
    setAck(value?: SyncAck): SyncUserResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncUserResponse.AsObject;
    static toObject(includeInstance: boolean, msg: SyncUserResponse): SyncUserResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncUserResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncUserResponse;
    static deserializeBinaryFromReader(message: SyncUserResponse, reader: jspb.BinaryReader): SyncUserResponse;
}

export namespace SyncUserResponse {
    export type AsObject = {
        ack?: SyncAck.AsObject,
    }
}

export class SyncMembershipRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): SyncMembershipRequest;

    hasMembership(): boolean;
    clearMembership(): void;
    getMembership(): MembershipProjection | undefined;
    setMembership(value?: MembershipProjection): SyncMembershipRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncMembershipRequest.AsObject;
    static toObject(includeInstance: boolean, msg: SyncMembershipRequest): SyncMembershipRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncMembershipRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncMembershipRequest;
    static deserializeBinaryFromReader(message: SyncMembershipRequest, reader: jspb.BinaryReader): SyncMembershipRequest;
}

export namespace SyncMembershipRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        membership?: MembershipProjection.AsObject,
    }
}

export class SyncMembershipResponse extends jspb.Message { 

    hasAck(): boolean;
    clearAck(): void;
    getAck(): SyncAck | undefined;
    setAck(value?: SyncAck): SyncMembershipResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncMembershipResponse.AsObject;
    static toObject(includeInstance: boolean, msg: SyncMembershipResponse): SyncMembershipResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncMembershipResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncMembershipResponse;
    static deserializeBinaryFromReader(message: SyncMembershipResponse, reader: jspb.BinaryReader): SyncMembershipResponse;
}

export namespace SyncMembershipResponse {
    export type AsObject = {
        ack?: SyncAck.AsObject,
    }
}

export class SyncBuyerRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): SyncBuyerRequest;

    hasBuyer(): boolean;
    clearBuyer(): void;
    getBuyer(): BuyerProjection | undefined;
    setBuyer(value?: BuyerProjection): SyncBuyerRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncBuyerRequest.AsObject;
    static toObject(includeInstance: boolean, msg: SyncBuyerRequest): SyncBuyerRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncBuyerRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncBuyerRequest;
    static deserializeBinaryFromReader(message: SyncBuyerRequest, reader: jspb.BinaryReader): SyncBuyerRequest;
}

export namespace SyncBuyerRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        buyer?: BuyerProjection.AsObject,
    }
}

export class SyncBuyerResponse extends jspb.Message { 

    hasAck(): boolean;
    clearAck(): void;
    getAck(): SyncAck | undefined;
    setAck(value?: SyncAck): SyncBuyerResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncBuyerResponse.AsObject;
    static toObject(includeInstance: boolean, msg: SyncBuyerResponse): SyncBuyerResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncBuyerResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncBuyerResponse;
    static deserializeBinaryFromReader(message: SyncBuyerResponse, reader: jspb.BinaryReader): SyncBuyerResponse;
}

export namespace SyncBuyerResponse {
    export type AsObject = {
        ack?: SyncAck.AsObject,
    }
}

export class TicketProjection extends jspb.Message { 
    getTicketId(): string;
    setTicketId(value: string): TicketProjection;
    getTenantId(): string;
    setTenantId(value: string): TicketProjection;
    getEventId(): string;
    setEventId(value: string): TicketProjection;
    getBuyerId(): string;
    setBuyerId(value: string): TicketProjection;
    getScanCodeHash(): string;
    setScanCodeHash(value: string): TicketProjection;
    getStatus(): string;
    setStatus(value: string): TicketProjection;
    getVersion(): number;
    setVersion(value: number): TicketProjection;

    hasUpdatedAt(): boolean;
    clearUpdatedAt(): void;
    getUpdatedAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setUpdatedAt(value?: google_protobuf_timestamp_pb.Timestamp): TicketProjection;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): TicketProjection.AsObject;
    static toObject(includeInstance: boolean, msg: TicketProjection): TicketProjection.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: TicketProjection, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): TicketProjection;
    static deserializeBinaryFromReader(message: TicketProjection, reader: jspb.BinaryReader): TicketProjection;
}

export namespace TicketProjection {
    export type AsObject = {
        ticketId: string,
        tenantId: string,
        eventId: string,
        buyerId: string,
        scanCodeHash: string,
        status: string,
        version: number,
        updatedAt?: google_protobuf_timestamp_pb.Timestamp.AsObject,
    }
}

export class SyncTicketRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): SyncTicketRequest;

    hasTicket(): boolean;
    clearTicket(): void;
    getTicket(): TicketProjection | undefined;
    setTicket(value?: TicketProjection): SyncTicketRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncTicketRequest.AsObject;
    static toObject(includeInstance: boolean, msg: SyncTicketRequest): SyncTicketRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncTicketRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncTicketRequest;
    static deserializeBinaryFromReader(message: SyncTicketRequest, reader: jspb.BinaryReader): SyncTicketRequest;
}

export namespace SyncTicketRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        ticket?: TicketProjection.AsObject,
    }
}

export class SyncTicketResponse extends jspb.Message { 

    hasAck(): boolean;
    clearAck(): void;
    getAck(): SyncAck | undefined;
    setAck(value?: SyncAck): SyncTicketResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): SyncTicketResponse.AsObject;
    static toObject(includeInstance: boolean, msg: SyncTicketResponse): SyncTicketResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: SyncTicketResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): SyncTicketResponse;
    static deserializeBinaryFromReader(message: SyncTicketResponse, reader: jspb.BinaryReader): SyncTicketResponse;
}

export namespace SyncTicketResponse {
    export type AsObject = {
        ack?: SyncAck.AsObject,
    }
}
