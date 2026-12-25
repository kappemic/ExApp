import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sestavEmbedDulezite, odkazNaChat, DISCORD_BARVA_DULEZITE } from "../server/src/discord";
import { validujOpravneni } from "../server/src/validace";
import {
  VYCHOZI_OPRAVNENI,
  doplnOpravneni,
  jeOpravneniOdpoved,
  opravneniProUroven,
  splnujeUroven,
  urovenProfilu,
} from "../src/shared/api-types";

describe("urovenProfilu", () => {
  it("řadí admin > rada a vedení > aktivní > člen", () => {
    expect(urovenProfilu({ clenstvi: "clen", funkce: null, isAdmin: true })).toBe("admin");
    expect(urovenProfilu({ clenstvi: "clen", funkce: null, isAdmin: false, isSuperadmin: true })).toBe("admin");
    expect(urovenProfilu({ clenstvi: "aktivni_clen", funkce: "rada", isAdmin: false })).toBe("rada");
    expect(urovenProfilu({ clenstvi: "aktivni_clen", funkce: "vedeni", isAdmin: false })).toBe("rada");
    expect(urovenProfilu({ clenstvi: "aktivni_clen", funkce: null, isAdmin: false })).toBe("aktivni");
    expect(urovenProfilu({ clenstvi: "clen", funkce: null, isAdmin: false })).toBe("clen");
  });
});

describe("splnujeUroven a opravneniProUroven", () => {
  it("vyšší úroveň splní nižší, admin vždy", () => {
    expect(splnujeUroven("admin", "admin")).toBe(true);
    expect(splnujeUroven("rada", "aktivni")).toBe(true);
    expect(splnujeUroven("clen", "aktivni")).toBe(false);
    expect(Object.values(opravneniProUroven({ ...VYCHOZI_OPRAVNENI }, "admin")).every(Boolean)).toBe(true);
  });

  it("výchozí hodnoty: co smí člen, aktivní člen a rada", () => {
    const clen = opravneniProUroven(VYCHOZI_OPRAVNENI, "clen");
    expect(clen.kontaktTelefon).toBe(false);
    expect(clen.kontaktEmail).toBe(true);
    expect(clen.sekceClenove).toBe(true);
    expect(clen.akceVypravy).toBe(false);
    const aktivni = opravneniProUroven(VYCHOZI_OPRAVNENI, "aktivni");
    expect(aktivni.akceVypravy).toBe(true);
    expect(aktivni.akceDulezite).toBe(false);
    expect(aktivni.akceOznameni).toBe(false);
    expect(opravneniProUroven(VYCHOZI_OPRAVNENI, "rada").akceOznameni).toBe(true);
    expect(opravneniProUroven(VYCHOZI_OPRAVNENI, "rada").akceDulezite).toBe(true);
  });
});

describe("doplnOpravneni", () => {
  it("doplní chybějící klíče a zahodí nesmysly", () => {
    const n = doplnOpravneni({ sekceZebricky: "admin", kontaktEmail: "nikdo", cizi: "clen" });
    expect(n.sekceZebricky).toBe("admin");
    expect(n.kontaktEmail).toBe(VYCHOZI_OPRAVNENI.kontaktEmail);
    expect(doplnOpravneni(null)).toEqual(VYCHOZI_OPRAVNENI);
    expect(doplnOpravneni([1])).toEqual(VYCHOZI_OPRAVNENI);
  });
});

describe("validujOpravneni", () => {
  it("vezme jen známé klíče se známou úrovní", () => {
    const v = validujOpravneni({ akceDulezite: "aktivni", neznamy: "clen" });
    expect(v.uspech).toBe(true);
    expect(v.data).toEqual({ akceDulezite: "aktivni" });
  });

  it("odmítne neznámou úroveň, prázdný patch i ne-objekt", () => {
    expect(validujOpravneni({ kontaktTelefon: "vsichni" }).chybyPoli["kontaktTelefon"]).toBeDefined();
    expect(validujOpravneni({}).uspech).toBe(false);
    expect(validujOpravneni("x").uspech).toBe(false);
  });
});

describe("jeOpravneniOdpoved", () => {
  it("pozná úplnou odpověď", () => {
    const moje = opravneniProUroven(VYCHOZI_OPRAVNENI, "clen");
    expect(jeOpravneniOdpoved({ nastaveni: VYCHOZI_OPRAVNENI, moje })).toBe(true);
    expect(jeOpravneniOdpoved({ nastaveni: { ...VYCHOZI_OPRAVNENI, akceVypravy: "x" }, moje })).toBe(false);
    expect(jeOpravneniOdpoved({ nastaveni: VYCHOZI_OPRAVNENI })).toBe(false);
  });
});

describe("sestavEmbedDulezite", () => {
  it("nese text, autora, počet příloh a odkaz na chat", () => {
    const embed = sestavEmbedDulezite({
      text: "Zítra sraz v 8:00",
      autor: "Jana",
      pocetPriloh: 2,
      url: odkazNaChat("https://exapp.example"),
    });
    expect(embed.author?.name).toBe("Důležité");
    expect(embed.title).toBe("Jana");
    expect(embed.description).toBe("Zítra sraz v 8:00\n\n📎 2 přílohy v aplikaci");
    expect(embed.color).toBe(DISCORD_BARVA_DULEZITE);
    expect(embed.url).toBe("https://exapp.example/chat");
  });

  it("zpráva jen s přílohou nemá prázdný popis, bez adresy není odkaz", () => {
    const embed = sestavEmbedDulezite({ text: "  ", pocetPriloh: 1 });
    expect(embed.description).toBe("📎 1 příloha v aplikaci");
    expect(embed.title).toBe("Zpráva z chatu");
    expect(embed.url).toBeUndefined();
    expect(odkazNaChat(null)).toBeUndefined();
  });
});

describe("guardy čtou nastavení oprávnění", () => {
  it("výpravy, oznámení a Důležité jdou přes opravneni.ts", () => {
    const auth = readFileSync("server/src/auth.ts", "utf8");
    expect(auth).toContain('maOpravneni(getDb(), uzivatel, "akceVypravy")');
    const vypravy = readFileSync("server/src/vypravy-routes.ts", "utf8");
    expect(vypravy).toContain('vyzadujOpravneni("akceOznameni"');
    const diskuze = readFileSync("server/src/diskuze-routes.ts", "utf8");
    expect(diskuze).toContain('maOpravneni(getDb(), uzivatel, "akceDulezite")');
    expect(diskuze).toMatch(/oznamNaDiscord\(\s*db,\s*"dulezite"/);
  });

  it("úprava nastavení je jen pro hlavního admina", () => {
    const routy = readFileSync("server/src/opravneni-routes.ts", "utf8");
    const patch = routy.slice(routy.indexOf("app.patch("));
    expect(patch).toContain("vyzadujSuperadmina");
  });
});
