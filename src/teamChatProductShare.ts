import type { ComputedRef, InjectionKey } from "vue";
import type { ChatProduct } from "./teamChatProduct";

export type ChatProductRecipient = {
  id: string;
  name: string;
  workspace: string;
  scopeVersion: number;
  canSend: boolean;
};

export const teamChatProductShareKey: InjectionKey<{
  recipient: ComputedRef<ChatProductRecipient | null>;
  send: (recipient: ChatProductRecipient, product: ChatProduct) => Promise<boolean | null>;
}> = Symbol("teamChatProductShare");
