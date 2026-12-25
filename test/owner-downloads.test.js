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
async function ready(service, store, contents, password = "") {
  const id = await upload(service, store, contents, password);
  await service.tick();
  if (
    service.get(id).state === "queued" ||
    service.get(id).state === "archiving"
  )
    await service.tick();
  assert.equal(service.get(id).state, "ready");
  return id;
}
const encoded = (value) => encodeURIComponent(JSON.stringify(value));
const parse = (res, cb) => {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

test("new owner download routes require authentication even without the owner router", async () => {
  let reads = 0;
  const app = express();
  registerDownloads(app, {
    service: {
      get() {
        reads++;
        throw new Error("Must not read private metadata");
      },
    },
    requireOwner: (req, res) => res.sendStatus(401),
  });
  for (const method of ["get", "head"]) {
    await request(app)[method]("/api/transfers/private/download").expect(401);
    await request(app)
      [method]("/api/transfers/private/files/0/download")
      .expect(401);
    await request(app)
      [method]("/api/transfers/private/selection?indices=%5B0%5D")
      .expect(401);
  }
  assert.equal(reads, 0);
});

test("owner downloads stream original bytes and archives with child metadata and ranges", async () => {
  const { agent, service, store } = await setup();
  const png = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082",
    "hex",
  );
  const large = Buffer.alloc(6 * 1024 * 1024, 65);
  const id = await ready(service, store, [
    ["photo.png", png],
    ["данные.bin", large],
    ["note.txt", Buffer.from("note")],
  ]);
  const t = service.get(id),
    record = (await agent.get("/api/transfers")).body.find(
      (item) => item.id === id,
    ),
    base = "/api/transfers/" + id;
  assert.equal(record.revision, revision(t));

  const all = await agent
    .get(base + "/download?revision=" + encodeURIComponent(record.revision))
    .buffer(true)
    .parse(parse)
    .expect(200)
    .expect("Content-Type", "application/octet-stream")
    .expect("Content-Disposition", /^attachment;/)
    .expect("Accept-Ranges", "bytes")
    .expect("Content-Length", String(t.output.size));
  assert.equal(all.headers.etag, t.output.etag);
  assert.ok(all.headers["last-modified"]);
  assert.ok(all.headers["content-disposition"].includes("filename="));
  assert.ok(all.headers["content-disposition"].includes("filename*=UTF-8''"));
  const archive = unzipSync(all.body);
  assert.deepEqual(Object.keys(archive), [
    "photo.png",
    "данные.bin",
    "note.txt",
  ]);
  assert.deepEqual(Buffer.from(archive["photo.png"]), png);
  assert.deepEqual(Buffer.from(archive["данные.bin"]), large);
  assert.deepEqual(Buffer.from(archive["note.txt"]), Buffer.from("note"));

  const head = await agent
    .head(base + "/download")
    .expect(200)
    .expect("Content-Length", String(t.output.size));
  assert.equal(head.headers.etag, t.output.etag);
  assert.equal(
    head.headers["content-disposition"],
    all.headers["content-disposition"],
  );

  const ranged = await agent
    .get(base + "/files/1/download")
    .set("Range", "bytes=1024-2047")
    .expect(206)
    .expect("Content-Range", "bytes 1024-2047/6291456")
    .expect("Content-Length", "1024")
    .expect("Content-Type", "application/octet-stream")
    .expect("Accept-Ranges", "bytes");
  assert.deepEqual(ranged.body, large.subarray(1024, 2048));
  assert.ok(ranged.headers["content-disposition"].startsWith("attachment;"));
  assert.ok(
    ranged.headers["content-disposition"].includes("filename*=UTF-8''"),
  );
  assert.ok(
    ranged.headers["content-disposition"].includes(
      encodeURIComponent("данные.bin"),
    ),
  );
  assert.equal(ranged.headers.etag, t.output.etag);

  await agent
    .head(base + "/files/2/download")
    .expect(200)
    .expect("Content-Length", "4")
    .expect("Content-Disposition", /filename="note\.txt"/);
  const imageDownload = await agent
    .get(base + "/files/0/download")
    .expect(200)
    .expect("Content-Type", "application/octet-stream")
    .expect("Content-Disposition", /^attachment;/);
  assert.deepEqual(imageDownload.body, png);
  await agent.get(base + "/files/9/download").expect(404);
  await agent.get(base + "/files/nope/download").expect(404);
  await agent
    .post(base + "/download")
    .set("Origin", env.PUBLIC_URL)
    .expect(405);

  const text = await agent
    .get(base + "/text/2")
    .expect(200)
    .expect("Content-Type", /text\/plain/);
  assert.equal(text.text, "note");
  await agent
    .get(base + "/media/0")
    .expect(200)
    .expect("Content-Type", "image/png")
    .expect("Content-Disposition", /^inline;/);
  await agent
    .get(base + "/media/0?download=1")
    .expect(200)
    .expect("Content-Disposition", /^attachment;/);

  const singleId = await ready(service, store, [
    ["only.txt", Buffer.from("single bytes")],
  ]);
  const single = await agent
    .get("/api/transfers/" + singleId + "/download")
    .expect(200)
    .expect("Content-Type", "application/octet-stream")
    .expect("Content-Disposition", /filename="only\.txt"/);
  assert.equal(single.body.toString(), "single bytes");
  assert.equal(
    (
      await agent
        .get("/api/transfers/" + singleId + "/files/0/download")
        .expect(200)
    ).body.toString(),
    "single bytes",
  );
});

