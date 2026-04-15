import { zodToJsonSchema } from "zod-to-json-schema";
import {
  fileBody,
  statusBody,
  assignBody,
  commentBody,
} from "../routes/tickets";

export const FileTicketBody = zodToJsonSchema(fileBody, {
  target: "openApi3",
});
export const ChangeStatusBody = zodToJsonSchema(statusBody, {
  target: "openApi3",
});
export const AssignTicketBody = zodToJsonSchema(assignBody, {
  target: "openApi3",
});
export const AddCommentBody = zodToJsonSchema(commentBody, {
  target: "openApi3",
});
