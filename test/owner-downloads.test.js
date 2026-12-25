import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import { unzipSync } from "fflate";
import { openDB, PART, revision } from "../server/core.js";
import { Service } from "../server/service.js";
import { createApp } from "../server/app.js";
import { registerDownloads } from "../server/downloads.js";
import { FakeStore } from "./fake.js";
import {
  canDownloadTransfer,
  ownerTransferPaths,
} from "#src/entities/transfer/lib/downloads.js";

const env = {
  PUBLIC_URL: "http://localhost",
  ADMIN_PASSWORD: "a-long-owner-password",
  S3_ENDPOINT: "https://s3.test",
};
async function setup() {
  const db = openDB(":memory:"),
    store = new FakeStore(),
    service = new Service(db, store),
    app = createApp(service, env),
    agent = request.agent(app);
  await agent
    .post("/api/login")
    .set("Origin", env.PUBLIC_URL)
    .send({ password: env.ADMIN_PASSWORD })
    .expect(200);
  return { db, store, service, app, agent };
}
async function upload(service, store, contents, password = "") {
  const id = service.create(
    contents.map(([name, b]) => ({ name, size: b.length })),
    3600,
    password,
  );
  for (let i = 0; i < contents.length; i++) {
    await service.init(id, i);
    const t = service.get(id),
      f = t.files[i],
      b = contents[i][1];
    if (b.length) {
      for (let p = 1; p <= Math.ceil(b.length / PART); p++)
        await store.send("UploadPart", {
          Key: f.key,
          UploadId: f.upload,
          PartNumber: p,
          Body: b.subarray((p - 1) * PART, p * PART),
        });
      await service.finishFile(id, i);
    }
  }
  await service.finish(id);
  return id;
}
const binary = (res, done) => {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => done(null, Buffer.concat(chunks)));
};

test("new owner download routes enforce requireOwner on their own", async () => {
  const app = express();
  let reads = 0;
  registerDownloads(app, {
    service: {
      get() {
        reads++;
        throw new Error("Must not read private metadata");
      },
    },
    requireOwner: (_req, res) => res.sendStatus(401),
  });
  for (const path of [
    "/api/transfers/private/download",
    "/api/transfers/private/files/0/download",
    "/api/transfers/private/selection?indices=%5B0%5D",
  ]) {
    await request(app).get(path).expect(401);
    await request(app).head(path).expect(401);
  }
  assert.equal(reads, 0);
});

