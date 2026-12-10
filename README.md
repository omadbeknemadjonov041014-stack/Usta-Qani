# Usta Topish

Bitta fayl (`server.js`): server + ichiga joylangan sayt. Tashqi kutubxona yo‘q, Node 18+ yetadi.

## Bepul va doimiy joylash (Render Free + Supabase)
Render Free'da fayllar har yangilanishda o‘chadi, shuning uchun ustalar Supabase'da saqlanadi.

1. supabase.com'da loyiha oching, **SQL Editor**'da shuni ishga tushiring:

```sql
create table ustalar (
  id text primary key,
  cat int not null,
  name text not null,
  phone text not null,
  tg text default '',
  lat double precision not null,
  lng double precision not null,
  t bigint not null,
  unique (phone, cat)
);
alter table ustalar enable row level security;
```

2. Render: **Web Service**, Language `Node`, Build `npm install`, Start `node server.js`, Instance **Free**.
3. Render → Environment:
   - `SUPABASE_URL` = loyihaning URL manzili (https://xxxx.supabase.co)
   - `SUPABASE_KEY` = `service_role` kaliti (MAXFIY: GitHub'ga yozmang, faqat Render'da turadi)
4. uptimerobot.com'da `https://SIZNING-HAVOLA.onrender.com/healthz` ni har 5 daqiqada tekshiring. Bu Render'ni uxlatmaydi va Supabase'ni faol ushlab turadi.

## Lokal sinash
`node server.js` → http://localhost:3000 (Supabase sozlanmasa, `data/ustalar.json` ishlatiladi).

## Muhim
- `server.js` ichidagi `var N=[...]` (bo‘limlar) tartibini o‘zgartirmang, yangisini faqat oxiriga qo‘shing.
- Ustalarni o‘chiradigan API yo‘q.
