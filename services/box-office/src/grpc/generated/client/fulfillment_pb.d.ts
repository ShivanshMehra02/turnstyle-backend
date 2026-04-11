// package: turnstyle.fulfillment.v1
// file: client/fulfillment.proto

/* tslint:disable */
/* eslint-disable */

import * as jspb from "google-protobuf";
import * as common_pb from "../common_pb";
import * as google_protobuf_struct_pb from "google-protobuf/google/protobuf/struct_pb";
import * as google_protobuf_timestamp_pb from "google-protobuf/google/protobuf/timestamp_pb";

export class TierInventory extends jspb.Message { 
    getTierId(): string;
    setTierId(value: string): TierInventory;
    getDisplayName(): string;
    setDisplayName(value: string): TierInventory;

    hasReserved(): boolean;
    clearReserved(): void;
    getReserved(): TierInventory.ReservedSeating | undefined;
    setReserved(value?: TierInventory.ReservedSeating): TierInventory;

    hasGeneralAdmission(): boolean;
    clearGeneralAdmission(): void;
    getGeneralAdmission(): TierInventory.GeneralAdmission | undefined;
    setGeneralAdmission(value?: TierInventory.GeneralAdmission): TierInventory;

    getKindCase(): TierInventory.KindCase;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): TierInventory.AsObject;
    static toObject(includeInstance: boolean, msg: TierInventory): TierInventory.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: TierInventory, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): TierInventory;
    static deserializeBinaryFromReader(message: TierInventory, reader: jspb.BinaryReader): TierInventory;
}

export namespace TierInventory {
    export type AsObject = {
        tierId: string,
        displayName: string,
        reserved?: TierInventory.ReservedSeating.AsObject,
        generalAdmission?: TierInventory.GeneralAdmission.AsObject,
    }


    export class ReservedSeating extends jspb.Message { 
        clearSectionIdsList(): void;
        getSectionIdsList(): Array<string>;
        setSectionIdsList(value: Array<string>): ReservedSeating;
        addSectionIds(value: string, index?: number): string;

        serializeBinary(): Uint8Array;
        toObject(includeInstance?: boolean): ReservedSeating.AsObject;
        static toObject(includeInstance: boolean, msg: ReservedSeating): ReservedSeating.AsObject;
        static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
        static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
        static serializeBinaryToWriter(message: ReservedSeating, writer: jspb.BinaryWriter): void;
        static deserializeBinary(bytes: Uint8Array): ReservedSeating;
        static deserializeBinaryFromReader(message: ReservedSeating, reader: jspb.BinaryReader): ReservedSeating;
    }

    export namespace ReservedSeating {
        export type AsObject = {
            sectionIdsList: Array<string>,
        }
    }

    export class GeneralAdmission extends jspb.Message { 
        getCapacity(): number;
        setCapacity(value: number): GeneralAdmission;

        serializeBinary(): Uint8Array;
        toObject(includeInstance?: boolean): GeneralAdmission.AsObject;
        static toObject(includeInstance: boolean, msg: GeneralAdmission): GeneralAdmission.AsObject;
        static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
        static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
        static serializeBinaryToWriter(message: GeneralAdmission, writer: jspb.BinaryWriter): void;
        static deserializeBinary(bytes: Uint8Array): GeneralAdmission;
        static deserializeBinaryFromReader(message: GeneralAdmission, reader: jspb.BinaryReader): GeneralAdmission;
    }

    export namespace GeneralAdmission {
        export type AsObject = {
            capacity: number,
        }
    }


    export enum KindCase {
        KIND_NOT_SET = 0,
        RESERVED = 10,
        GENERAL_ADMISSION = 11,
    }

}

export class UpsertEventInventoryRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): UpsertEventInventoryRequest;
    getEventId(): string;
    setEventId(value: string): UpsertEventInventoryRequest;
    getVenueId(): string;
    setVenueId(value: string): UpsertEventInventoryRequest;
    clearTiersList(): void;
    getTiersList(): Array<TierInventory>;
    setTiersList(value: Array<TierInventory>): UpsertEventInventoryRequest;
    addTiers(value?: TierInventory, index?: number): TierInventory;
    getVersion(): number;
    setVersion(value: number): UpsertEventInventoryRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): UpsertEventInventoryRequest.AsObject;
    static toObject(includeInstance: boolean, msg: UpsertEventInventoryRequest): UpsertEventInventoryRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: UpsertEventInventoryRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): UpsertEventInventoryRequest;
    static deserializeBinaryFromReader(message: UpsertEventInventoryRequest, reader: jspb.BinaryReader): UpsertEventInventoryRequest;
}