test("owner download and selection endpoints stream original files, ZIPs and validators", async () => {
  const { app, agent, service, store, db } = await setup();
  const png = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082",
    "hex",
  );
  const large = Buffer.alloc(6 * 1024 * 1024, 65);
  const id = await upload(
    service,
    store,
    [
      ["notes.md", Buffer.from("hello")],
      ["photo.png", png],
      ["данные.bin", large],
    ],
    "123456",
  );
  await service.tick();
  const record = (await agent.get("/api/transfers")).body.find(
      (item) => item.id === id,
    ),
    rev = record.revision,
    base = "/api/transfers/" + id;
  assert.equal(rev, revision(service.get(id)));

  for (const path of [
    base + "/download",
    base + "/files/0/download",
    base + "/selection?indices=%5B0%5D",
  ]) {
    await request(app).get(path).expect(401);
    await request(app).head(path).expect(401);
  }

  const all = await agent
    .get(base + "/download?revision=" + rev)
    .buffer(true)
    .parse(binary)
    .expect(200)
    .expect("Content-Type", "application/octet-stream")
    .expect("Content-Disposition", /attachment/)
    .expect("Accept-Ranges", "bytes");
  assert.equal(all.headers.etag, service.get(id).output.etag);
  assert.ok(all.headers["last-modified"]);
  const entries = unzipSync(all.body);
  assert.deepEqual(Object.keys(entries), [
    "notes.md",
    "photo.png",
    "данные.bin",
  ]);
  assert.deepEqual(Buffer.from(entries["данные.bin"]), large);
  const head = await agent
    .head(base + "/download")
    .expect(200)
    .expect("Content-Length", String(all.body.length));
  assert.equal(head.headers.etag, all.headers.etag);
  const ranged = await agent
    .get(base + "/download")
    .set("Range", "bytes=0-9")
    .buffer(true)
    .parse(binary)
    .expect(206)
    .expect("Content-Range", `bytes 0-9/${all.body.length}`);
  assert.deepEqual(ranged.body, all.body.subarray(0, 10));
  await agent
    .get(base + "/download")
    .set("If-None-Match", all.headers.etag)
    .expect(304);
  await agent
    .get(base + "/download")
    .set("If-Match", '"old"')
    .expect(412);
  await agent.get(base + "/download?revision=stale").expect(409);
  await agent.head(base + "/download?revision=stale").expect(409);

  const member = await agent
    .get(base + "/files/2/download?revision=" + rev)
    .set("Range", "bytes=1024-2047")
    .buffer(true)
    .parse(binary)
    .expect(206)
    .expect("Content-Type", "application/octet-stream")
    .expect(
      "Content-Disposition",
      /attachment.*%D0%B4%D0%B0%D0%BD%D0%BD%D1%8B%D0%B5\.bin/i,
    );
  assert.deepEqual(member.body, large.subarray(1024, 2048));
  const text = await agent
    .get(base + "/files/0/download")
    .expect(200)
    .expect("Content-Disposition", /notes\.md/);
  assert.equal(text.body.toString(), "hello");
  await agent.get(base + "/files/0/download?revision=stale").expect(409);
  await agent.get(base + "/files/3/download").expect(404);
  await agent.get(base + "/files/-1/download").expect(404);
  await agent.get(base + "/files/nope/download").expect(404);

  const selection = await agent
    .get(base + "/selection")
    .query({ indices: JSON.stringify([2, 0]), revision: rev })
    .buffer(true)
    .parse(binary)
    .expect(200)
    .expect("Content-Type", /application\/zip/)
    .expect("Content-Disposition", /attachment/);
  const selected = unzipSync(selection.body);
  assert.deepEqual(Object.keys(selected), ["данные.bin", "notes.md"]);
  assert.deepEqual(Buffer.from(selected["данные.bin"]), large);
  assert.equal(Buffer.from(selected["notes.md"]).toString(), "hello");
  await agent
    .head(base + "/selection")
    .query({ indices: JSON.stringify([0, 1]) })
    .expect(200)
    .expect("Content-Type", /application\/zip/);
  await agent
    .get(base + "/selection")
    .query({ indices: JSON.stringify([0]), revision: rev })
    .expect(303)
    .expect(
      "Location",
      base + "/files/0/download?revision=" + encodeURIComponent(rev),
    );
  await agent
    .get(base + "/selection")
    .query({ indices: JSON.stringify([1]) })
    .expect(303)
    .expect("Location", base + "/files/1/download");
  await agent
    .get(base + "/selection?revision=stale&indices=%5B1%5D")
    .expect(409);
  await agent
    .head(base + "/selection?revision=stale&indices=%5B1%5D")
    .expect(409);
  await agent
    .post(base + "/selection")
    .set("Origin", env.PUBLIC_URL)
    .query({ indices: JSON.stringify([1]) })
    .expect(405);
  for (const query of [
    "",
    "?indices=not-json",
    "?indices=null",
    "?indices=%5B%5D",
    "?indices=%5B0%2C0%5D",
    "?indices=%5B3%5D",
    "?indices=%5B-1%5D",
    "?indices=%5B%220%22%5D",
    "?indices=%5B0.5%5D",
  ])
    await agent.get(base + "/selection" + query).expect(400);

  const uploading = service.create([{ name: "x.txt", size: 1 }], 3600, "");
  await agent.get("/api/transfers/" + uploading + "/download").expect(404);
  await agent
    .get("/api/transfers/" + uploading + "/selection?indices=%5B0%5D")
    .expect(404);
  await agent
    .get("/api/transfers/" + uploading + "/files/0/download")
    .expect(404);

  const child = service.append(
    id,
    [{ name: "child.txt", size: 1 }],
    revision(service.get(id)),
  );
  await agent.get("/api/transfers/" + child.id + "/download").expect(404);
  await agent
    .get("/api/transfers/" + child.id + "/selection?indices=%5B0%5D")
    .expect(404);
  service.delete(child.id);

  const empty = await upload(service, store, [["empty.txt", Buffer.from("x")]]);
  db.prepare("UPDATE transfers SET state='empty',output=NULL WHERE id=?").run(
    empty,
  );
  await agent.get("/api/transfers/" + empty + "/download").expect(404);
  await agent
    .get("/api/transfers/" + empty + "/selection?indices=%5B0%5D")
    .expect(404);
  db.prepare("UPDATE transfers SET state='ready',output=NULL WHERE id=?").run(
    empty,
  );
  await agent.get("/api/transfers/" + empty + "/download").expect(409);
  await agent
    .get("/api/transfers/" + empty + "/selection?indices=%5B0%5D")
    .expect(409);

  const expired = await upload(service, store, [["old.txt", Buffer.from("x")]]);
  db.prepare("UPDATE transfers SET expires=? WHERE id=?").run(
    Date.now() - 1,
    expired,
  );
  await agent.get("/api/transfers/" + expired + "/download").expect(404);
  await agent
    .get("/api/transfers/" + expired + "/selection?indices=%5B0%5D")
    .expect(404);

  await agent
    .get(base + "/text/0")
    .expect(200)
    .expect("Content-Type", /text\/plain/);
  await agent
    .get(base + "/media/1")
    .expect(200)
    .expect("Content-Type", /image\/png/);
});

