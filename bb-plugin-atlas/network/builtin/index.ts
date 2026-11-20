import type { NetFlow } from "../types.js";
import { FLOWS as BSS } from "./bss.js";
import { FLOWS as FIVE_G } from "./fiveg.js";
import { FLOWS as LTE } from "./lte.js";
import { FLOWS as SMS } from "./sms.js";

export const BUILTIN_FLOWS: readonly NetFlow[] = [...FIVE_G, ...LTE, ...SMS, ...BSS];
