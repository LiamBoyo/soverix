# soverix_social

A Soverix Social backendje (1. fázis): barátoknak szóló szöveges és képes posztok, like, kétszintű kommentek.
A hiteles leírás a `SOVERIX-SOCIAL-SPEC.md` (a repó gyökerében, gitből kizárva).

Önálló pnpm-projekt, saját `pnpm-workspace.yaml`-lel és `pnpm-lock.yaml`-lel. A fő Fluxer workspace-hez és a gyökér lockfile-hoz nem kapcsolódik, így az upstream frissítések nem ütköznek vele.

## Fejlesztés

```sh
export PATH=/opt/node-v26/bin:$PATH
cd soverix_social
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
```

A tesztek valódi Postgres ellen futnak (PGlite, WASM), és nem kell hozzájuk Docker. A Fluxer API-t egy hamis implementáció helyettesíti (`test/support/FakeFluxer.ts`).

## Image

```sh
docker build -f soverix_social/Dockerfile -t soverix-fluxer-social:<tag> .   # a repó gyökeréből
```

Csak a `soverix_social/` mappát másolja be, production függőségekkel (`pnpm install --frozen-lockfile --prod`); a `tsx` futtatja a forrást.
User 65532, port 8080, healthcheck: `/_health/ready`. Induláskor lefuttatja a migrációkat; ha az adatbázis nem érhető el, kilép.

## Útvonal

Az edge Caddy a `https://web.soverix.chat/social/*` címet `handle_path`-szal továbbítja ide, ezért a szolgáltatás `/v1/...` útvonalakat lát.
A média-URL-ek a publikus `/social/v1/media/...` alakot adják vissza.

## Környezeti változók

