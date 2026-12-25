import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import { unzipSync } from "fflate";
import { openDB, PART } from "../server/core.js";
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
  await service.tick();
  return id;
}
const parseBuffer = (res, cb) => {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};
const expectStale = (response) =>
  assert.ok([409, 412].includes(response.status));
test("owner download and selection routes require an explicit owner guard on their own", async () => {
  const app = express();
  let reads = 0;
  registerDownloads(app, {
    service: {
      get() {
        reads++;
        throw new Error("Must not read owner metadata");
      },
    },
    requireOwner: (req, res) => res.sendStatus(401),
  });
  for (const path of [
    "/api/transfers/private/download",
    "/api/transfers/private/files/0/download",
    "/api/transfers/private/selection?indices=%5B0%5D",
    "/api/transfers/private/media/0",
  ]) {
    await request(app).get(path).expect(401);
    await request(app).head(path).expect(401);
  }
  await request(app)
    .post("/api/transfers/private/selection")
    .send({ indices: "[0]" })
    .expect(401);
  assert.equal(reads, 0);
});
test("owner can stream all, member and selected downloads with revision checks without touching public policy", async () => {
  const { db, store, service, app, agent } = await setup();
  const note = Buffer.from("owner note"),
    data = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    second = Buffer.from("second file");
  const id = await upload(
    service,
    store,
    [
      ["note.txt", note],
      ["data.bin", data],
      ["second.md", second],
    ],
    "123456",
  );
  const record = (await agent.get("/api/transfers").expect(200)).body.find(
      (item) => item.id === id,
    ),
    path = "/api/transfers/" + id,
    query = "?revision=" + encodeURIComponent(record.revision);
  const all = await agent
    .get(path + "/download" + query)
    .buffer(true)
    .parse(parseBuffer)
    .expect(200)
    .expect("Content-Type", /application\/octet-stream/)
    .expect("Content-Disposition", /attachment/);
  const allZip = unzipSync(all.body);
  assert.deepEqual(Object.keys(allZip), ["note.txt", "data.bin", "second.md"]);
  assert.deepEqual(Buffer.from(allZip["note.txt"]), note);
  assert.deepEqual(Buffer.from(allZip["data.bin"]), data);
  assert.equal(all.headers.etag, service.get(id).output.etag);
  assert.ok(all.headers["last-modified"]);
  const member = await agent
    .get(path + "/files/1/download" + query)
    .buffer(true)
    .parse(parseBuffer)
    .expect(200)
    .expect("Content-Disposition", /data\.bin/)
    .expect("Accept-Ranges", "bytes");
  assert.deepEqual(member.body, data);
  await agent
    .head(path + "/files/1/download" + query)
    .expect(200)
    .expect("Content-Length", String(data.length));
  const partial = await agent
    .get(path + "/files/1/download" + query)
    .set("Range", "bytes=2-5")
    .buffer(true)
    .parse(parseBuffer)
    .expect(206)
    .expect("Content-Range", `bytes 2-5/${data.length}`);
  assert.deepEqual(partial.body, data.subarray(2, 6));
  await agent.get(path + "/files/99/download" + query).expect(404);
  await agent.get(path + "/files/x/download" + query).expect(404);
  const headSelection = await agent
    .head(
      path +
        "/selection?indices=" +
        encodeURIComponent("[2,0]") +
        "&revision=" +
        encodeURIComponent(record.revision),
    )
    .expect(200)
    .expect("Content-Type", /application\/zip/);
  assert.equal(headSelection.text || "", "");
  const zipped = await agent
    .get(
      path +
        "/selection?indices=" +
        encodeURIComponent("[2,0]") +
        "&revision=" +
        encodeURIComponent(record.revision),
    )
    .buffer(true)
    .parse(parseBuffer)
    .expect(200)
    .expect("Content-Type", /application\/zip/)
    .expect("Content-Disposition", /attachment/);
  const selected = unzipSync(zipped.body);
  assert.deepEqual(Object.keys(selected), ["second.md", "note.txt"]);
  assert.deepEqual(Buffer.from(selected["note.txt"]), note);
  assert.deepEqual(Buffer.from(selected["second.md"]), second);
  await agent
    .get(
      path +
        "/selection?indices=" +
        encodeURIComponent("[1]") +
        "&revision=" +
        encodeURIComponent(record.revision),
    )
    .expect(303)
    .expect(
      "Location",
      path +
        "/files/1/download?revision=" +
        encodeURIComponent(record.revision),
    );
  await agent
    .get(path + "/selection?indices=" + encodeURIComponent("[1]"))
    .expect(303)
    .expect("Location", path + "/files/1/download");
  const posted = await agent
    .post(path + "/selection?revision=" + encodeURIComponent(record.revision))
    .set("Origin", env.PUBLIC_URL)
    .type("form")
    .send({ indices: JSON.stringify([0, 2]) })
    .buffer(true)
    .parse(parseBuffer)
    .expect(200);
  assert.deepEqual(Object.keys(unzipSync(posted.body)), [
    "note.txt",
    "second.md",
  ]);
  for (const value of [
    "not-json",
    "[]",
    "[0,0]",
    "[0,3]",
    "[-1]",
    "[0.5]",
    '["0"]',
  ])
    await agent
      .get(path + "/selection?indices=" + encodeURIComponent(value))
      .expect(400);
  await agent.get(path + "/selection").expect(400);
  const stalePaths = [
    path + "/download?revision=stale",
    path + "/files/0/download?revision=stale",
    path +
      "/selection?indices=" +
      encodeURIComponent("[0,1]") +
      "&revision=stale",
  ];
  for (const stale of stalePaths) expectStale(await agent.get(stale));
  await agent
    .patch(path + "/settings")
    .set("Origin", env.PUBLIC_URL)
    .send({ oneTime: true })
    .expect(200);
  await agent
    .get(path + "/download" + query)
    .buffer(true)
    .parse(parseBuffer)
    .expect(200);
  await agent
    .get(
      path +
        "/selection?indices=" +
        encodeURIComponent("[0,2]") +
        "&revision=" +
        encodeURIComponent(record.revision),
    )
    .buffer(true)
    .parse(parseBuffer)
    .expect(200);
  assert.equal(service.get(id).consumed, 0);
  const token = service.get(id).token;
  await request(app)
    .get("/public/" + token + "/download")
    .expect(401);
  await agent.get(path + "/text/0").expect(200);
  db.close();
});
test("owner downloads reject unavailable, empty and output-less transfers", async () => {
  const { db, store, service, agent } = await setup();
  const id = await upload(service, store, [["file.txt", Buffer.from("ok")]]);
  const path = "/api/transfers/" + id;
  await agent.get("/api/transfers/missing/download").expect(404);
  await agent
    .get("/api/transfers/missing/selection?indices=%5B0%5D")
    .expect(404);
  const uploading = service.create(
    [{ name: "pending.bin", size: 1 }],
    3600,
    "",
  );
  await agent.get("/api/transfers/" + uploading + "/download").expect(404);
  await agent
    .get("/api/transfers/" + uploading + "/selection?indices=%5B0%5D")
    .expect(404);
  const record = (await agent.get("/api/transfers")).body.find(
    (item) => item.id === id,
  );
  const child = service.append(
    id,
    [{ name: "child.bin", size: 0 }],
    record.revision,
  );
  await agent.get("/api/transfers/" + child.id + "/download").expect(404);
  await agent
    .get("/api/transfers/" + child.id + "/selection?indices=%5B0%5D")
    .expect(404);
  db.prepare("UPDATE transfers SET expires=? WHERE id=?").run(
    Date.now() - 1,
    id,
  );
  await agent.get(path + "/download").expect(404);
  await agent.get(path + "/selection?indices=%5B0%5D").expect(404);
  db.prepare("UPDATE transfers SET expires=NULL WHERE id=?").run(id);
  const removed = await upload(service, store, [
    ["gone.txt", Buffer.from("x")],
  ]);
  service.removeFiles(
    removed,
    [0],
    (await agent.get("/api/transfers")).body.find((item) => item.id === removed)
      .revision,
  );
  await agent.get("/api/transfers/" + removed + "/download").expect(404);
  await agent
    .get("/api/transfers/" + removed + "/selection?indices=%5B0%5D")
    .expect(404);
  assert.equal(service.get(removed).state, "empty");
  await service.tick();
  db.prepare("UPDATE transfers SET output=? WHERE id=?").run(
    JSON.stringify({ ...service.get(id).output, key: null }),
    id,
  );
  await agent.get(path + "/download").expect(409);
  await agent.get(path + "/selection?indices=%5B0%5D").expect(409);
  db.close();
});
