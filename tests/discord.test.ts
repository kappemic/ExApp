/**
 * tests/discord.test.ts — Krok Discord: server-only webhook (TDD RED → GREEN).
 *
 * Hranice bez reálného HTTP a bez secretu v Gitu:
 * - `sestavEmbedNovaVyprava` — čistý tvar embedu (title/description/color/
 *   fields datum + sraz + odkaz), vše ořezané a ne-prázdné.
 * - `jePlatnyDiscordWebhookUrl` — allowlist prefixů
 *   `https://discord.com/api/webhooks/` a `https://discordapp.com/api/webhooks/`,
 *   vše ostatní (http, cizí host, prázdné) se odmítne před odesláním.
 * - `posliDiscordEmbed` — chybějící/neplatná URL = no-op (fetch se vůbec
 *   nevolá, promise se vyřeší); fetch chyba i timeout se spolknou
 *   (request aplikace nikdy neblokují, funkce nikdy nevyhodí).
 * - Timeout konstanta + zapojený AbortSignal.
 * - Server-only env: modul čte jen `DISCORD_WEBHOOK_URL`, nikdy `VITE_` klíč.
 * Strict TS, žádný zakázaný typ.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DISCORD_FETCH_TIMEOUT_MS,
  ctiDiscordWebhookUrl,
  jePlatnyDiscordWebhookUrl,
  posliDiscordEmbed,
  sestavEmbedNovaVyprava,
  doplnPaticku,
  formatujTerminProDiscord,
  maSmyslHlasitVypravu,
  odesliDiscordZpravu,
  pocetDniVypravy,
  popisTerminuVypravy,
  sestavEmbedOznameni,
  sestavEmbedTest,
  sestavTeloWebhooku,
  stavDiscordWebhooku,
  odkazNaVypravu,
  rozdilVypravyProDiscord,
  sestavEmbedZmenaVypravy,
  sestavEmbedZrusenaVyprava,
  vyberVerejnouAdresu,
  type DiscordEmbed,
  type NovaVypravaProDiscord,
} from "../server/src/discord";

const UKAZKOVA_VYPRAVA: NovaVypravaProDiscord = {
  nazev: "Šumava — Modrava",
  datum: "2026-10-18",
  porada: "Jan Novák",
  popis: "Jednodenní okruh kolem Modravy.",
  odkaz: "https://exapp.example.cz/vypravy/sumava-modrava",
};

const PLATNY_WEBHOOK =
  "https://discord.com/api/webhooks/1234567890/abcDEFghiJKLmnoPQRstuVWXyz";

function jeZaznam(hodnota: unknown): hodnota is Record<string, unknown> {
  return typeof hodnota === "object" && hodnota !== null && !Array.isArray(hodnota);
}

type FetchVstup = string | URL | Request;

function dejTextTela(body: BodyInit | null | undefined): string {
  if (typeof body === "string") return body;
  return "";
}

describe("sestavEmbedNovaVyprava (čistý tvar embedu)", () => {
  it("title nese název výpravy", () => {
    const embed = sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA);
    expect(embed.title).toBe("Šumava — Modrava");
    expect(embed.author?.name).toBe("Nová výprava");
  });

  it("description je ne-prázdný text (z popisu)", () => {
    const embed = sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA);
    expect(embed.description).toContain("Modravy");
    expect(embed.description.trim().length).toBeGreaterThan(0);
  });

  it("description má fallback i bez popisu", () => {
    const embed = sestavEmbedNovaVyprava({
      nazev: "Brdy",
      datum: "2026-10-19",
    });
    expect(embed.description.trim().length).toBeGreaterThan(0);
  });

  it("color je číslo (zelená značka nové výpravy)", () => {
    const embed = sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA);
    expect(typeof embed.color).toBe("number");
    expect(embed.color).toBe(0x22c55e);
  });

  it("nahoře je termín a kdo pořádá, popis až pod nimi, odkaz je v titulku", () => {
    const embed = sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA);
    expect(embed.description.startsWith("**18. 10. 2026**\nPořádá: Jan Novák\n\n")).toBe(true);
    expect(embed.url).toBe("https://exapp.example.cz/vypravy/sumava-modrava");
  });

  it("bez odkazu nemá embed url, bez popisu zve do aplikace", () => {
    const embed = sestavEmbedNovaVyprava({
      nazev: "Brdy",
      datum: "2026-10-19",
    });
    expect(embed.url).toBeUndefined();
    expect(embed.description).toBe("**19. 10. 2026**\n\nPřihlas se v aplikaci.");
  });

  it("kapacita má řádek Míst, nula je bez omezení", () => {
    const s12 = sestavEmbedNovaVyprava({ ...UKAZKOVA_VYPRAVA, kapacitaCelkem: 12 });
    expect(s12.description).toContain("\nMíst: 12\n");
    const bez = sestavEmbedNovaVyprava({ ...UKAZKOVA_VYPRAVA, kapacitaCelkem: 0 });
    expect(bez.description).toContain("\nMíst: bez omezení\n");
    expect(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA).description).not.toContain("Míst:");
  });

  it("dlouhý popis se vejde do limitu Discordu a nesebere termín", () => {
    const embed = sestavEmbedNovaVyprava({ ...UKAZKOVA_VYPRAVA, popis: "x".repeat(5000) });
    expect(embed.description).toHaveLength(4096);
    expect(embed.description).toContain("**18. 10. 2026**");
  });

  it("ořeže mezery kolem vstupů", () => {
    const embed = sestavEmbedNovaVyprava({
      nazev: "  Brdy  ",
      datum: "  2026-10-19  ",
      porada: "  Jan Novák  ",
    });
    expect(embed.title).toBe("Brdy");
    expect(embed.description).toContain("**19. 10. 2026**\nPořádá: Jan Novák\n");
  });
});

describe("jePlatnyDiscordWebhookUrl (allowlist před odesláním)", () => {
  it("projde discord.com prefix", () => {
    expect(jePlatnyDiscordWebhookUrl(PLATNY_WEBHOOK)).toBe(true);
  });

  it("projde discordapp.com prefix (starší doména)", () => {
    expect(
      jePlatnyDiscordWebhookUrl(
        "https://discordapp.com/api/webhooks/123456/token-hodnota",
      ),
    ).toBe(true);
  });

  it("odmítne http (jen https)", () => {
    expect(
      jePlatnyDiscordWebhookUrl(
        "http://discord.com/api/webhooks/123456/token-hodnota",
      ),
    ).toBe(false);
  });

  it("odmítne cizího hosta", () => {
    expect(jePlatnyDiscordWebhookUrl("https://evil.example.cz/webhook")).toBe(false);
    expect(
      jePlatnyDiscordWebhookUrl("https://discord.com.evil.cz/api/webhooks/x"),
    ).toBe(false);
  });

  it("odmítne prázdné a mezery", () => {
    expect(jePlatnyDiscordWebhookUrl("")).toBe(false);
    expect(jePlatnyDiscordWebhookUrl("   ")).toBe(false);
  });

  it("odmítne holou doménu bez cesty webhooku", () => {
    expect(jePlatnyDiscordWebhookUrl("https://discord.com/")).toBe(false);
  });

  it("ořeže mezery kolem platné URL", () => {
    expect(jePlatnyDiscordWebhookUrl(`  ${PLATNY_WEBHOOK}  `)).toBe(true);
  });
});

describe("ctiDiscordWebhookUrl (jen serverové env)", () => {
  const ZALOHA = process.env["DISCORD_WEBHOOK_URL"];

  afterEach(() => {
    if (ZALOHA === undefined) delete process.env["DISCORD_WEBHOOK_URL"];
    else process.env["DISCORD_WEBHOOK_URL"] = ZALOHA;
  });

  it("bez nastavení vrací prázdný řetězec", () => {
    delete process.env["DISCORD_WEBHOOK_URL"];
    expect(ctiDiscordWebhookUrl()).toBe("");
  });

  it("ořeže mezery", () => {
    process.env["DISCORD_WEBHOOK_URL"] = `  ${PLATNY_WEBHOOK}  `;
    expect(ctiDiscordWebhookUrl()).toBe(PLATNY_WEBHOOK);
  });
});

describe("posliDiscordEmbed (mock fetch, nikdy neblokuje request)", () => {
  const ZALOHA_URL = process.env["DISCORD_WEBHOOK_URL"];
  const puvodniFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = puvodniFetch;
    if (ZALOHA_URL === undefined) delete process.env["DISCORD_WEBHOOK_URL"];
    else process.env["DISCORD_WEBHOOK_URL"] = ZALOHA_URL;
    vi.unstubAllGlobals();
  });

  function nastavFetchUspesny(): {
    volani: () => Array<readonly [FetchVstup, RequestInit | undefined]>;
  } {
    const zaznamenana: Array<readonly [FetchVstup, RequestInit | undefined]> = [];
    const nahrada = async (
      vstup: FetchVstup,
      init?: RequestInit,
    ): Promise<Response> => {
      zaznamenana.push([vstup, init] as const);
      return new Response("{}", { status: 204 });
    };
    vi.stubGlobal("fetch", nahrada);
    return { volani: () => zaznamenana };
  }

  it("chybějící URL = no-op (fetch se vůbec nevolá, bez výjimky)", async () => {
    delete process.env["DISCORD_WEBHOOK_URL"];
    const { volani } = nastavFetchUspesny();
    const embed: DiscordEmbed = sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA);
    await expect(posliDiscordEmbed(embed)).resolves.toBeUndefined();
    expect(volani()).toHaveLength(0);
  });

  it("neplatná URL se odmítne před odesláním (fetch se nevolá)", async () => {
    process.env["DISCORD_WEBHOOK_URL"] = "https://evil.example.cz/ukradni-data";
    const { volani } = nastavFetchUspesny();
    await expect(
      posliDiscordEmbed(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA)),
    ).resolves.toBeUndefined();
    expect(volani()).toHaveLength(0);
  });

  it("platná URL pošle POST s embeds polem a JSON hlavičkou", async () => {
    process.env["DISCORD_WEBHOOK_URL"] = PLATNY_WEBHOOK;
    const { volani } = nastavFetchUspesny();
    const embed: DiscordEmbed = sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA);
    await posliDiscordEmbed(embed);

    expect(volani()).toHaveLength(1);
    const prvni = volani()[0];
    expect(prvni).toBeDefined();
    if (prvni === undefined) return;
    const [cil, init] = prvni;
    expect(String(cil)).toBe(PLATNY_WEBHOOK);
    expect(init?.method).toBe("POST");
    const hlavicky = new Headers(init?.headers);
    expect(hlavicky.get("content-type")).toContain("application/json");

    const teloText = dejTextTela(init?.body);
    expect(teloText.length).toBeGreaterThan(0);
    const telo: unknown = JSON.parse(teloText) as unknown;
    expect(jeZaznam(telo)).toBe(true);
    if (!jeZaznam(telo)) return;
    const pole: unknown = telo["embeds"];
    expect(Array.isArray(pole)).toBe(true);
    if (!Array.isArray(pole)) return;
    const prvniEmbed: unknown = pole[0];
    expect(jeZaznam(prvniEmbed)).toBe(true);
    if (!jeZaznam(prvniEmbed)) return;
    expect(prvniEmbed["title"]).toBe(embed.title);
    expect(prvniEmbed["description"]).toBe(embed.description);
    expect(prvniEmbed["color"]).toBe(embed.color);
  });

  it("odmítnutý Discord (5xx) se spolkne — promise se vyřeší", async () => {
    process.env["DISCORD_WEBHOOK_URL"] = PLATNY_WEBHOOK;
    const nahrada = async (): Promise<Response> =>
      new Response("chyba", { status: 500 });
    vi.stubGlobal("fetch", nahrada);
    await expect(
      posliDiscordEmbed(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA)),
    ).resolves.toBeUndefined();
  });

  it("padlý fetch (síť) se spolkne — request aplikace nepadne", async () => {
    process.env["DISCORD_WEBHOOK_URL"] = PLATNY_WEBHOOK;
    const nahrada = async (): Promise<Response> => {
      throw new Error("síť nedostupná");
    };
    vi.stubGlobal("fetch", nahrada);
    await expect(
      posliDiscordEmbed(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA)),
    ).resolves.toBeUndefined();
  });

  it("požadavek nese AbortSignal (timeout obrana)", async () => {
    process.env["DISCORD_WEBHOOK_URL"] = PLATNY_WEBHOOK;
    const { volani } = nastavFetchUspesny();
    await posliDiscordEmbed(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA));
    const prvni = volani()[0];
    expect(prvni).toBeDefined();
    if (prvni === undefined) return;
    const signal: unknown = prvni[1]?.signal;
    expect(signal instanceof AbortSignal).toBe(true);
  });
});

describe("DISCORD_FETCH_TIMEOUT_MS (žádné visící volání)", () => {
  it("je kladný a nejvýš 10 s", () => {
    expect(DISCORD_FETCH_TIMEOUT_MS).toBeGreaterThan(0);
    expect(DISCORD_FETCH_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
  });
});

describe("server-only tajemství (nikdy do bundlu)", () => {
  it("modul čte DISCORD_WEBHOOK_URL a nezná VITE_ klíč", () => {
    const obsah = readFileSync("server/src/discord.ts", "utf8");
    expect(obsah).toContain("DISCORD_WEBHOOK_URL");
    // Jehlu skládáme, aby její literál nikdy neležel ve zdrojácích
    // (repo-wide grep hlídá 0 výskytů v klientském bundlu).
    const zakazanyKlic = ["VITE", "_DISCORD"].join("");
    expect(obsah).not.toContain(zakazanyKlic);
    expect(obsah).not.toContain("VITE_");
  });
});

describe("termín a odkaz v embedu", () => {
  it("jednodenní i vícedenní termín česky", () => {
    expect(formatujTerminProDiscord("2026-10-18")).toBe("18. 10. 2026");
    expect(formatujTerminProDiscord("2026-10-18", "2026-10-18")).toBe("18. 10. 2026");
    expect(formatujTerminProDiscord("2026-10-18", "2026-10-20")).toBe(
      "18. 10. 2026 – 20. 10. 2026",
    );
  });

  it("nová vícedenní výprava nese rozsah od do", () => {
    const embed = sestavEmbedNovaVyprava({ ...UKAZKOVA_VYPRAVA, datumDo: "2026-10-19" });
    expect(embed.description).toContain("**Od 18. 10. do 19. 10. 2026**");
    expect(popisTerminuVypravy("2026-12-30", "2027-01-03")).toBe("od 30. 12. 2026 do 3. 1. 2027");
    expect(popisTerminuVypravy("2026-10-18", null)).toBe("18. 10. 2026");
  });

  it("veřejná adresa: https z CLIENT_URL mimo localhost, jinak Railway", () => {
    expect(
      vyberVerejnouAdresu({ clientUrl: "http://localhost:5173, https://klub.example.cz/" }),
    ).toBe("https://klub.example.cz");
    expect(
      vyberVerejnouAdresu({ clientUrl: "http://localhost:5173", railwayPublicDomain: "exapp.up.railway.app" }),
    ).toBe("https://exapp.up.railway.app");
    expect(vyberVerejnouAdresu({ clientUrl: "http://localhost:5173" })).toBeNull();
    expect(vyberVerejnouAdresu({})).toBeNull();
  });

  it("odkaz na výpravu jen s veřejnou adresou", () => {
    expect(odkazNaVypravu("sumava-ab12", "https://klub.example.cz")).toBe(
      "https://klub.example.cz/vypravy/sumava-ab12",
    );
    expect(odkazNaVypravu("sumava-ab12", null)).toBeUndefined();
  });
});

describe("změna a zrušení výpravy", () => {
  const PRED = { nazev: "Brdy", datum: "2026-10-18", datumDo: null, sraz: "Zličín 8:00" };

  it("hlásí jen název, termín a sraz", () => {
    expect(rozdilVypravyProDiscord(PRED, { ...PRED })).toEqual([]);
    const zmeny = rozdilVypravyProDiscord(PRED, {
      ...PRED,
      datum: "2026-10-19",
      sraz: "Zličín 9:00",
    });
    expect(zmeny.map((zmena) => zmena.pole)).toEqual(["Datum", "Sraz"]);
    expect(zmeny[0]).toEqual({ pole: "Datum", puvodne: "18. 10. 2026", nove: "19. 10. 2026" });
  });

  it("embed změny má řádek za každou změnu a odkaz", () => {
    const embed = sestavEmbedZmenaVypravy({
      nazev: "Brdy",
      zmeny: [
        { pole: "Datum", puvodne: "18. 10. 2026", nove: "19. 10. 2026" },
        { pole: "Sraz", puvodne: "Zličín 8:00", nove: "Zličín 9:00" },
      ],
      odkaz: "https://klub.example.cz/vypravy/brdy",
    });
    expect(embed.author?.name).toBe("Změna výpravy");
    expect(embed.title).toBe("Brdy");
    expect(embed.color).toBe(0xf59e0b);
    expect(embed.url).toBe("https://klub.example.cz/vypravy/brdy");
    expect(embed.description).toBe(
      "Datum: ~~18. 10. 2026~~ → **19. 10. 2026**\nSraz: ~~Zličín 8:00~~ → **Zličín 9:00**",
    );
  });

  it("embed zrušení nese název a termín", () => {
    const embed = sestavEmbedZrusenaVyprava({ nazev: "Brdy", datum: "2026-10-18" });
    expect(embed.author?.name).toBe("Zrušená výprava");
    expect(embed.title).toBe("Brdy");
    expect(embed.color).toBe(0xef4444);
    expect(embed.description).toBe("**18. 10. 2026** se nekoná.");
  });

  it("proběhlou nebo minulou výpravu nehlásí", () => {
    const dnes = "2026-10-18";
    expect(maSmyslHlasitVypravu({ stav: "volno", datum: "2026-10-18", datumDo: null }, dnes)).toBe(true);
    expect(maSmyslHlasitVypravu({ stav: "volno", datum: "2026-10-16", datumDo: "2026-10-18" }, dnes)).toBe(true);
    expect(maSmyslHlasitVypravu({ stav: "volno", datum: "2026-10-17", datumDo: null }, dnes)).toBe(false);
    expect(maSmyslHlasitVypravu({ stav: "proběhlá", datum: "2026-10-20", datumDo: null }, dnes)).toBe(false);
  });
});

describe("oznámení, patička a tělo webhooku", () => {
  it("počet dní", () => {
    expect(pocetDniVypravy("2026-10-18")).toBe(1);
    expect(pocetDniVypravy("2026-10-18", "2026-10-20")).toBe(3);
    expect(pocetDniVypravy("2026-10-18", "2026-10-10")).toBe(1);
  });

  it("oznámení je modré a autor je nad titulkem", () => {
    const embed = sestavEmbedOznameni({ nazev: "Schůzka", text: "Ve čtvrtek u Ládví.", autor: "Jana Nováková" });
    expect(embed.title).toBe("Schůzka");
    expect(embed.color).toBe(0x3b82f6);
    expect(embed.author?.name).toBe("Oznámení · Jana Nováková");
    expect(sestavEmbedOznameni({ nazev: "Schůzka", text: "x" }).author?.name).toBe("Oznámení");
  });

  it("doplní patičku a čas, vlastní patičku nepřepíše", () => {
    const ted = new Date("2026-12-03T10:00:00Z");
    const embed = doplnPaticku(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA), ted);
    expect(embed.footer?.text).toBe("ExApp");
    expect(embed.timestamp).toBe("2026-12-03T10:00:00.000Z");
    const zkouska = doplnPaticku(sestavEmbedTest("Jana"), ted);
    expect(zkouska.footer?.text).toBe("ExApp · Jana");
  });

  it("tělo nese jméno ExApp a ikonu jen s veřejnou adresou", () => {
    const s = sestavTeloWebhooku(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA), "https://klub.example.cz");
    expect(s.username).toBe("ExApp");
    expect(s.avatar_url).toBe("https://klub.example.cz/icons/icon-192.png");
    expect(sestavTeloWebhooku(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA), null).avatar_url).toBeUndefined();
  });

  it("stav webhooku bez prozrazení URL", () => {
    expect(stavDiscordWebhooku("")).toBe("chybi");
    expect(stavDiscordWebhooku("https://evil.example.cz/x")).toBe("neplatny");
    expect(stavDiscordWebhooku(PLATNY_WEBHOOK)).toBe("nastaveny");
  });

  it("odesliDiscordZpravu rozliší odesláno, selhalo a přeskočeno", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));
    await expect(odesliDiscordZpravu(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA), PLATNY_WEBHOOK)).resolves.toBe("odeslano");
    vi.stubGlobal("fetch", async () => new Response("x", { status: 404 }));
    await expect(odesliDiscordZpravu(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA), PLATNY_WEBHOOK)).resolves.toBe("selhalo");
    await expect(odesliDiscordZpravu(sestavEmbedNovaVyprava(UKAZKOVA_VYPRAVA), "")).resolves.toBe("preskoceno");
    vi.unstubAllGlobals();
  });
});
