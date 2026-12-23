import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TlacitkoPrilohy } from "../src/components/chat/VyberPriloh";

function vykresli(userAgent: string): string {
  vi.stubGlobal("navigator", { userAgent });
  return renderToStaticMarkup(createElement(TlacitkoPrilohy, { disabled: false, onVyber: () => undefined }));
}

describe("výběr přílohy v chatu", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("na Androidu má zvlášť pole jen pro obrázky, jinak Chrome galerii nenabídne", () => {
    const html = vykresli("Mozilla/5.0 (Linux; Android 10; K) Chrome/140.0.0.0 Mobile");
    const accepty = [...html.matchAll(/accept="([^"]*)"/g)].map((shoda) => shoda[1] ?? "");
    expect(accepty).toHaveLength(3);
    expect(accepty.some((a) => a.split(",").length > 1 && a.split(",").every((typ) => typ.startsWith("image/")))).toBe(true);
    expect(html).toContain('capture="environment"');
  });

  it("jinde zůstává jedno pole se systémovým výběrem", () => {
    const html = vykresli("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    expect(html.match(/type="file"/g)).toHaveLength(1);
    expect(html).not.toContain("capture");
  });
});
