---
target: výpravy a kalendář
total_score: 26
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 3
target_identity: "file:C:\\dev\\ExApp\\src\\pages\\VypravyNahledPage.tsx"
target_fingerprint: "sha256:331bbf123f35b965babc10db556f6cb0bef67398b3b6f25bf9ffbde0a4fdac8e"
target_path: "C:\\dev\\ExApp\\src\\pages\\VypravyNahledPage.tsx"
timestamp: 2026-11-16T14-04-45Z
slug: src-pages-vypravynahledpage-tsx
---
Method: dual-agent (A: 45877d47-2131-4321-b117-93908da2d404 · B: 0bbffd34-3559-4689-9993-b4a0458c79d7)

## Design Health Score

Režim Operate. Stránka `/vypravy` (seznam, detail, kalendář). Skóre 26/40, pásmo Acceptable.

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 3 | Záložky, dnešek a obsazenost jsou čitelné. Na řádku výpravy chybí „jedeš“. Schůzka v buňce nemá jméno. |
| 2 | Match System / Real World | 3 | Sraz, třída a odpočet sedí. „Detail a přihlášení“ nepřihlásí. U jednorázové schůzky zůstává „Datum (první výskyt)“. |
| 3 | User Control and Freedom | 2 | Detail výpravy zavře Escape i pozadí. Denní dialog na Escape nereaguje a fokus nechá na buňce dne. |
| 4 | Consistency and Standards | 3 | Okrová je primární akce. „Nová schůzka“ pod mřížkou je mlha, „Nová schůzka v tento den“ je okr. V kalendáři hledání zmizí. |
| 5 | Error Prevention | 3 | Odebrání schůzky a smazání výpravy jdou přes potvrzení. Dny mimo měsíc jsou neaktivní, i když na nich visí výprava. |
| 6 | Recognition Rather Than Recall | 2 | Seznam pojmenuje všechno. Telefonní buňka je barva bez textu. Aria dne říká „1 schůzka“, ne název. |
| 7 | Flexibility and Efficiency | 2 | Seznam, měsíc, týden a hledání existují. Z řádku se nedá přihlásit. Týden je jedna řada stejných buněk. |
| 8 | Aesthetic and Minimalist Design | 3 | Seznam je klidný a hrdina je jasný. Detail skládá krajinu, sraz, chat, fotky a správu do jednoho listu. |
| 9 | Error Recovery | 3 | Seznam účastníků má v kódu `role="alert"` a „Zkusit znovu“. Chybový stav v prohlížeči nebyl vyvolaný. |
| 10 | Help and Documentation | 2 | Věty u sekcí a prázdný chat pomáhají. „První výskyt“ se nevysvětluje. Samostatná nápověda není. |
| **Total** | | **26/40** | **Acceptable** |

Kognitivní zátěž: 4 selhání z 8 (jedno ohnisko, jedna věc po druhé, minimum voleb, postupné odhalení). Pásmo vysoké. Seskupení, hierarchie seznamu a pracovní paměť procházejí.

## Design Specificity Verdict

**LLM assessment:** Autorské. Paleta 12f (papír, smrk, okr s inkoustem, Onest a Bricolage) drží pohromadě a `KrajinaVypravy` v hrdinovi kreslí hřeben, čárkovanou trasu a roční období. Sraz, „zbývá N míst“ a fotky v kartách jsou klub, ne šablona. Generické stopy (krém a serif, kyselý akcent, novinové linky, stínované karty, verzálky nad každým nadpisem, šipka na každém tlačítku) tu nejsou. Záměnné jsou schůzky: v `AgendaBrzy` obecná ikona lidí, v telefonním `DenKalendare` jen okrová tečka. Úvod `docs/navrhy-vypravy/DESIGN.md` sedí s C2. Zbytek souboru pořád popisuje sépiový deník, který stránka nepoužívá.

**Deterministic scan:** CLI `impeccable detect` na `VypravyNahledPage.tsx`, `src/components/vypravy-nahled` a `src/components/kalendar` vrátil exit 0 a `[]`. V prohlížeči injekce `detect.js` prošla. Seznam: `text-overflow`, `layout-transition` (`transition: width`), `shape-assembled-illustration` (inline SVG krajiny), `repeating-stripes-gradient`. Kalendář: `layout-transition` a `dark-glow` (`#ffba00`).

Falešné poplachy: `text-overflow` na `span.block.truncate` v `AgendaBrzy.tsx` je záměrný ořez. `shape-assembled-illustration` míří na `KrajinaVypravy`, což je podpis stránky, ne vada. `repeating-stripes-gradient` patří ke stejné kresbě trasy.

**Visual overlays:** Injekce se povedla. V tabu [Human] byly překryvy CONTENT OVERFLOWING ITS CONTAINER a bannery zbylých hlášek, na seznamu i v kalendáři. Obnovení stránky je sundá. Live server na portu 8400 je zastavený.

## Overall Impression

Seznam a desktopový měsíc vypadají jako deník klubu, ne jako obecná aplikace na události. Největší díra je v tom, co člověk na telefonu udělá jako první: přihlásit se. Tlačítko hrdiny vjíždí do spodní navigace a v detailu je účast schovaná pod seznamem lidí, zatímco okrová patří chatu.