| Változó | Alapérték | Megjegyzés |
| --- | --- | --- |
| `SOCIAL_DATABASE_URL` | – (kötelező) | Postgres, saját `soverix_social` adatbázis |
| `SOCIAL_MEDIA_SIGNING_SECRET` | – (kötelező, ≥ 32 karakter) | HMAC a média-URL-ekhez |
| `SOCIAL_S3_ENDPOINT`, `SOCIAL_S3_ACCESS_KEY_ID`, `SOCIAL_S3_SECRET_ACCESS_KEY` | – (kötelező) | S3 (élesben 2026-11-29 óta a Cloudflare R2 EU, `SOCIAL_S3_REGION=auto`) |
| `SOCIAL_S3_BUCKET` | `soverix-social` | Induláskor létrehozza, ha `SOCIAL_S3_CREATE_BUCKET=true` (R2-n `false`: a bucket kézzel készül) |
| `SOCIAL_FLUXER_API_URL` | `http://api:8080` | Belső Fluxer API (a `/v1` előtag nélkül) |
| `SOCIAL_ALLOWED_ORIGINS` | `https://web.soverix.chat,fluxer-app://app` | CORS, cookie nélkül |
| `SOCIAL_BETA_USER_IDS` | üres | Vesszővel vagy szóközzel elválasztott user ID-k. Ha be van állítva, csak ezek a userek használhatják a Socialt (a többiek `403 SOCIAL_NOT_ENABLED`-et kapnak, a kliens elrejti a menüpontot). Üresen mindenkié. |
| `SOCIAL_CLIENT_IP_HEADER` | `x-forwarded-for` | A fejléc, amelyben az edge a user IP-jét adja. A Social ezt változatlanul továbbítja a Fluxer API-nak, mert az API (`FLUXER_TRUST_CLIENT_IP_HEADER=true`) IP nélkül 403-mal elutasít. Egyezzen az API `FLUXER_CLIENT_IP_HEADER_NAME`-jével; a compose ebből állítja be. Ha a fejléc hiányzik, a hitelesített hívások `502 CLIENT_IP_MISSING`-et kapnak, és a Fluxer API-t nem hívja meg. |
| `SOCIAL_POST_MAX_LENGTH` | `2000` (1–10000) | Karakterben (Unicode kódpont) |
| `SOCIAL_COMMENT_MAX_LENGTH` | `1000` (1–4000) | |
| `SOCIAL_MAX_MEDIA_PER_POST` | `4` (0–10) | |
| `SOCIAL_MAX_REVISIONS_PER_POST` | `50` (1–500) | Ennyi korábbi verziót őriz meg egy poszt; utána `409 EDIT_LIMIT_REACHED` |
| `SOCIAL_MAX_IMAGE_BYTES` | `10485760` | Feltöltési méretkorlát |
| `SOCIAL_MAX_IMAGE_DIMENSION` | `4096` | Ennél nagyobb képet arányosan lekicsinyít |
| `SOCIAL_MAX_IMAGE_INPUT_PIXELS` | `40000000` (1M–100M) | A bemeneti kép legfeljebb ennyi pixel lehet (~40 MP). Fölötte `413 IMAGE_TOO_MANY_PIXELS`, dekódolás előtt |
| `SOCIAL_IMAGE_QUEUE_MAX_WAITING` | `8` (0–1000) | Egyszerre egy kép dolgozódik fel (`sharp.concurrency(1)`, cache kikapcsolva); ennyi várakozhat, a többi `503 MEDIA_BUSY` |
| `SOCIAL_MEDIA_URL_TTL_SECONDS` | `3600` | Egy aláírt URL 1–2 TTL-ig érvényes |
| `SOCIAL_MEDIA_ORPHAN_TTL_SECONDS` | `3600` | Ennyi idő után törli a poszthoz nem csatolt feltöltést |
| `SOCIAL_DELETED_MEDIA_RETENTION_DAYS` | `30` (0–3650) | A törölt posztok képei ennyi ideig maradnak meg (rejtve), utána a takarító job törli őket |
| `SOCIAL_AUTH_CACHE_TTL_SECONDS` / `SOCIAL_RELATIONSHIP_CACHE_TTL_SECONDS` | `60` / `45` | |
| `SOCIAL_NEGATIVE_AUTH_CACHE_TTL_SECONDS` | `300` (0–3600) | Az API által elutasított (401) és a bot tokeneket ennyi ideig memóriából válaszolja meg (token-hash szerint) |
| `SOCIAL_RATE_IP_REQUESTS_PER_MINUTE` | `600` | Kliens IP-nként (a `SOCIAL_CLIENT_IP_HEADER` első címe, IPv6-nál /64) minden `/v1` kérés, a publikusak is |
| `SOCIAL_RATE_IP_AUTH_LOOKUPS_PER_MINUTE` | `30` | Kliens IP-nként a Fluxer API-hoz menő token-ellenőrzések (cache-miss) |
| `SOCIAL_RATE_POSTS_PER_HOUR`, `SOCIAL_RATE_COMMENTS_PER_10_MINUTES`, `SOCIAL_RATE_LIKES_PER_MINUTE`, `SOCIAL_RATE_UPLOADS_PER_HOUR`, `SOCIAL_RATE_EDITS_PER_HOUR` | `30`, `60`, `120`, `60`, `60` | Userenként, memóriában |
| `SOCIAL_PORT`, `SOCIAL_HOST` | `8080`, `0.0.0.0` | |

Healthcheck: `GET /_health` (él), `GET /_health/ready` (adatbázis).

## API (1. fázis, 2. fázisból a szerkesztés)

Minden `/v1` hívás a Fluxer session tokent várja az `Authorization` fejlécben. Kivétel a `/v1/config` és az aláírt `/v1/media/{id}`.