export namespace UpsertEventInventoryRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        eventId: string,
        venueId: string,
        tiersList: Array<TierInventory.AsObject>,
        version: number,
    }
}

export class UpsertEventInventoryResponse extends jspb.Message { 
    getWasAlreadyApplied(): boolean;
    setWasAlreadyApplied(value: boolean): UpsertEventInventoryResponse;
    getVersion(): number;
    setVersion(value: number): UpsertEventInventoryResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): UpsertEventInventoryResponse.AsObject;
    static toObject(includeInstance: boolean, msg: UpsertEventInventoryResponse): UpsertEventInventoryResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: UpsertEventInventoryResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): UpsertEventInventoryResponse;
    static deserializeBinaryFromReader(message: UpsertEventInventoryResponse, reader: jspb.BinaryReader): UpsertEventInventoryResponse;
}

export namespace UpsertEventInventoryResponse {
    export type AsObject = {
        wasAlreadyApplied: boolean,
        version: number,
    }
}

export class HoldItem extends jspb.Message { 
    getTierId(): string;
    setTierId(value: string): HoldItem;

    hasSeats(): boolean;
    clearSeats(): void;
    getSeats(): HoldItem.SeatTarget | undefined;
    setSeats(value?: HoldItem.SeatTarget): HoldItem;

    hasGa(): boolean;
    clearGa(): void;
    getGa(): HoldItem.GaTarget | undefined;
    setGa(value?: HoldItem.GaTarget): HoldItem;

    getTargetCase(): HoldItem.TargetCase;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): HoldItem.AsObject;
    static toObject(includeInstance: boolean, msg: HoldItem): HoldItem.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: HoldItem, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): HoldItem;
    static deserializeBinaryFromReader(message: HoldItem, reader: jspb.BinaryReader): HoldItem;
}

export namespace HoldItem {
    export type AsObject = {
        tierId: string,
        seats?: HoldItem.SeatTarget.AsObject,
        ga?: HoldItem.GaTarget.AsObject,
    }


    export class SeatTarget extends jspb.Message { 
        clearSeatIdsList(): void;
        getSeatIdsList(): Array<string>;
        setSeatIdsList(value: Array<string>): SeatTarget;
        addSeatIds(value: string, index?: number): string;

        serializeBinary(): Uint8Array;
        toObject(includeInstance?: boolean): SeatTarget.AsObject;
        static toObject(includeInstance: boolean, msg: SeatTarget): SeatTarget.AsObject;
        static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
        static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
        static serializeBinaryToWriter(message: SeatTarget, writer: jspb.BinaryWriter): void;
        static deserializeBinary(bytes: Uint8Array): SeatTarget;
        static deserializeBinaryFromReader(message: SeatTarget, reader: jspb.BinaryReader): SeatTarget;
    }

    export namespace SeatTarget {
        export type AsObject = {
            seatIdsList: Array<string>,
        }
    }

    export class GaTarget extends jspb.Message { 
        getQuantity(): number;
        setQuantity(value: number): GaTarget;

        serializeBinary(): Uint8Array;
        toObject(includeInstance?: boolean): GaTarget.AsObject;
        static toObject(includeInstance: boolean, msg: GaTarget): GaTarget.AsObject;
        static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
        static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
        static serializeBinaryToWriter(message: GaTarget, writer: jspb.BinaryWriter): void;
        static deserializeBinary(bytes: Uint8Array): GaTarget;
        static deserializeBinaryFromReader(message: GaTarget, reader: jspb.BinaryReader): GaTarget;
    }

    export namespace GaTarget {
        export type AsObject = {
            quantity: number,
        }
    }


    export enum TargetCase {
        TARGET_NOT_SET = 0,
        SEATS = 2,
        GA = 3,
    }

}

