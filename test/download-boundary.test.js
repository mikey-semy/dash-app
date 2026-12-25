import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import { registerDownloads } from "../server/downloads.js";

test("private media enforces owner authentication without relying on another router", async () => {
  const app = express();
  let reads = 0;
  registerDownloads(app, {
    service: {
      get() {
        reads++;
        throw new Error("Must not read private metadata");
      },
    },
    requireOwner: (req, res) => res.sendStatus(401),
  });
  await request(app).get("/api/transfers/private/media/0").expect(401);
  await request(app).head("/api/transfers/private/media/0").expect(401);
  assert.equal(reads, 0);
});

test("owner download and selection routes require owner when registered alone", async () => {
  const app = express();
  let reads = 0,
    checks = 0;
  registerDownloads(app, {
    service: {
      get() {
        reads++;
        throw new Error("Must not read private metadata");
      },
    },
    requireOwner: (req, res) => {
      checks++;
      res.sendStatus(401);
    },
  });
  const routes = [
    "/api/transfers/private/download",
    "/api/transfers/private/files/0/download",
    "/api/transfers/private/selection?indices=%5B0%5D",
  ];
  for (const path of routes) {
    await request(app).get(path).expect(401);
    await request(app).head(path).expect(401);
  }
  await request(app)
    .post("/api/transfers/private/selection")
    .send({ indices: [0] })
    .expect(401);
  assert.equal(reads, 0);
  assert.equal(checks, routes.length * 2 + 1);
});
