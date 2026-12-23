import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const cti = (cesta: string): string => readFileSync(new URL(`../${cesta}`, import.meta.url), "utf8");

describe("barvy systémových lišt", () => {
  it("pruh pod gesty na Androidu má barvu stránky, stavový řádek zůstává zelený", () => {
    const papir = /--color-papir:\s*(#[0-9a-f]{6})/i.exec(cti("src/index.css"))?.[1];
    const manifest = JSON.parse(cti("public/manifest.webmanifest")) as Record<string, unknown>;
    // Chrome paints the bottom system bar of the installed app from the manifest:
    // theme_color or background_color, depending on the Android version.
    expect(manifest["theme_color"]).toBe(papir);
    expect(manifest["background_color"]).toBe(papir);
    expect(cti("index.html")).toContain('<meta name="theme-color" content="#2e4022" />');
  });
});