export class ReserveHoldsRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): ReserveHoldsRequest;
    getOrderId(): string;
    setOrderId(value: string): ReserveHoldsRequest;
    getEventId(): string;
    setEventId(value: string): ReserveHoldsRequest;
    clearItemsList(): void;
    getItemsList(): Array<HoldItem>;
    setItemsList(value: Array<HoldItem>): ReserveHoldsRequest;
    addItems(value?: HoldItem, index?: number): HoldItem;
    getTtlSeconds(): number;
    setTtlSeconds(value: number): ReserveHoldsRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ReserveHoldsRequest.AsObject;
    static toObject(includeInstance: boolean, msg: ReserveHoldsRequest): ReserveHoldsRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ReserveHoldsRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ReserveHoldsRequest;
    static deserializeBinaryFromReader(message: ReserveHoldsRequest, reader: jspb.BinaryReader): ReserveHoldsRequest;
}

export namespace ReserveHoldsRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        orderId: string,
        eventId: string,
        itemsList: Array<HoldItem.AsObject>,
        ttlSeconds: number,
    }
}

export class ReserveHoldsResponse extends jspb.Message { 
    clearHoldIdsList(): void;
    getHoldIdsList(): Array<string>;
    setHoldIdsList(value: Array<string>): ReserveHoldsResponse;
    addHoldIds(value: string, index?: number): string;

    hasExpiresAt(): boolean;
    clearExpiresAt(): void;
    getExpiresAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setExpiresAt(value?: google_protobuf_timestamp_pb.Timestamp): ReserveHoldsResponse;
    getWasAlreadyReserved(): boolean;
    setWasAlreadyReserved(value: boolean): ReserveHoldsResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ReserveHoldsResponse.AsObject;
    static toObject(includeInstance: boolean, msg: ReserveHoldsResponse): ReserveHoldsResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ReserveHoldsResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ReserveHoldsResponse;
    static deserializeBinaryFromReader(message: ReserveHoldsResponse, reader: jspb.BinaryReader): ReserveHoldsResponse;
}

export namespace ReserveHoldsResponse {
    export type AsObject = {
        holdIdsList: Array<string>,
        expiresAt?: google_protobuf_timestamp_pb.Timestamp.AsObject,
        wasAlreadyReserved: boolean,
    }
}

export class ReleaseHoldsRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): ReleaseHoldsRequest;
    getOrderId(): string;
    setOrderId(value: string): ReleaseHoldsRequest;
    clearHoldIdsList(): void;
    getHoldIdsList(): Array<string>;
    setHoldIdsList(value: Array<string>): ReleaseHoldsRequest;
    addHoldIds(value: string, index?: number): string;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ReleaseHoldsRequest.AsObject;
    static toObject(includeInstance: boolean, msg: ReleaseHoldsRequest): ReleaseHoldsRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ReleaseHoldsRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ReleaseHoldsRequest;
    static deserializeBinaryFromReader(message: ReleaseHoldsRequest, reader: jspb.BinaryReader): ReleaseHoldsRequest;
}

export namespace ReleaseHoldsRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        orderId: string,
        holdIdsList: Array<string>,
    }
}

export class ReleaseHoldsResponse extends jspb.Message { 
    getReleasedCount(): number;
    setReleasedCount(value: number): ReleaseHoldsResponse;
    getWasAlreadyReleased(): boolean;
    setWasAlreadyReleased(value: boolean): ReleaseHoldsResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ReleaseHoldsResponse.AsObject;
    static toObject(includeInstance: boolean, msg: ReleaseHoldsResponse): ReleaseHoldsResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ReleaseHoldsResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ReleaseHoldsResponse;
    static deserializeBinaryFromReader(message: ReleaseHoldsResponse, reader: jspb.BinaryReader): ReleaseHoldsResponse;
}

export namespace ReleaseHoldsResponse {
    export type AsObject = {
        releasedCount: number,
        wasAlreadyReleased: boolean,
    }
}

export class ConfirmHoldsRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): ConfirmHoldsRequest;
    getOrderId(): string;
    setOrderId(value: string): ConfirmHoldsRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ConfirmHoldsRequest.AsObject;
    static toObject(includeInstance: boolean, msg: ConfirmHoldsRequest): ConfirmHoldsRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ConfirmHoldsRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ConfirmHoldsRequest;
    static deserializeBinaryFromReader(message: ConfirmHoldsRequest, reader: jspb.BinaryReader): ConfirmHoldsRequest;
}

export namespace ConfirmHoldsRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        orderId: string,
    }
}