test("owner downloads leave password, expiry and one-time public policy intact", async () => {
  const { app, agent, service, store, db } = await setup();
  const id = await upload(
    service,
    store,
    [
      ["a.txt", Buffer.from("one")],
      ["b.txt", Buffer.from("two")],
    ],
    "123456",
  );
  await service.tick();
  db.prepare("UPDATE transfers SET one_time=1 WHERE id=?").run(id);
  const t = service.get(id),
    base = "/api/transfers/" + id,
    publicUrl = "/public/" + t.token;
  await agent
    .get(base + "/download")
    .buffer(true)
    .parse(binary)
    .expect(200);
  await agent.get(base + "/files/0/download").expect(200);
  await agent
    .get(base + "/selection")
    .query({ indices: JSON.stringify([0, 1]) })
    .buffer(true)
    .parse(binary)
    .expect(200);
  assert.equal(service.get(id).consumed, 0);
  await request(app)
    .get(publicUrl + "/download")
    .expect(401);
  await request(app)
    .post(publicUrl + "/unlock")
    .set("Origin", env.PUBLIC_URL)
    .send({ password: "x" })
    .expect(401);
  const recipient = request.agent(app);
  await recipient
    .post(publicUrl + "/unlock")
    .set("Origin", env.PUBLIC_URL)
    .send({ password: "123456" })
    .expect(200);
  await recipient
    .get(publicUrl + "/download")
    .buffer(true)
    .parse(binary)
    .expect(200);
  assert.equal(service.get(id).consumed, 1);
  await agent.get(base + "/download").expect(200);
  await request(app)
    .get(publicUrl + "/download")
    .expect(404);
});

test("owner download path and availability helpers stay revision and state aware", () => {
  const transfer = {
    id: "abc",
    revision: "rev/1",
    state: "ready",
    expires: null,
    files: [
      { name: "a.txt", size: 1 },
      { name: "dir/", size: 0 },
    ],
  };
  const paths = ownerTransferPaths(transfer);
  assert.equal(paths.all, "/api/transfers/abc/download?revision=rev%2F1");
  assert.equal(
    paths.file(0),
    "/api/transfers/abc/files/0/download?revision=rev%2F1",
  );
  assert.equal(paths.selection, "/api/transfers/abc/selection");
  assert.equal(paths.revision, "rev/1");
  assert.equal(
    ownerTransferPaths({ ...transfer, revision: "" }).all,
    "/api/transfers/abc/download",
  );
  assert.equal(canDownloadTransfer(transfer), true);
  for (const patch of [
    { state: "queued" },
    { state: "empty", files: [] },
    { expires: Date.now() - 1 },
    { appendState: "archiving" },
    { updates: { count: 1, error: "" } },
    { files: [{ name: "a.txt", size: 1, contentPending: true }] },
    { files: [{ name: "b.txt", size: 1, pending: true }] },
  ])
    assert.equal(canDownloadTransfer({ ...transfer, ...patch }), false);
  assert.equal(canDownloadTransfer(transfer, { pending: true }), false);
});