test("owner selected downloads stream ZIPs, redirect one file and validate selections", async () => {
  const { agent, service, store } = await setup();
  const png = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082",
    "hex",
  );
  const id = await ready(service, store, [
    ["photo.png", png],
    ["data.bin", Buffer.from("binary")],
    ["note.txt", Buffer.from("note")],
  ]);
  const t = service.get(id),
    record = (await agent.get("/api/transfers")).body.find(
      (item) => item.id === id,
    ),
    base = "/api/transfers/" + id;

  const selection = await agent
    .get(base + "/selection?indices=" + encoded([2, 0]))
    .buffer(true)
    .parse(parse)
    .expect(200)
    .expect("Content-Type", "application/zip")
    .expect("Content-Disposition", /^attachment;/);
  const selected = unzipSync(selection.body);
  assert.deepEqual(Object.keys(selected), ["note.txt", "photo.png"]);
  assert.deepEqual(Buffer.from(selected["note.txt"]), Buffer.from("note"));
  assert.deepEqual(Buffer.from(selected["photo.png"]), png);

  await agent
    .head(base + "/selection?indices=" + encoded([2, 0]))
    .expect(200)
    .expect("Content-Type", "application/zip");

  const one = await agent
    .get(base + "/selection?indices=" + encoded([1]))
    .expect(303);
  assert.equal(one.headers.location, base + "/files/1/download");
  const oneWithRevision = await agent
    .get(
      base +
        "/selection?indices=" +
        encoded([1]) +
        "&revision=" +
        encodeURIComponent(record.revision),
    )
    .expect(303);
  assert.equal(
    oneWithRevision.headers.location,
    base + "/files/1/download?revision=" + encodeURIComponent(record.revision),
  );

  for (const indices of [
    undefined,
    "nope",
    "[]",
    encoded([0, 0]),
    encoded([3]),
    encoded([-1]),
    encoded(["0"]),
    encoded([0.5]),
  ]) {
    const query =
      indices === undefined ? "" : "?indices=" + encodeURIComponent(indices);
    await agent.get(base + "/selection" + query).expect(400);
  }
  await agent
    .post(base + "/selection?indices=" + encoded([0, 1]))
    .set("Origin", env.PUBLIC_URL)
    .expect(405);

  for (const path of [
    "/download",
    "/files/0/download",
    "/selection?indices=" + encoded([0, 1]),
  ]) {
    await agent
      .get(base + path + (path.includes("?") ? "&" : "?") + "revision=stale")
      .expect(409);
    await agent
      .head(base + path + (path.includes("?") ? "&" : "?") + "revision=stale")
      .expect(409);
  }
  await agent
    .get(
      base +
        "/selection?indices=" +
        encoded([0, 1]) +
        "&revision=" +
        encodeURIComponent(record.revision),
    )
    .buffer(true)
    .parse(parse)
    .expect(200);
  assert.equal(revision(service.get(id)), record.revision);
});