export class ConfirmHoldsResponse extends jspb.Message { 
    getConfirmationId(): string;
    setConfirmationId(value: string): ConfirmHoldsResponse;
    getWasAlreadyConfirmed(): boolean;
    setWasAlreadyConfirmed(value: boolean): ConfirmHoldsResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ConfirmHoldsResponse.AsObject;
    static toObject(includeInstance: boolean, msg: ConfirmHoldsResponse): ConfirmHoldsResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ConfirmHoldsResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ConfirmHoldsResponse;
    static deserializeBinaryFromReader(message: ConfirmHoldsResponse, reader: jspb.BinaryReader): ConfirmHoldsResponse;
}

export namespace ConfirmHoldsResponse {
    export type AsObject = {
        confirmationId: string,
        wasAlreadyConfirmed: boolean,
    }
}

export class IssueTicketsRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): IssueTicketsRequest;
    getOrderId(): string;
    setOrderId(value: string): IssueTicketsRequest;

    hasTicketPayload(): boolean;
    clearTicketPayload(): void;
    getTicketPayload(): google_protobuf_struct_pb.Struct | undefined;
    setTicketPayload(value?: google_protobuf_struct_pb.Struct): IssueTicketsRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): IssueTicketsRequest.AsObject;
    static toObject(includeInstance: boolean, msg: IssueTicketsRequest): IssueTicketsRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: IssueTicketsRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): IssueTicketsRequest;
    static deserializeBinaryFromReader(message: IssueTicketsRequest, reader: jspb.BinaryReader): IssueTicketsRequest;
}

export namespace IssueTicketsRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        orderId: string,
        ticketPayload?: google_protobuf_struct_pb.Struct.AsObject,
    }
}

export class IssueTicketsResponse extends jspb.Message { 
    clearTicketsList(): void;
    getTicketsList(): Array<Ticket>;
    setTicketsList(value: Array<Ticket>): IssueTicketsResponse;
    addTickets(value?: Ticket, index?: number): Ticket;
    getWasAlreadyIssued(): boolean;
    setWasAlreadyIssued(value: boolean): IssueTicketsResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): IssueTicketsResponse.AsObject;
    static toObject(includeInstance: boolean, msg: IssueTicketsResponse): IssueTicketsResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: IssueTicketsResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): IssueTicketsResponse;
    static deserializeBinaryFromReader(message: IssueTicketsResponse, reader: jspb.BinaryReader): IssueTicketsResponse;
}

export namespace IssueTicketsResponse {
    export type AsObject = {
        ticketsList: Array<Ticket.AsObject>,
        wasAlreadyIssued: boolean,
    }
}

export class Ticket extends jspb.Message { 
    getTicketId(): string;
    setTicketId(value: string): Ticket;
    getOrderId(): string;
    setOrderId(value: string): Ticket;
    getEventId(): string;
    setEventId(value: string): Ticket;
    getTierId(): string;
    setTierId(value: string): Ticket;
    getSeatId(): string;
    setSeatId(value: string): Ticket;
    getStatus(): TicketStatus;
    setStatus(value: TicketStatus): Ticket;
    getRedemptionToken(): string;
    setRedemptionToken(value: string): Ticket;
    getVersion(): number;
    setVersion(value: number): Ticket;

    hasIssuedAt(): boolean;
    clearIssuedAt(): void;
    getIssuedAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setIssuedAt(value?: google_protobuf_timestamp_pb.Timestamp): Ticket;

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
        orderId: string,
        eventId: string,
        tierId: string,
        seatId: string,
        status: TicketStatus,
        redemptionToken: string,
        version: number,
        issuedAt?: google_protobuf_timestamp_pb.Timestamp.AsObject,
    }
}

export class RevokeTicketsRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): RevokeTicketsRequest;
    getOrderId(): string;
    setOrderId(value: string): RevokeTicketsRequest;
    clearTicketIdsList(): void;
    getTicketIdsList(): Array<string>;
    setTicketIdsList(value: Array<string>): RevokeTicketsRequest;
    addTicketIds(value: string, index?: number): string;
    getReason(): string;
    setReason(value: string): RevokeTicketsRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): RevokeTicketsRequest.AsObject;
    static toObject(includeInstance: boolean, msg: RevokeTicketsRequest): RevokeTicketsRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: RevokeTicketsRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): RevokeTicketsRequest;
    static deserializeBinaryFromReader(message: RevokeTicketsRequest, reader: jspb.BinaryReader): RevokeTicketsRequest;
}

