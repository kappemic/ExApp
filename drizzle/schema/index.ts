/**
 * drizzle/schema/index.ts — centrální re-export všech drizzle tabulek.
 *
 * Server-only read/write model (Neon + Drizzle). Nové tabulky se přidávají
 * aditivně — vždy přidat export zde + idempotentní SQL migraci
 * v `drizzle/migrations/` (pouze CREATE / ADD IF NOT EXISTS, nikdy DROP).
 */
export { users } from "./users";
export { discordNastaveni } from "./discord_nastaveni";
export type { DiscordNastaveniRow } from "./discord_nastaveni";
export { opravneniNastaveni } from "./opravneni_nastaveni";
export type { User, NewUser } from "./users";
export { clenove } from "./clenove";
export type { ClenRow, NewClenRow } from "./clenove";
export { expeditions } from "./expeditions";
export type { ExpeditionRow, NewExpeditionRow } from "./expeditions";
export { participants } from "./participants";
export { nahradnici } from "./nahradnici";
export { konverzaceZtlumene, oznameniVypnuta } from "./volby_oznameni";
export { vzkazyPrihlasek } from "./vzkazy_prihlasek";
export { vypravyPripominky } from "./vypravy_pripominky";
export { skryteZpravy } from "./skryte_zpravy";
export { ankety, anketaHlasy } from "./ankety";
export type { AnketaRow } from "./ankety";
export type { Participant, NewParticipant } from "./participants";
export { photos } from "./photos";
export type { Photo, NewPhoto } from "./photos";
export { meetings, meetingExceptions } from "./meetings";
export type {
  Meeting,
  NewMeeting,
  MeetingException,
  NewMeetingException,
} from "./meetings";
export { registrationCodes } from "./registration_codes";
export type {
  RegistrationCode,
  NewRegistrationCode,
} from "./registration_codes";
export { obnovaHesla } from "./obnova_hesla";
export { stravaTokens } from "./strava_tokens";
export type { StravaTokensRow, NewStravaTokensRow } from "./strava_tokens";
export { soukromeZpravy } from "./soukrome_zpravy";
export type { SoukromaZprava } from "./soukrome_zpravy";
export { zpravy, KANALY_ZPRAVY, jeKanalZpravy } from "./zpravy";
export type { Zprava, NovaZprava, KanalZpravy } from "./zpravy";
export {
  zpravaPrilohy,
  DRUHY_ZPRAVA_PRILOHY,
  jeDruhZpravaPrilohy,
} from "./zprava_prilohy";
export type {
  ZpravaPriloha,
  NovaZpravaPriloha,
  DruhZpravaPrilohy,
} from "./zprava_prilohy";
export { diskuzePrecteni } from "./diskuze_precteni";
export type { DiskuzePrecteni, NoveDiskuzePrecteni } from "./diskuze_precteni";
export {
  konverzacePrecteni,
  KONVERZACE_KLICE_GLOBALNI,
  konverzaceKlicExpedice,
  jeKonverzaceKlic,
} from "./konverzace_precteni";
export type {
  KonverzacePrecteni,
  NovaKonverzacePrecteni,
  GlobalniKonverzaceKlic,
} from "./konverzace_precteni";
export { chatSkupiny, chatSkupinaPrava, skupinaZpravy } from "./chat_skupiny";
export { expediceCestaSnimky } from "./expedice_cesta_snimky";
export type {
  ExpediceCestaSnimek,
  NovaExpediceCestaSnimek,
  SmerCesty,
} from "./expedice_cesta_snimky";
export { alba, albaFotky } from "./alba";
export { zpevnikPisne } from "./zpevnik_pisne";
export { pushOdbery } from "./push_odbery";
export type { ZpevnikPisen, NovaZpevnikPisen, StavZpevniku } from "./zpevnik_pisne";
export type { Album, NewAlbum, AlbaFotka, NewAlbaFotka } from "./alba";
