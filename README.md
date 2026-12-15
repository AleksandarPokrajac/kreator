# Kreator

Interaktivne pozivnice za dečje rođendane. Domaćin izabere temu i upiše detalje, gosti odigraju kratku igru, otključaju pozivnicu i potvrde dolazak, a domaćin prati odgovore na tabli.

## Teme

- Predškolci (3–6): Svemirska žurka, Dino dolina, Morska družina, Mali cirkus
- Školarci (7–10), svaka tema ima svoju igru:
  - Fudbalski kup: penali protiv golmana (tajming), 5 golova
  - Tajna misija: memorija, 6 parova tragova
  - Robo laboratorija: programiranje strelicama, 3 nivoa
  - Muzička zvezda: ponovi melodiju (zvuk), 4 runde

## Kako radi

- **Cloudflare Worker** (`src/worker.js`) služi sajt iz `public/` i API na `/api/*`.
- **Cloudflare D1** baza `kreator` (binding `DB`). Šemu Worker sam napravi pri prvom zahtevu.
- **Cron** svaki dan u 03:17 UTC briše pozivnice i odgovore 30 dana posle žurke.
- Gost: `/?p=<slug>`. Domaćin: `/#a=<tajni token>` (token je u hash-u i ne odlazi na server).
- Ograničenje: najviše 20 novih pozivnica na sat sa iste mreže, 300 odgovora po pozivnici.

## API (POST, JSON)

`create_party {p}` · `update_party {p_token, p}` · `get_party {p_slug}` · `submit_rsvp {p_slug, p_guest, p_status, p_adults, p_note}` · `get_board {p_token}` · `remove_rsvp {p_token, p_guest}` · `delete_party {p_token}`

## Razvoj

```
npm install
npm run dev      # lokalno na http://localhost:8787 sa lokalnom D1 bazom
npm run deploy   # objava (Cloudflare Workers Builds to radi sam na svaki push u main)
```