export namespace RevokeTicketsRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        orderId: string,
        ticketIdsList: Array<string>,
        reason: string,
    }
}

export class RevokeTicketsResponse extends jspb.Message { 
    getRevokedCount(): number;
    setRevokedCount(value: number): RevokeTicketsResponse;
    getWasAlreadyRevoked(): boolean;
    setWasAlreadyRevoked(value: boolean): RevokeTicketsResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): RevokeTicketsResponse.AsObject;
    static toObject(includeInstance: boolean, msg: RevokeTicketsResponse): RevokeTicketsResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: RevokeTicketsResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): RevokeTicketsResponse;
    static deserializeBinaryFromReader(message: RevokeTicketsResponse, reader: jspb.BinaryReader): RevokeTicketsResponse;
}

export namespace RevokeTicketsResponse {
    export type AsObject = {
        revokedCount: number,
        wasAlreadyRevoked: boolean,
    }
}

export class GetOrderFulfillmentStateRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): GetOrderFulfillmentStateRequest;
    getOrderId(): string;
    setOrderId(value: string): GetOrderFulfillmentStateRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): GetOrderFulfillmentStateRequest.AsObject;
    static toObject(includeInstance: boolean, msg: GetOrderFulfillmentStateRequest): GetOrderFulfillmentStateRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: GetOrderFulfillmentStateRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): GetOrderFulfillmentStateRequest;
    static deserializeBinaryFromReader(message: GetOrderFulfillmentStateRequest, reader: jspb.BinaryReader): GetOrderFulfillmentStateRequest;
}

export namespace GetOrderFulfillmentStateRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        orderId: string,
    }
}

export class GetOrderFulfillmentStateResponse extends jspb.Message { 
    getState(): GetOrderFulfillmentStateResponse.State;
    setState(value: GetOrderFulfillmentStateResponse.State): GetOrderFulfillmentStateResponse;
    clearHoldIdsList(): void;
    getHoldIdsList(): Array<string>;
    setHoldIdsList(value: Array<string>): GetOrderFulfillmentStateResponse;
    addHoldIds(value: string, index?: number): string;
    getTicketCount(): number;
    setTicketCount(value: number): GetOrderFulfillmentStateResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): GetOrderFulfillmentStateResponse.AsObject;
    static toObject(includeInstance: boolean, msg: GetOrderFulfillmentStateResponse): GetOrderFulfillmentStateResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: GetOrderFulfillmentStateResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): GetOrderFulfillmentStateResponse;
    static deserializeBinaryFromReader(message: GetOrderFulfillmentStateResponse, reader: jspb.BinaryReader): GetOrderFulfillmentStateResponse;
}

export namespace GetOrderFulfillmentStateResponse {
    export type AsObject = {
        state: GetOrderFulfillmentStateResponse.State,
        holdIdsList: Array<string>,
        ticketCount: number,
    }

    export enum State {
    STATE_UNSPECIFIED = 0,
    HELD = 1,
    CONFIRMED = 2,
    ISSUED = 3,
    RELEASED = 4,
    REVOKED = 5,
    }

}

export class ListTicketsForOrderRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): ListTicketsForOrderRequest;
    getOrderId(): string;
    setOrderId(value: string): ListTicketsForOrderRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ListTicketsForOrderRequest.AsObject;
    static toObject(includeInstance: boolean, msg: ListTicketsForOrderRequest): ListTicketsForOrderRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ListTicketsForOrderRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ListTicketsForOrderRequest;
    static deserializeBinaryFromReader(message: ListTicketsForOrderRequest, reader: jspb.BinaryReader): ListTicketsForOrderRequest;
}

export namespace ListTicketsForOrderRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        orderId: string,
    }
}

export class ListTicketsForOrderResponse extends jspb.Message { 
    clearTicketsList(): void;
    getTicketsList(): Array<Ticket>;
    setTicketsList(value: Array<Ticket>): ListTicketsForOrderResponse;
    addTickets(value?: Ticket, index?: number): Ticket;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ListTicketsForOrderResponse.AsObject;
    static toObject(includeInstance: boolean, msg: ListTicketsForOrderResponse): ListTicketsForOrderResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ListTicketsForOrderResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ListTicketsForOrderResponse;
    static deserializeBinaryFromReader(message: ListTicketsForOrderResponse, reader: jspb.BinaryReader): ListTicketsForOrderResponse;
}

