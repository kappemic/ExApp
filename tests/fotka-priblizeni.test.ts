import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("hlidejPriblizeni", () => {
  it("bez IntersectionObserver spustí hned", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { hlidejPriblizeni } = await import("../src/lib/fotka-priblizeni");
    const akce = vi.fn();
    hlidejPriblizeni({} as Element, akce);
    expect(akce).toHaveBeenCalledOnce();
  });

  it("čeká na přiblížení, spustí jednou a zrušenou fotku vynechá", async () => {
    let ohlas: (zaznamy: { target: Element; isIntersecting: boolean }[]) => void = () => undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(zpetne: typeof ohlas) {
          ohlas = zpetne;
        }
        observe(): void {}
        unobserve(): void {}
      },
    );
    const { hlidejPriblizeni } = await import("../src/lib/fotka-priblizeni");
    const [a, b] = [{} as Element, {} as Element];
    const [akceA, akceB] = [vi.fn(), vi.fn()];
    hlidejPriblizeni(a, akceA);
    const zrusB = hlidejPriblizeni(b, akceB);
    ohlas([{ target: a, isIntersecting: false }]);
    expect(akceA).not.toHaveBeenCalled();
    zrusB();
    ohlas([a, b].map((target) => ({ target, isIntersecting: true })));
    ohlas([{ target: a, isIntersecting: true }]);
    expect(akceA).toHaveBeenCalledOnce();
    expect(akceB).not.toHaveBeenCalled();
  });
});
