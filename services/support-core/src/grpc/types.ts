/**
 * Hand-written TypeScript shapes for the gRPC contracts this service
 * implements (proto/server/*.proto) and the common envelope it consumes
 * (proto/common/common.proto). They mirror the proto schemas with camelCase
 * field names and string-literal-style enums — the same shape ts-proto
 * would emit, so handler code can hold plain JS objects without
 * round-tripping through google-protobuf classes.
 *
 * NOTE: lives at src/grpc/types.ts (NOT under generated/) so that
 * `bun proto:generate`, which wipes src/grpc/generated/, never deletes
 * this file. The protoc-gen-ts output under generated/server/*_pb.d.ts
 * is the wire-format jspb class shape; it is intentionally not consumed
 * by the runtime today. When the runtime is migrated off proto-loader the
 * two will be reconciled — until then keep this file in lockstep with
 * proto/server/*.proto and proto/common/common.proto by hand.
 */

// ----- common.proto (turnstyle.common.v1) -----

export interface RequestContext {
  tenantId: string;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
}

export interface PageRequest {
  pageSize: number;
  pageToken: string;
}

export interface PageResponse {
  nextPageToken: string;
}

// ----- support.proto (turnstyle.support.v1) -----

export type TicketCategory =
  | "TICKET_CATEGORY_UNSPECIFIED"
  | "BUYER_INQUIRY"
  | "DISPUTE"
  | "REFUND_FAILURE"
  | "PAYMENT_STUCK"
  | "MANUAL_REVIEW"
  | "DATA_CORRECTION"
  | "TENANT_PROVISIONING_FAILURE";

export type TicketStatus =
  | "TICKET_STATUS_UNSPECIFIED"
  | "OPEN"
  | "IN_PROGRESS"
  | "WAITING_ON_USER"
  | "RESOLVED"
  | "CLOSED";

export type TicketPriority =
  | "TICKET_PRIORITY_UNSPECIFIED"
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "URGENT";

export interface Ticket {
  ticketId: string;
  tenantId: string;
  category: TicketCategory;
  status: TicketStatus;
  priority: TicketPriority;
  subject: string;
  description: string;
  subjectRef: string;
  assigneeUserId: string;
  createdAt: string;
  updatedAt: string;
  slaDueAt: string;
  version: number;
}

export interface TicketEvent {
  eventId: string;
  ticketId: string;
  at: string;
  kind: string;
  actorId: string;
  payloadJson: string;
}

export interface FileTicketRequest {
  ctx?: RequestContext;
  category: TicketCategory;
  priority: TicketPriority;
  subject: string;
  description: string;
  subjectRef: string;
}

export interface FileTicketResponse {
  ticket: Ticket;
  wasAlreadyFiled: boolean;
}

export interface GetTicketRequest {
  ctx?: RequestContext;
  ticketId: string;
}

export interface GetTicketResponse {
  ticket: Ticket;
}

export interface UpdateTicketStatusRequest {
  ctx?: RequestContext;
  ticketId: string;
  newStatus: TicketStatus;
  expectedVersion: number;
}

export interface UpdateTicketStatusResponse {
  ticket: Ticket;
}

export interface AssignTicketRequest {
  ctx?: RequestContext;
  ticketId: string;
  assigneeUserId: string;
  expectedVersion: number;
}

export interface AssignTicketResponse {
  ticket: Ticket;
}

export interface AddCommentRequest {
  ctx?: RequestContext;
  ticketId: string;
  body: string;
  internalOnly: boolean;
}

export interface AddCommentResponse {
  commentId: string;
  ticket: Ticket;
}

export interface ListTicketsRequest {
  ctx?: RequestContext;
  statusIn: TicketStatus[];
  categoryIn: TicketCategory[];
  assigneeUserId: string;
  page?: PageRequest;
}

export interface ListTicketsResponse {
  tickets: Ticket[];
  page?: PageResponse;
}

export interface ListTicketEventsRequest {
  ctx?: RequestContext;
  ticketId: string;
  page?: PageRequest;
}

export interface ListTicketEventsResponse {
  events: TicketEvent[];
  page?: PageResponse;
}

// ----- sync.proto (turnstyle.sync.v1) -----

export type SyncOutcome =
  | "OUTCOME_UNSPECIFIED"
  | "APPLIED"
  | "NOOP_STALE"
  | "PARENT_MISSING";

export interface SyncAck {
  outcome: SyncOutcome;
  localVersion: number;
}

export interface TenantProjection {
  tenantId: string;
  displayName: string;
  slug: string;
  status: string;
  version: number;
  updatedAt?: string;
}

export interface UserProjection {
  userId: string;
  email: string;
  displayName: string;
  version: number;
}

export interface MembershipProjection {
  membershipId: string;
  tenantId: string;
  userId: string;
  roles: string[];
  version: number;
  revoked: boolean;
}

export interface BuyerProjection {
  buyerId: string;
  email: string;
  displayName: string;
  version: number;
}

export interface TicketProjection {
  ticketId: string;
  tenantId: string;
  eventId: string;
  buyerId: string;
  scanCodeHash: string;
  status: string;
  version: number;
  updatedAt?: string;
}

export interface SyncTenantRequest {
  ctx?: RequestContext;
  tenant: TenantProjection;
}
export interface SyncTenantResponse {
  ack: SyncAck;
}

export interface SyncUserRequest {
  ctx?: RequestContext;
  user: UserProjection;
}
export interface SyncUserResponse {
  ack: SyncAck;
}

export interface SyncMembershipRequest {
  ctx?: RequestContext;
  membership: MembershipProjection;
}
export interface SyncMembershipResponse {
  ack: SyncAck;
}

export interface SyncBuyerRequest {
  ctx?: RequestContext;
  buyer: BuyerProjection;
}
export interface SyncBuyerResponse {
  ack: SyncAck;
}

export interface SyncTicketRequest {
  ctx?: RequestContext;
  ticket: TicketProjection;
}
export interface SyncTicketResponse {
  ack: SyncAck;
}