export namespace ListTicketsForOrderResponse {
    export type AsObject = {
        ticketsList: Array<Ticket.AsObject>,
    }
}

export class ListAvailableSeatsRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): ListAvailableSeatsRequest;
    getEventId(): string;
    setEventId(value: string): ListAvailableSeatsRequest;
    getTierId(): string;
    setTierId(value: string): ListAvailableSeatsRequest;
    getLimit(): number;
    setLimit(value: number): ListAvailableSeatsRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ListAvailableSeatsRequest.AsObject;
    static toObject(includeInstance: boolean, msg: ListAvailableSeatsRequest): ListAvailableSeatsRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ListAvailableSeatsRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ListAvailableSeatsRequest;
    static deserializeBinaryFromReader(message: ListAvailableSeatsRequest, reader: jspb.BinaryReader): ListAvailableSeatsRequest;
}

export namespace ListAvailableSeatsRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        eventId: string,
        tierId: string,
        limit: number,
    }
}

export class ListAvailableSeatsResponse extends jspb.Message { 
    clearSeatsList(): void;
    getSeatsList(): Array<ListAvailableSeatsResponse.AvailableSeat>;
    setSeatsList(value: Array<ListAvailableSeatsResponse.AvailableSeat>): ListAvailableSeatsResponse;
    addSeats(value?: ListAvailableSeatsResponse.AvailableSeat, index?: number): ListAvailableSeatsResponse.AvailableSeat;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ListAvailableSeatsResponse.AsObject;
    static toObject(includeInstance: boolean, msg: ListAvailableSeatsResponse): ListAvailableSeatsResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ListAvailableSeatsResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ListAvailableSeatsResponse;
    static deserializeBinaryFromReader(message: ListAvailableSeatsResponse, reader: jspb.BinaryReader): ListAvailableSeatsResponse;
}

export namespace ListAvailableSeatsResponse {
    export type AsObject = {
        seatsList: Array<ListAvailableSeatsResponse.AvailableSeat.AsObject>,
    }


    export class AvailableSeat extends jspb.Message { 
        getSeatId(): string;
        setSeatId(value: string): AvailableSeat;
        getSectionId(): string;
        setSectionId(value: string): AvailableSeat;
        getSeatLabel(): string;
        setSeatLabel(value: string): AvailableSeat;
        getTierId(): string;
        setTierId(value: string): AvailableSeat;

        serializeBinary(): Uint8Array;
        toObject(includeInstance?: boolean): AvailableSeat.AsObject;
        static toObject(includeInstance: boolean, msg: AvailableSeat): AvailableSeat.AsObject;
        static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
        static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
        static serializeBinaryToWriter(message: AvailableSeat, writer: jspb.BinaryWriter): void;
        static deserializeBinary(bytes: Uint8Array): AvailableSeat;
        static deserializeBinaryFromReader(message: AvailableSeat, reader: jspb.BinaryReader): AvailableSeat;
    }

    export namespace AvailableSeat {
        export type AsObject = {
            seatId: string,
            sectionId: string,
            seatLabel: string,
            tierId: string,
        }
    }

}

export class ValidateTicketForRedemptionRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): ValidateTicketForRedemptionRequest;
    getRedemptionToken(): string;
    setRedemptionToken(value: string): ValidateTicketForRedemptionRequest;
    getScannerId(): string;
    setScannerId(value: string): ValidateTicketForRedemptionRequest;
    getEventId(): string;
    setEventId(value: string): ValidateTicketForRedemptionRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ValidateTicketForRedemptionRequest.AsObject;
    static toObject(includeInstance: boolean, msg: ValidateTicketForRedemptionRequest): ValidateTicketForRedemptionRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ValidateTicketForRedemptionRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ValidateTicketForRedemptionRequest;
    static deserializeBinaryFromReader(message: ValidateTicketForRedemptionRequest, reader: jspb.BinaryReader): ValidateTicketForRedemptionRequest;
}

export namespace ValidateTicketForRedemptionRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        redemptionToken: string,
        scannerId: string,
        eventId: string,
    }
}

