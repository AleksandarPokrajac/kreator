# Kreator

Interaktivne pozivnice za dečje rođendane. Domaćin izabere temu i upiše detalje, gosti odigraju kratku igru, otključaju pozivnicu i potvrde dolazak, a domaćin prati odgovore na tabli.

- Frontend: jedan statički `index.html` (GitHub Pages).
- Backend: Supabase projekat `kreator` (eu-central-1). Tabele `parties` i `rsvps` su zaključane (RLS bez polisa); sav pristup ide kroz RPC funkcije: `create_party`, `update_party`, `get_party`, `submit_rsvp`, `get_board`, `remove_rsvp`, `delete_party`.
- Gost: `?p=<slug>`. Domaćin: `#a=<tajni token>` (token je u hash-u, ne odlazi na server).
- Podaci se brišu 30 dana posle žurke (pg_cron posao `kreator-cleanup`).
