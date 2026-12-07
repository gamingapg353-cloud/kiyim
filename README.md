# KiyimBor — kiyim-kechak do'koni

Onlayn kiyim do'koni: xaridorlar telefon raqam bilan ro'yxatdan o'tib zakaz beradi,
do'kon egasi mahsulot qo'yadi va zakazlarni "Bajarildi / Bajarilmadi" deb belgilaydi.

- `public/` — sayt (HTML, CSS, JS)
- `netlify/functions/api.mjs` — server (Netlify Functions + Netlify Blobs)

## Netlify'ga joylash
1. Netlify → Add new project → Import from GitHub → shu repo.
2. Project configuration → Environment variables:
   - `OWNER_PASSWORD` = egasining paroli (kodda saqlanmaydi)
3. Egasining logini: `Samir8096` (kerak bo'lsa `OWNER_LOGIN` bilan o'zgartiriladi).
