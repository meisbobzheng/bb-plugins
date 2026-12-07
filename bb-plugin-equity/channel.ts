export const CHANGED_CHANNEL = "equity-changed";
export type ChangedKind = "data" | "chat";

export const LIMITS = { message: 8_000, attachmentBytes: 8 * 1024 * 1024, attachments: 3, importFiles: 6 } as const;
