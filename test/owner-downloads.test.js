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
    contents.map(([name, body]) => ({ name, size: body.length })),
    3600,
    password,
  );
  for (let i = 0; i < contents.length; i++) {
    await service.init(id, i);
    const file = service.get(id).files[i],
      body = contents[i][1];
    if (body.length) {
      for (let part = 1; part <= Math.ceil(body.length / PART); part++)
        await store.send("UploadPart", {
          Key: file.key,
          UploadId: file.upload,
          PartNumber: part,
          Body: body.subarray((part - 1) * PART, part * PART),
        });
      await service.finishFile(id, i);
    }
  }
  await service.finish(id);
  await service.tick();
  return id;
}

function parseBinary(res, callback) {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
}

test("new owner download routes require owner even when registerDownloads is mounted alone", async () => {
  const standalone = express();
  let reads = 0;
  registerDownloads(standalone, {
    service: {
      get() {
        reads++;
        throw new Error("Must not read private metadata");
      },
    },
    requireOwner: (req, res) => res.sendStatus(401),
  });
  const routes = [
    ["get", "/api/transfers/private/download"],
    ["head", "/api/transfers/private/download"],
    ["get", "/api/transfers/private/files/0/download"],
    ["head", "/api/transfers/private/files/0/download"],
    ["get", "/api/transfers/private/selection?indices=%5B0%5D"],
    ["head", "/api/transfers/private/selection?indices=%5B0%5D"],
  ];
  for (const [method, url] of routes)
    await request(standalone)[method](url).expect(401);
  assert.equal(reads, 0);

  const { app, service, store } = await setup();
  const id = await upload(service, store, [["note.txt", Buffer.from("note")]]);
  for (const [method, url] of routes)
    await request(app)[method](url.replace("private", id)).expect(401);
});

