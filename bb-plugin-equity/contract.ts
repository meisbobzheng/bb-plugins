import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { LIMITS } from "./channel";
import { changeSchema, dataSchema, extractionSchema } from "./schema";

export const chatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  at: z.string(),
  attachments: z.array(z.string()),
  changes: z.array(changeSchema),
  status: z.enum(["none", "pending", "applied", "dismissed"]),
  error: z.string().nullable(),
});

export const attachmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  base64: z.string().max(Math.ceil((LIMITS.attachmentBytes * 4) / 3) + 4),
});
export type Attachment = z.infer<typeof attachmentSchema>;

const dataResult = z.object({ data: dataSchema.nullable(), error: z.string().nullable() });

export const rpcContract = defineRpcContract({
  data_get: { input: z.null(), output: dataResult },
  data_save: { input: z.object({ data: dataSchema }), output: z.object({ data: dataSchema }) },
  data_apply: { input: z.object({ changes: z.array(changeSchema).min(1).max(40), messageId: z.string().optional() }), output: z.object({ data: dataSchema }) },
  data_reset: { input: z.object({ to: z.enum(["empty", "demo"]) }), output: z.object({ data: dataSchema }) },
  chat_list: { input: z.null(), output: z.object({ messages: z.array(chatMessageSchema), error: z.string().nullable() }) },
  chat_send: {
    input: z.object({ message: z.string().trim().min(1).max(LIMITS.message), attachments: z.array(attachmentSchema).max(LIMITS.attachments).default([]), context: z.string().max(200).default("") }),
    output: z.object({ reply: chatMessageSchema }),
  },
  import_extract: { input: z.object({ files: z.array(attachmentSchema).min(1).max(LIMITS.importFiles) }), output: z.object({ extraction: extractionSchema }) },
  chat_dismiss: { input: z.object({ messageId: z.string() }), output: z.object({ ok: z.boolean() }) },
  chat_clear: { input: z.null(), output: z.object({ ok: z.boolean() }) },
  status: { input: z.null(), output: z.object({ claude: z.object({ available: z.boolean(), path: z.string(), model: z.string() }) }) },
});
