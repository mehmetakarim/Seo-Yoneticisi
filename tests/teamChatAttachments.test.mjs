import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const location = {
  workspace: "10000000-0000-0000-0000-000000000001",
  sender: "20000000-0000-0000-0000-000000000001",
  message: "30000000-0000-0000-0000-000000000001",
};
let vite, files;

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: "silent",
  });
  files = await vite.ssrLoadModule("/src/teamChatAttachments.ts");
});
after(async () => { await vite?.close(); });

test("private attachment reads use the authenticated Storage path and uploads retain the original path", () => {
  const base = "https://team-chat.example.test/storage/v1/object";
  const object = `${location.workspace}/${location.sender}/${location.message}/40000000-0000-0000-0000-000000000001`;
  const legacy = `${base}/team-chat-attachments/${object}`;
  const authenticated = `${base}/authenticated/team-chat-attachments/${object}`;
  assert.equal(files.chatAttachmentStorageTarget(base, legacy, "GET"), authenticated);
  assert.equal(files.chatAttachmentStorageTarget(base, legacy, "POST"), legacy);
  assert.equal(files.chatAttachmentStorageTarget(base, authenticated, "GET"), authenticated);
  assert.equal(files.chatAttachmentStorageTarget(base, `${base}/team-avatars/${object}`, "GET"), undefined);
});

test("sniffs attachment contents and normalizes the filename before upload", async () => {
  const pdf = await files.prepareChatAttachment(new File(["%PDF-1.7\n"], "ölçü\u202E.html", { type: "text/html" }));
  assert.equal(pdf.mime, "application/pdf");
  assert.equal(pdf.name, "ölçü.pdf");
  assert.equal(pdf.file.type, "application/pdf");
  await assert.rejects(files.prepareChatAttachment(new File(["<html></html>"], "report.pdf")), /PDF, JPG/);
  await assert.rejects(files.prepareChatAttachment(new File([new Uint8Array(6 * 1024 * 1024 + 1)], "large.pdf")), /6 MB/);
  assert.deepEqual(files.parseChatAttachments([pdf, pdf]), []);
  assert.deepEqual(files.parseChatAttachments([{ ...pdf, name: "../r.pdf" }]), []);
  assert.deepEqual(files.parseChatAttachments([{ ...pdf, bytes: -1 }]), []);
});

test("conflicting immutable uploads are accepted only when the saved bytes match", async () => {
  const attachment = await files.prepareChatAttachment(new File(["%PDF-1.7\n"], "offer.pdf"));
  const expectedPath = `${location.workspace}/${location.sender}/${location.message}/${attachment.id}`;
  let saved = attachment.file;
  const client = {
    storage: {
      from(bucket) {
        assert.equal(bucket, "team-chat-attachments");
        return {
          async upload(path, file, options) {
            assert.equal(path, expectedPath);
            assert.equal(file, attachment.file);
            assert.equal(options.upsert, false);
            return { error: { code: "KeyAlreadyExists" } };
          },
          async download(path) {
            assert.equal(path, expectedPath);
            return { data: saved };
          },
        };
      },
    },
  };
  const signal = new AbortController().signal;
  const { file, ...metadata } = attachment;
  assert.deepEqual(await files.uploadChatAttachments(client, location, [attachment], signal), [metadata]);
  saved = new Blob(["%PDF-1.6\n"], { type: "application/pdf" });
  await assert.rejects(files.uploadChatAttachments(client, location, [attachment], signal), /eşleşmiyor/);
});

test("does not render returned bytes whose contents contradict chat metadata", async () => {
  const attachment = await files.prepareChatAttachment(new File(["%PDF-1.7\n"], "offer.pdf"));
  const client = { storage: { from: () => ({ download: () => ({ data: new Blob(["test data"]) }) }) } };
  await assert.rejects(files.downloadChatAttachment(client, location, attachment), /doğrulanamadı/);
});

test("cancellation and missing infrastructure preserve distinct outcomes", async () => {
  const attachment = await files.prepareChatAttachment(new File(["%PDF-1.7\n"], "offer.pdf"));
  const controller = new AbortController();
  controller.abort();
  let requests = 0;
  const missingBucket = { code: "NoSuchBucket" };
  const client = { storage: { from: () => ({ upload: () => { ++requests; return { error: missingBucket }; } }) } };
  await assert.rejects(files.uploadChatAttachments(client, location, [attachment], controller.signal), { name: "AbortError" });
  assert.equal(requests, 0);
  await assert.rejects(files.uploadChatAttachments(client, location, [attachment], new AbortController().signal),
    (error) => error === missingBucket && files.chatAttachmentsSetupError(error));
  assert.equal(requests, 1);
});