test("owner downloads all files and members with streaming metadata, ranges and exact bytes without consuming one-time links", async () => {
  const { app, agent, service, store } = await setup();
  const contents = [
    ["first.txt", Buffer.from("alpha data")],
    ["second.bin", Buffer.from([0, 255, 1, 2, 3])],
    ["third.txt", Buffer.from("gamma")],
  ];
  const id = await upload(service, store, contents, "123456");
  await agent
    .patch("/api/transfers/" + id + "/settings")
    .set("Origin", env.PUBLIC_URL)
    .send({ oneTime: true })
    .expect(200);
  const t = service.get(id);
  await request(app)
    .get("/public/" + t.token + "/download")
    .expect(401);

  const head = await agent
    .head("/api/transfers/" + id + "/download")
    .expect(200)
    .expect("Content-Type", /application\/octet-stream/)
    .expect("Content-Disposition", /attachment;/)
    .expect("Accept-Ranges", "bytes")
    .expect("ETag", t.output.etag);
  assert.equal(head.headers["content-length"], String(t.output.size));

  const all = await agent
    .get("/api/transfers/" + id + "/download")
    .expect(200)
    .expect("Content-Type", /application\/octet-stream/)
    .expect("Content-Disposition", /attachment; filename="files-/)
    .expect("Accept-Ranges", "bytes")
    .expect("ETag", t.output.etag);
  const entries = unzipSync(all.body);
  assert.deepEqual(
    Object.keys(entries),
    contents.map(([name]) => name),
  );
  for (const [name, body] of contents)
    assert.deepEqual(Buffer.from(entries[name]), body);

  const ranged = await agent
    .get("/api/transfers/" + id + "/download")
    .set("Range", "bytes=2-5")
    .expect(206);
  assert.equal(ranged.headers["content-range"], "bytes 2-5/" + t.output.size);
  assert.deepEqual(ranged.body, store.objects.get(t.output.key).subarray(2, 6));
  await agent
    .get("/api/transfers/" + id + "/download")
    .set("Range", "bytes=999999-")
    .expect(416);

  for (let index = 0; index < contents.length; index++) {
    const [name, body] = contents[index];
    const member = await agent
      .get("/api/transfers/" + id + "/files/" + index + "/download")
      .expect(200)
      .expect("Content-Type", /application\/octet-stream/)
      .expect("Content-Disposition", /attachment;/)
      .expect("Content-Disposition", new RegExp(name.replace(".", "\\.")));
    assert.deepEqual(member.body, body);
  }
  const memberHead = await agent
    .head("/api/transfers/" + id + "/files/1/download")
    .expect(200);
  assert.equal(memberHead.headers["content-length"], "5");
  const memberRange = await agent
    .get("/api/transfers/" + id + "/files/0/download")
    .set("Range", "bytes=1-4")
    .expect(206);
  assert.equal(memberRange.body.toString(), "lpha");
  assert.equal(memberRange.headers["content-range"], "bytes 1-4/10");

  assert.equal(service.get(id).consumed, 0);
  const locked = await request(app)
    .get("/public/" + t.token)
    .expect(200);
  assert.deepEqual(locked.body, { locked: true });
});

test("owner selection streams selected ZIPs, redirects one selected member and validates selections and revisions", async () => {
  const { app, agent, service, store } = await setup();
  const contents = [
    ["a.txt", Buffer.from("first")],
    ["b.bin", Buffer.from([1, 2, 3, 4])],
    ["c.txt", Buffer.from("third")],
  ];
  const id = await upload(service, store, contents);
  const t = service.get(id),
    current = revision(t),
    indices = (values) => encodeURIComponent(JSON.stringify(values));

  for (const url of [
    "/api/transfers/" + id + "/download?revision=old",
    "/api/transfers/" + id + "/files/0/download?revision=old",
    "/api/transfers/" +
      id +
      "/selection?indices=" +
      indices([0, 2]) +
      "&revision=old",
  ]) {
    const stale = await agent.get(url);
    assert.ok([409, 412].includes(stale.status), `${url}: ${stale.status}`);
  }
  const currentQuery = "?revision=" + encodeURIComponent(current);
  await agent
    .head("/api/transfers/" + id + "/download" + currentQuery)
    .expect(200);
  await agent
    .head(
      "/api/transfers/" +
        id +
        "/selection?indices=" +
        indices([0, 2]) +
        "&revision=" +
        encodeURIComponent(current),
    )
    .expect(200)
    .expect("Content-Type", /application\/zip/);

  const selection = await agent
    .get(
      "/api/transfers/" +
        id +
        "/selection?indices=" +
        indices([2, 0]) +
        "&revision=" +
        encodeURIComponent(current),
    )
    .buffer(true)
    .parse(parseBinary)
    .expect(200)
    .expect("Content-Type", /application\/zip/)
    .expect("Content-Disposition", /attachment;/);
  const zipped = unzipSync(selection.body);
  assert.deepEqual(Object.keys(zipped), ["c.txt", "a.txt"]);
  assert.deepEqual(Buffer.from(zipped["c.txt"]), contents[2][1]);
  assert.deepEqual(Buffer.from(zipped["a.txt"]), contents[0][1]);

  const redirect = await agent
    .get("/api/transfers/" + id + "/selection?indices=" + indices([1]))
    .expect(303);
  assert.equal(
    redirect.headers.location,
    "/api/transfers/" + id + "/files/1/download",
  );
  const original = await agent.get(redirect.headers.location).expect(200);
  assert.deepEqual(original.body, contents[1][1]);
  const revisionRedirect = await agent
    .get(
      "/api/transfers/" +
        id +
        "/selection?indices=" +
        indices([1]) +
        "&revision=" +
        encodeURIComponent(current),
    )
    .expect(303);
  assert.equal(
    revisionRedirect.headers.location,
    "/api/transfers/" +
      id +
      "/files/1/download?revision=" +
      encodeURIComponent(current),
  );
  const revisionOriginal = await agent
    .get(revisionRedirect.headers.location)
    .expect(200);
  assert.deepEqual(revisionOriginal.body, contents[1][1]);
  const publicRedirect = await request(app)
    .get("/public/" + t.token + "/selection?indices=" + indices([1]))
    .expect(303);
  assert.equal(
    publicRedirect.headers.location,
    "/public/" + t.token + "/files/1/download",
  );

  for (const query of [
    "",
    "indices=not-json",
    "indices=" + indices([]),
    "indices=" + indices([0, 0]),
    "indices=" + indices([-1]),
    "indices=" + indices([99]),
    "indices=" + indices(["0"]),
  ]) {
    const url =
      "/api/transfers/" + id + "/selection" + (query ? "?" + query : "");
    await agent.get(url).expect(400);
    await agent.head(url).expect(400);
  }
  await agent
    .post("/api/transfers/" + id + "/selection")
    .set("Origin", env.PUBLIC_URL)
    .expect(405);
  await agent.get("/api/transfers/" + id + "/files/9/download").expect(404);
  await agent.get("/api/transfers/" + id + "/files/x/download").expect(404);
});

test("private media previews inline while owner and public file downloads stay attachments", async () => {
  const { app, agent, service, store } = await setup();
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const id = await upload(service, store, [["photo.png", image]]);
  const t = service.get(id);
  const preview = await agent
    .get("/api/transfers/" + id + "/media/0")
    .expect(200)
    .expect("Content-Type", /image\/png/)
    .expect("Content-Disposition", /^inline;/)
    .expect("Content-Security-Policy", /default-src 'none'/);
  assert.deepEqual(preview.body, image);
  const mediaDownload = await agent
    .get("/api/transfers/" + id + "/media/0?download=1")
    .expect(200)
    .expect("Content-Type", /application\/octet-stream/)
    .expect("Content-Disposition", /^attachment;/);
  assert.deepEqual(mediaDownload.body, image);
  const memberDownload = await agent
    .get("/api/transfers/" + id + "/files/0/download")
    .expect(200)
    .expect("Content-Type", /application\/octet-stream/)
    .expect("Content-Disposition", /^attachment;/);
  assert.deepEqual(memberDownload.body, image);
  const publicDownload = await request(app)
    .get("/public/" + t.token + "/files/0/download?revision=stale")
    .expect(200)
    .expect("Content-Disposition", /^attachment;/);
  assert.deepEqual(publicDownload.body, image);
});

test("owner downloads reject unavailable, empty, expired and parent transfers and leave one-time public behavior intact", async () => {
  const { app, db, agent, service, store } = await setup();
  const id = await upload(service, store, [
    ["a.txt", Buffer.from("a")],
    ["b.txt", Buffer.from("b")],
  ]);
  const urls = [
    "/api/transfers/" + id + "/download",
    "/api/transfers/" + id + "/files/0/download",
    "/api/transfers/" + id + "/selection?indices=%5B0%2C1%5D",
  ];
  db.prepare("UPDATE transfers SET one_time=1 WHERE id=?").run(id);
  for (const url of urls) await agent.get(url).expect(200);
  await agent
    .get("/api/transfers/" + id + "/selection?indices=%5B0%5D")
    .expect(303);
  assert.equal(service.get(id).consumed, 0);
  await request(app)
    .get("/public/" + service.get(id).token)
    .expect(200);

  db.prepare("UPDATE transfers SET expires=? WHERE id=?").run(
    Date.now() - 1,
    id,
  );
  for (const url of urls) await agent.get(url).expect(404);
  await request(app)
    .get("/public/" + service.get(id).token)
    .expect(404);

  db.prepare("UPDATE transfers SET expires=NULL, state='empty' WHERE id=?").run(
    id,
  );
  for (const url of urls) await agent.get(url).expect(404);
  db.prepare("UPDATE transfers SET state='queued' WHERE id=?").run(id);
  for (const url of urls) await agent.get(url).expect(404);
  db.prepare("UPDATE transfers SET state='ready' WHERE id=?").run(id);

  const output = service.get(id).output;
  db.prepare("UPDATE transfers SET output=? WHERE id=?").run(
    JSON.stringify({ ...output, key: null }),
    id,
  );
  await agent.get(urls[0]).expect(409);
  await agent.get(urls[1]).expect(409);
  await agent.get(urls[2]).expect(409);
  db.prepare("UPDATE transfers SET output=? WHERE id=?").run(
    JSON.stringify(output),
    id,
  );

  const child = service.append(id, [{ name: "child.txt", size: 1 }]).id;
  await agent.get("/api/transfers/" + child + "/download").expect(404);
  db.prepare("UPDATE transfers SET state='ready' WHERE id=?").run(child);
  await agent.get("/api/transfers/" + child + "/files/0/download").expect(404);
  await agent
    .get("/api/transfers/" + child + "/selection?indices=%5B0%5D")
    .expect(404);

  const oneTime = await upload(service, store, [
    ["one.txt", Buffer.from("one")],
  ]);
  db.prepare("UPDATE transfers SET one_time=1 WHERE id=?").run(oneTime);
  const token = service.get(oneTime).token;
  await agent.get("/api/transfers/" + oneTime + "/download").expect(200);
  assert.equal(service.get(oneTime).consumed, 0);
  await request(app)
    .get("/public/" + token + "/download")
    .expect(200);
  assert.equal(service.get(oneTime).consumed, 1);
  await request(app)
    .get("/public/" + token + "/download")
    .expect(404);
});

test("owner viewer URLs reject an old revision after an earlier member is removed", async () => {
  const { agent, service, store } = await setup();
  const oldImage = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
  const newImage = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 2]);
  const id = await upload(service, store, [
    ["remove.txt", Buffer.from("remove")],
    ["old.txt", Buffer.from("old text")],
    ["new.txt", Buffer.from("new text")],
    ["old.png", oldImage],
    ["new.png", newImage],
  ]);
  const before = revision(service.get(id));
  service.removeFiles(id, [0], before);
  await service.tick();
  const after = revision(service.get(id));
  assert.notEqual(before, after);
  const base = "/api/transfers/" + id;
  for (const path of [
    "/text/1",
    "/media/3",
    "/media/3?download=1",
    "/text/1?download=1",
  ]) {
    const separator = path.includes("?") ? "&" : "?";
    await agent
      .get(base + path + separator + "revision=" + encodeURIComponent(before))
      .expect(409);
  }
  const current = "?revision=" + encodeURIComponent(after);
  const text = await agent.get(base + "/text/1" + current).expect(200);
  assert.equal(text.text, "new text");
  const media = await agent.get(base + "/media/3" + current).expect(200);
  assert.deepEqual(media.body, newImage);
});
