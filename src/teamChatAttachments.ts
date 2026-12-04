import type { SupabaseClient } from "@supabase/supabase-js";

const bucket = "team-chat-attachments";
const maxBytes = 6 * 1024 * 1024;
const maxNameLength = 160;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function chatAttachmentStorageTarget(storageBase: string, target: string, method: string): string | undefined {
  const legacy = `${storageBase}/${bucket}/`;
  const authenticated = `${storageBase}/authenticated/${bucket}/`;
  if (target.startsWith(authenticated)) return target;
  if (!target.startsWith(legacy)) return undefined;
  // StorageJS uses the compatibility GET path. Private chat files use the authenticated route.
  return method.toUpperCase() === "GET" ? authenticated + target.slice(legacy.length) : target;
}
const extensions = {
  "application/pdf": ["pdf"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
};
type AttachmentMime = keyof typeof extensions;
const invalidNameCharacters = /[\x00-\x1f\x7f/\\\u202a-\u202e\u2066-\u2069]/u;

export const maxChatAttachments = 4;
export const chatAttachmentAccept = Object.entries(extensions)
  .flatMap(([mime, endings]) => [mime, ...endings.map((ending) => `.${ending}`)]).join(",");

export type ChatAttachment = { id: string; name: string; mime: AttachmentMime; bytes: number };
export type PendingChatAttachment = ChatAttachment & { file: Blob };
type AttachmentPath = { workspace: string; sender: string; message: string };

function isAttachmentMime(value: unknown): value is AttachmentMime {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(extensions, value);
}

function hasMatchingExtension(name: string, mime: AttachmentMime) {
  return extensions[mime].some((extension) => name.toLowerCase().endsWith(`.${extension}`));
}

export function parseChatAttachments(value: unknown): ChatAttachment[] {
  if (!Array.isArray(value) || value.length > maxChatAttachments) return [];
  const files: ChatAttachment[] = [];
  const ids = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return [];
    const { id, name, mime, bytes } = entry as Partial<ChatAttachment>;
    if (typeof id !== "string" || !uuidPattern.test(id) || ids.has(id)
      || typeof name !== "string" || !name.trim() || [...name].length > maxNameLength || invalidNameCharacters.test(name)
      || !isAttachmentMime(mime) || !hasMatchingExtension(name, mime)
      || typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 1 || bytes > maxBytes) return [];
    files.push({ id, name, mime, bytes });
    ids.add(id);
  }
  return files;
}

async function attachmentMime(file: Blob): Promise<AttachmentMime | null> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...header);
  if (signature.startsWith("%PDF-")) return "application/pdf";
  if (signature.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (signature.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (signature.startsWith("RIFF") && signature.slice(8) === "WEBP") return "image/webp";
  if (signature.startsWith("GIF87a") || signature.startsWith("GIF89a")) return "image/gif";
  return null;
}

function safeAttachmentName(fileName: string, mime: AttachmentMime) {
  const clean = [...fileName.normalize("NFC")].filter((character) => !invalidNameCharacters.test(character)).join("").trim();
  const lastDot = clean.lastIndexOf(".");
  const extension = hasMatchingExtension(clean, mime) ? clean.slice(lastDot + 1).toLowerCase() : extensions[mime][0];
  const stem = (lastDot >= 0 ? clean.slice(0, lastDot) : clean).replace(/^[.\s]+|[.\s]+$/g, "") || "Dosya";
  return `${[...stem].slice(0, maxNameLength - extension.length - 1).join("")}.${extension}`;
}

export async function prepareChatAttachment(file: File): Promise<PendingChatAttachment> {
  if (file.size > maxBytes) throw new Error("Her dosya en fazla 6 MB olabilir.");
  const mime = await attachmentMime(file);
  if (!mime) throw new Error("PDF, JPG, PNG, WebP veya GIF dosyası seçin.");
  return { id: crypto.randomUUID(), name: safeAttachmentName(file.name, mime), mime, bytes: file.size,
    file: file.slice(0, file.size, mime) };
}

function storagePath({ workspace, sender, message }: AttachmentPath, file: ChatAttachment) {
  return `${workspace}/${sender}/${message}/${file.id}`;
}

function serverError(error: unknown) {
  return error && typeof error === "object"
    ? error as { code?: string; status?: number; statusCode?: string; message?: string }
    : {};
}

export function chatAttachmentsSetupError(error: unknown): boolean {
  const { code, message } = serverError(error);
  return ["NoSuchBucket", "PGRST202", "42883"].includes(code ?? "") || /^bucket not found\.?$/i.test(message ?? "");
}

function duplicateObject(error: unknown) {
  const { code, status, statusCode, message } = serverError(error);
  return ["ResourceAlreadyExists", "KeyAlreadyExists", "Duplicate"].includes(code ?? "") || status === 409 || statusCode === "409"
    || /^(the )?resource already exists\.?$/i.test(message ?? "");
}

export async function downloadChatAttachment(
  client: SupabaseClient, location: AttachmentPath, file: ChatAttachment, signal?: AbortSignal,
): Promise<Blob> {
  if (!parseChatAttachments([file]).length) throw new Error("Dosya bilgisi geçersiz.");
  const response = await client.storage.from(bucket).download(storagePath(location, file), {}, { cache: "no-store", signal });
  signal?.throwIfAborted();
  if (response.error) throw response.error;
  const content = response.data;
  if (content.size !== file.bytes || await attachmentMime(content) !== file.mime) {
    throw new Error("Dosyanın türü veya boyutu doğrulanamadı.");
  }
  return content.slice(0, content.size, file.mime);
}

export async function uploadChatAttachments(
  client: SupabaseClient, location: AttachmentPath, files: readonly PendingChatAttachment[], signal: AbortSignal,
): Promise<ChatAttachment[]> {
  const attachments = parseChatAttachments(files);
  if (attachments.length !== files.length) throw new Error("Dosya bilgisi geçersiz.");
  const storage = client.storage.from(bucket);
  for (const [index, attachment] of attachments.entries()) {
    signal.throwIfAborted();
    const { file } = files[index];
    if (file.size !== attachment.bytes || await attachmentMime(file) !== attachment.mime) {
      throw new Error("Dosyanın türü veya boyutu doğrulanamadı.");
    }
    signal.throwIfAborted();
    const response = await storage.upload(storagePath(location, attachment), file, { cacheControl: "0", upsert: false });
    signal.throwIfAborted();
    if (!response.error) continue;
    if (!duplicateObject(response.error)) throw response.error;
    // A lost response must keep the same ID. Never replace the existing object.
    const saved = await downloadChatAttachment(client, location, attachment, signal);
    const [source, existing] = await Promise.all([file.arrayBuffer(), saved.arrayBuffer()]);
    const originalBytes = new Uint8Array(source);
    const savedBytes = new Uint8Array(existing);
    if (!originalBytes.every((byte, offset) => byte === savedBytes[offset])) {
      throw new Error("Önceki yükleme bu dosyayla eşleşmiyor.");
    }
  }
  return attachments;
}