export class ValidateTicketForRedemptionResponse extends jspb.Message { 
    getVerdict(): ValidateTicketForRedemptionResponse.Verdict;
    setVerdict(value: ValidateTicketForRedemptionResponse.Verdict): ValidateTicketForRedemptionResponse;

    hasTicket(): boolean;
    clearTicket(): void;
    getTicket(): Ticket | undefined;
    setTicket(value?: Ticket): ValidateTicketForRedemptionResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): ValidateTicketForRedemptionResponse.AsObject;
    static toObject(includeInstance: boolean, msg: ValidateTicketForRedemptionResponse): ValidateTicketForRedemptionResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: ValidateTicketForRedemptionResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): ValidateTicketForRedemptionResponse;
    static deserializeBinaryFromReader(message: ValidateTicketForRedemptionResponse, reader: jspb.BinaryReader): ValidateTicketForRedemptionResponse;
}

export namespace ValidateTicketForRedemptionResponse {
    export type AsObject = {
        verdict: ValidateTicketForRedemptionResponse.Verdict,
        ticket?: Ticket.AsObject,
    }

    export enum Verdict {
    VERDICT_UNSPECIFIED = 0,
    VALID = 1,
    ALREADY_REDEEMED = 2,
    REVOKED = 3,
    WRONG_EVENT = 4,
    NOT_FOUND = 5,
    }

}

export class RecordRedemptionRequest extends jspb.Message { 

    hasCtx(): boolean;
    clearCtx(): void;
    getCtx(): common_pb.RequestContext | undefined;
    setCtx(value?: common_pb.RequestContext): RecordRedemptionRequest;
    getRedemptionToken(): string;
    setRedemptionToken(value: string): RecordRedemptionRequest;
    getScannerId(): string;
    setScannerId(value: string): RecordRedemptionRequest;
    getEventId(): string;
    setEventId(value: string): RecordRedemptionRequest;

    hasScannedAt(): boolean;
    clearScannedAt(): void;
    getScannedAt(): google_protobuf_timestamp_pb.Timestamp | undefined;
    setScannedAt(value?: google_protobuf_timestamp_pb.Timestamp): RecordRedemptionRequest;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): RecordRedemptionRequest.AsObject;
    static toObject(includeInstance: boolean, msg: RecordRedemptionRequest): RecordRedemptionRequest.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: RecordRedemptionRequest, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): RecordRedemptionRequest;
    static deserializeBinaryFromReader(message: RecordRedemptionRequest, reader: jspb.BinaryReader): RecordRedemptionRequest;
}

export namespace RecordRedemptionRequest {
    export type AsObject = {
        ctx?: common_pb.RequestContext.AsObject,
        redemptionToken: string,
        scannerId: string,
        eventId: string,
        scannedAt?: google_protobuf_timestamp_pb.Timestamp.AsObject,
    }
}

export class RecordRedemptionResponse extends jspb.Message { 
    getWasAlreadyRedeemed(): boolean;
    setWasAlreadyRedeemed(value: boolean): RecordRedemptionResponse;

    hasTicket(): boolean;
    clearTicket(): void;
    getTicket(): Ticket | undefined;
    setTicket(value?: Ticket): RecordRedemptionResponse;

    serializeBinary(): Uint8Array;
    toObject(includeInstance?: boolean): RecordRedemptionResponse.AsObject;
    static toObject(includeInstance: boolean, msg: RecordRedemptionResponse): RecordRedemptionResponse.AsObject;
    static extensions: {[key: number]: jspb.ExtensionFieldInfo<jspb.Message>};
    static extensionsBinary: {[key: number]: jspb.ExtensionFieldBinaryInfo<jspb.Message>};
    static serializeBinaryToWriter(message: RecordRedemptionResponse, writer: jspb.BinaryWriter): void;
    static deserializeBinary(bytes: Uint8Array): RecordRedemptionResponse;
    static deserializeBinaryFromReader(message: RecordRedemptionResponse, reader: jspb.BinaryReader): RecordRedemptionResponse;
}

export namespace RecordRedemptionResponse {
    export type AsObject = {
        wasAlreadyRedeemed: boolean,
        ticket?: Ticket.AsObject,
    }
}

export enum TicketStatus {
    TICKET_STATUS_UNSPECIFIED = 0,
    TICKET_VALID = 1,
    TICKET_REDEEMED = 2,
    TICKET_REVOKED = 3,
}
