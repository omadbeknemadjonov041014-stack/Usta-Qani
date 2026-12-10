# Usta Topish

Bitta fayl (`server.js`): server + ichiga joylangan sayt. Tashqi kutubxona yo‘q, Node 18+ yetadi.

## Ishga tushirish
`node server.js` → http://localhost:3000

## Render'da joylash
1. GitHub'ga yuklang, Render'da **Web Service** yarating (Build: bo‘sh yoki `npm install`, Start: `node server.js`).
2. **Disk** qo‘shing: Mount Path `/var/data`.
3. Environment: `DATA_DIR=/var/data`

Ustalar bazasi `DATA_DIR/ustalar.json` faylida saqlanadi. Disk bo‘lmasa, Render har yangilanishda bazani o‘chirib yuboradi.

## Muhim
- `server.js` ichidagi `var N=[...]` (bo‘limlar) tartibini o‘zgartirmang, yangisini faqat oxiriga qo‘shing.
- Ustalarni o‘chiradigan API yo‘q. Zaxira nusxa: `ustalar.json.bak`.