| Metódus | Útvonal | |
| --- | --- | --- |
| GET | `/v1/config` | Limitek a kliensnek, valamint `enabled` (az adott tokenhez: használhatja-e) és `beta` (van-e allow-list). Token nélkül zárt bétában `enabled: false`. |
| GET | `/v1/feed?sort=latest&before=&limit=` | Saját és barátok posztjai |
| GET | `/v1/users/{userId}/posts?before=&limit=` | User fala |
| POST | `/v1/posts` | `{body, media_ids?, comment_policy?}` |
| GET / DELETE | `/v1/posts/{id}` | |
| PATCH | `/v1/posts/{id}` | Szerkesztés, csak a szerzőnek: `{body?, media_ids?, comment_policy?}` (a `media_ids` a teljes új lista sorrendben). Szöveg- vagy képváltozásnál a régi verzió a `post_revisions`-be kerül, és beállítódik az `edited_at`. Csak a `comment_policy` változása nem új verzió. A like-ok és a kommentek megmaradnak. Idegen poszt: `403 NOT_POST_AUTHOR` (ha látja) vagy `404`; a verziólimit fölött `409 EDIT_LIMIT_REACHED` |
| GET | `/v1/posts/{id}/revisions` | Az összes verzió, a legújabb (jelenlegi) elöl: `{post_id, versions: [{version, current, body, media, written_at, replaced_at}]}`. Ugyanaz a `canView`, mint a posztnál |
| PUT / DELETE | `/v1/posts/{id}/like` | Idempotens |
| GET | `/v1/posts/{id}/likes?limit=&offset=` | Likeolók |
| GET | `/v1/posts/{id}/comments?parent_id=&after=&limit=` | `parent_id` nélkül a felső szint az első 3 válasszal; vele a válaszok |
| POST | `/v1/posts/{id}/comments` | `{body, parent_id?}` |
| DELETE | `/v1/comments/{id}` | A komment szerzője vagy a poszt szerzője |
| POST | `/v1/media` | `multipart/form-data`, `file` mező |
| GET | `/v1/media/{id}?exp=&sig=` | Aláírt képlink |

Ha a Fluxer API 403-mal utasít el (nem érvénytelen token, hanem pl. hiányzó IP), a válasz `403 FLUXER_FORBIDDEN`, a `fluxer_code` mezőben az API kódjával.

Hibaformátum: `{"code": "...", "message": "...", ...}`. A `code` stabil, a kliens ez alapján fordít.

## Ismert korlátok

- **K1 – blokk és a Mindenki feed** (`SECURITY-REVIEW-social-20261129.md`):
  - a Social a blokkokat csak a felhasználók *saját* relationship-listájából ismeri (`user_blocks` pillanatkép);
  - ha A letiltja B-t, de utána nem nyitja meg a Socialt, B továbbra is látja A *nyilvános* posztjait, kommentelhet és like-olhat alattuk;
  - a barátoknak szóló posztokat ez nem érinti (a Fluxer blokk a barátságot is megszünteti).

  **A Mindenki feed általános megnyitása (a beta lista megszüntetése) előtt kötelező javítani:** egy saját Soverix belső végpont kell a Fluxer API-ban, amely szolgáltatás-tokennel megmondja, kik blokkolták a nézőt (pl. `GET /internal/soverix/users/{id}/blocked-by`). A `canView` ezt használja a pillanatkép helyett vagy mellett.
- **Moderátori láthatóság:** a moderátor a jelentett tartalmat a láthatóságától függetlenül látja (A8).
- **Médialinkek:** az aláírt médialink bearer link: bárki megnyithatja, akinél megvan, a lejáratig. A `SOCIAL_MEDIA_URL_TTL_SECONDS` legfeljebb 6 óra, a link így legfeljebb 12 órát él.
- **Tulajdonosok és adminok:**
  - **tulajdonos:** a `SOCIAL_ADMIN_USER_IDS` tagja. Mindig admin, a felületről nem tiltható le, és bárki tiltását feloldhatja.
  - **admin:** a Fluxer staff, ahogy a Social legutóbb látta (`known_staff`). Posztolási tiltás idejére admin-jogait is elveszíti. Admint csak tulajdonos tilthat le vagy oldhat fel.
  - Egy staff user, aki még sosem használta a Socialt, a Social számára nem ismert adminként: egy nem-tulajdonos admin is letilthatja. A tiltást ilyenkor tulajdonos oldhatja fel.

