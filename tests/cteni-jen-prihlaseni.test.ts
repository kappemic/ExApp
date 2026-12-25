/**
 * Výpravy, schůzky a meta diskuze čte jen přihlášený. Skutečný Express,
 * bez DB: požadavek bez session musí skončit dřív, než se na ni sáhne.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrujDiskuzi } from "../server/src/diskuze-routes";
import { registrujSchuzky } from "../server/src/schuzky-routes";
import { registrujVypravy } from "../server/src/vypravy-routes";

let server: Server;
let zaklad = "";

beforeAll(async () => {
  const app = express();
  registrujVypravy(app);
  registrujSchuzky(app);
  registrujDiskuzi(app);
  await new Promise<void>((hotovo) => {
    server = app.listen(0, "127.0.0.1", () => hotovo());
  });
  zaklad = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  await new Promise<void>((hotovo) => {
    server.close(() => hotovo());
  });
});

describe("čtení bez přihlášení", () => {
  it.each([
    "/api/expeditions",
    "/api/expeditions?stav=prob%C4%9Bhl%C3%A1&page=1&pageSize=5",
    "/api/expeditions/abc",
    "/api/expeditions/abc/discussion/meta",
    "/api/meetings",
    "/api/meetings/abc",
  ])("%s → 401 NEPRIHLASEN", async (cesta) => {
    const odpoved = await fetch(`${zaklad}${cesta}`);
    expect(odpoved.status).toBe(401);
    expect(await odpoved.json()).toMatchObject({ error: { code: "NEPRIHLASEN" } });
  });

  it("číselník škol zůstává veřejný kvůli registraci", async () => {
    expect((await fetch(`${zaklad}/api/meta/skoly-tridy`)).status).toBe(200);
  });
});