test("owner downloads reject unfinished, child, expired, empty and output-less transfers", async () => {
  const { db, agent, service, store } = await setup();
  const parent = await ready(service, store, [
    ["a.txt", Buffer.from("a")],
    ["b.txt", Buffer.from("b")],
  ]);

  const uploading = service.create([{ name: "new.txt", size: 3 }], 3600, "");
  const child = service.append(parent, [{ name: "child.txt", size: 0 }]).id;
  const empty = await ready(service, store, [["gone.txt", Buffer.from("x")]]);
  service.removeFiles(empty, [0]);
  assert.equal(service.get(empty).state, "empty");
  const expired = await ready(service, store, [["old.txt", Buffer.from("x")]]);
  db.prepare("UPDATE transfers SET expires=? WHERE id=?").run(
    Date.now() - 1,
    expired,
  );
  const outputless = await ready(service, store, [
    ["missing.txt", Buffer.from("x")],
  ]);
  db.prepare("UPDATE transfers SET output=NULL WHERE id=?").run(outputless);

  for (const id of [uploading, child, empty, expired]) {
    const base = "/api/transfers/" + id;
    await agent.get(base + "/download").expect(404);
    await agent.head(base + "/download").expect(404);
    await agent.get(base + "/files/0/download").expect(404);
    await agent.get(base + "/selection?indices=" + encoded([0])).expect(404);
  }
  await agent.get("/api/transfers/" + outputless + "/download").expect(409);
  await agent
    .get("/api/transfers/" + outputless + "/selection?indices=" + encoded([0]))
    .expect(409);
});

test("owner downloads stay private from one-time public policy and never consume the public link", async () => {
  const { db, app, agent, service, store } = await setup();
  const id = await ready(
    service,
    store,
    [
      ["a.txt", Buffer.from("a")],
      ["b.txt", Buffer.from("b")],
    ],
    "123456",
  );
  db.prepare("UPDATE transfers SET one_time=1,consumed=0 WHERE id=?").run(id);
  const t = service.get(id),
    base = "/api/transfers/" + id;
  await agent
    .get(base + "/download")
    .buffer(true)
    .parse(parse)
    .expect(200);
  await agent
    .get(base + "/selection?indices=" + encoded([0, 1]))
    .buffer(true)
    .parse(parse)
    .expect(200);
  assert.equal(service.get(id).consumed, 0);

  const publicUrl = "/public/" + t.token;
  await request(app)
    .get(publicUrl + "/download")
    .expect(401);
  await request(app)
    .get(publicUrl + "/selection?indices=" + encoded([0, 1]))
    .expect(401);
  const recipient = request.agent(app);
  await recipient
    .post(publicUrl + "/unlock")
    .set("Origin", env.PUBLIC_URL)
    .send({ password: "123456" })
    .expect(200);
  const publicDownload = await recipient
    .get(publicUrl + "/download")
    .buffer(true)
    .parse(parse)
    .expect(200);
  assert.ok(unzipSync(publicDownload.body)["a.txt"]);
  assert.equal(service.get(id).consumed, 1);
  await recipient.get(publicUrl).expect(404);
  await request(app)
    .get(publicUrl + "/download")
    .expect(404);
});
