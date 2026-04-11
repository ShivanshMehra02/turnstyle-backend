// Ticket comments. Append-only.
import { and, asc, eq } from "drizzle-orm";
import { ticketComments } from "../schema/tickets";
import type { Tx } from "../index";

export type CommentRow = typeof ticketComments.$inferSelect;
export type NewComment = typeof ticketComments.$inferInsert;

export async function addComment(
  tx: Tx,
  values: NewComment,
): Promise<CommentRow> {
  const [row] = await tx.insert(ticketComments).values(values).returning();
  if (!row) throw new Error("addComment: no row returned");
  return row;
}

export async function listComments(
  tx: Tx,
  tenantId: string,
  ticketId: string,
): Promise<CommentRow[]> {
  return tx
    .select()
    .from(ticketComments)
    .where(
      and(
        eq(ticketComments.tenantId, tenantId),
        eq(ticketComments.ticketId, ticketId),
      ),
    )
    .orderBy(asc(ticketComments.createdAt));
}