## What's Working

- `VypravaHero` a `KrajinaVypravy` nesou odpočet, název, termín, sraz, místa a jedno okrové „Detail a přihlášení“.
- Desktopový `KalendarMesic` vede pás výpravy přes dny v barvě její palety a s názvem. Dnešek je plné kolečko `inkoust`.
- `VypravaRadek` má výšku 88 px, ovládání drží 44–48 px, focus je `outline-smrk`, vstupy jsou 16 px a `border-pole`.

## Priority Issues

### [P1] Hlavní tlačítko hrdiny na telefonu vjíždí do spodní navigace

**Why it matters:** Na 390×844 je „Detail a přihlášení“ ve výšce y=739, výška 52 px. Spodní navigace začíná na y=780. Krajina 16/10 sežere první obrazovku a palec trefí buď akci, nebo lištu.

**Fix:** Pod `sm` zkrať hrdinu, nebo nech akci přilepenou nad lištou.

**Suggested command:** /impeccable adapt

### [P1] Přihlášení není první akce detailu

**Why it matters:** V `ExpeditionModal` je „Přihlásit se“ / „Odhlásit se“ až pod „Kdo jede“. Vpravo je okrové „Poslat“. Člověk, který přišel z „Detail a přihlášení“, posílá vzkaz místo účasti.

**Fix:** Účast dej hned pod sraz. Chat nech pod seznamem.

**Suggested command:** /impeccable layout

### [P1] Denní dialog nejde ovládat z klávesnice

**Why it matters:** `UdalostModal` na Escape nic nezavře a fokus zůstane na buňce dne. Detail výpravy Escape umí. Klávesnice a čtečka v kalendáři končí na mřížce.

**Fix:** Při otevření fokus na křížek, Tab uvnitř dialogu, Escape zavře.

**Suggested command:** /impeccable harden

### [P2] Telefonní buňka kalendáře je jen barva

**Why it matters:** Pod `lg` je pruh výpravy 6–8 px a schůzka je tečka. Aria říká „1 schůzka“ bez názvu. 5. prosince s Podyjím je v mřížce vidět a `disabled`, protože je „mimo měsíc“.

**Fix:** Klepnutí na takový den otevře den, nebo přepne měsíc. Na úzké šířce ukaž aspoň zkratku názvu. Stav nenech jen na barvě.

**Suggested command:** /impeccable adapt

### [P2] Řádky seznamu se na širokém layoutu lámou na dva úzké sloupce

**Why it matters:** `SeznamRadku` je `xl:grid-cols-2` vedle sloupce Brzy. `VypravaRadek` je stavěný jako široký řádek, takže datum, název a místa se mačkají.

**Fix:** Vedle Brzy nech jeden sloupec.

**Suggested command:** /impeccable layout

## Persona Red Flags

**Casey (telefon, palec):** Na 390×844 okrové tlačítko hrdiny končí v liště (Výpravy, Fotky, Žebříčky, Členové, Kódy). Účast v dialogu je pod krajinou, textem a seznamem. Buňka dne má 47×56 px.

**Jordan (první schůzka v klubu):** „Detail a přihlášení“ neznamená přihlásit se. Na seznamu není „jedeš“. „neuzavřeno“ je stejná šeď jako sraz. Formulář schůzky říká „Datum (první výskyt)“, i když opakování je „Jednorázová“.

**Sam (klávesnice a čtečka):** `UdalostModal` nepřebírá fokus a nezavře se Escape. Aria schůzky je „1 schůzka“ bez názvu. Stav účasti v seznamu je `sr-only`. Krajina hrdiny je druhé tlačítko s `tabIndex={-1}` a `aria-hidden`. Hledání má popisek „Hledat podle jména“ a křížky mají 44 px.

## Minor Observations

- Titulek karty je „ExApp · Galerie výprav“, nadpis stránky je „Výpravy“.
- V archivu čtečka slyší mezeru před čárkou: „19. září 2026 , 5 z 16“.
- Počty se liší: „4 výpravy“ a „4 záznamy“.
- V kalendáři hledání zmizí a „Nová výprava“ zůstane sama vpravo.
- „zbývá 11 míst“ je od `lg` dvanáctipixelové a `text-inkoust/60`.
- Odznak „Schůzka“ je `bg-jantar` s bílým textem. Tlačítka jsou `text-inkoust` na `bg-okr`.
- Týdenní název se ořízne na „Krkonoše – Sněžka přes Obří …“.
- Detektor hlásí `transition: width` a stín `#ffba00` s nulovým offsetem. To je řemeslo, ne struktura stránky.
- `docs/navrhy-vypravy/DESIGN.md` po úvodu pořád popisuje sépiový deník. Projekt nemá `PRODUCT.md`. `/impeccable init` by zachytil, pro koho tenhle list je.

## Questions to Consider

- Když je nejbližší výprava produkt, proč je „jedu / nejedu“ až třetí vrstva dialogu a jediná okrová věc na první obrazovce je odeslání chatu?
- Má úterní schůzka zůstat tečkou, nebo má nést třídu a čas stejně jako výprava nese sraz?
- Je telefonní kalendář místo, kde výpravu poznáš, nebo jen místo, kde klepeš na barevnou nit?
