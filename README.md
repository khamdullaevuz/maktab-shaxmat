# Maktab Shaxmat

Maktabning lokal yoki Wi-Fi tarmog‘ida shaxmat turniri o‘tkazish dasturi. Internet kerak emas.

- **Server** — desktop dastur (Windows, Linux, macOS).
- **O‘yinchi sahifasi** — brauzerda `http://SERVER-MANZILI:PORT`, PIN kod bilan.
- **Boshqaruv paneli** — brauzerda `http://SERVER-MANZILI:PORT/admin`, login va parol bilan.

## Turnir o‘tkazish

1. Dasturni oching va **administrator login-parolini** yarating (birinchi marta).
2. **Boshqaruv panelini ochish** tugmasini bosing, kiring.
3. **O‘yinchilar → Ro‘yxat kiritish**: har qatorda `Ism Familiya, 7-A`. **QR va PIN kartalarini chop etish** bilan kartalarni tarqating.
4. **Hakamlar** bo‘limida hakam qo‘shing.
5. **Yangi turnir**: tizim, vaqt va hakamlarni tanlang. O‘yinchilarni o‘zingiz qo‘shasiz yoki ular PIN bilan kirib **Qatnashaman** tugmasini bosadi.
6. **Turnirni boshlash** → juftliklarni ko‘ring → **1-raundni boshlash**. O‘yinchilar o‘z taxtasiga avtomatik o‘tadi.
7. Raund tugagach: **Keyingi raund juftliklari** → **raundni boshlash**. Oxirida **Turnirni yakunlash**.

Raund boshlanishi bilan oqlarning soati yuradi, shuning uchun hamma joyiga o‘tirgach boshlang.

## Huquqlar

| Amal | Administrator | Hakam | O‘yinchi |
|---|---|---|---|
| Hakam, o‘yinchi, turnir yaratish va o‘zgartirish | ha | – | – |
| Turnir va raundni boshlash, yakunlash | ha | – | – |
| O‘yinni to‘xtatish, vaqt qo‘shish, natija belgilash | ha | o‘ziga tayinlangan turnirda | – |
| Turnirda o‘ynash, kompyuterga qarshi mashq | – | – | ha |

## Turnir tizimlari

- **Shveytsariya** — ko‘p o‘yinchi uchun. Ochkosi yaqinlar uchrashadi, takror uchrashuv faqat boshqa iloj bo‘lmasa.
- **Aylanma** — hamma hamma bilan, 24 o‘yinchigacha.
- **Olimpiya** — yutqazgan chiqadi. Durang bo‘lsa, ranglar almashib qayta o‘yin yaratiladi; uni hakam **Shu o‘yinni boshlash** tugmasi bilan boshlaydi.

## Bosh sahifa

Panelga kirganda yoki yuqoridagi **Boshqaruv** yozuvi bosilganda jonli o‘yinlar ochiladi: har bir o‘yin o‘z doskasi, soatlari va yurish raqami bilan, yurishlar o‘zi yangilanadi. Doskani bossangiz, o‘yin sahifasi ochiladi. Hakam faqat o‘z turnirlarini ko‘radi.

## O‘yinlar va tahlil

**O‘yinlar** bo‘limida barcha turnirlardagi o‘yinlar turadi (hakam faqat o‘z turnirlarini ko‘radi). O‘yinchi, turnir va holat bo‘yicha saralash mumkin.

Tugagan o‘yinni ochib, **Stockfish bilan tahlil qilish** tugmasini bosing. Administrator va hakam o‘yin ketayotganda ham **Stockfish bilan jonli tahlil**ni yoqa oladi: har yangi yurish o‘zi baholanadi, o‘yinchilarga bu ko‘rinmaydi.

- Taxta yonidagi ustun kimning ustunligini ko‘rsatadi (+ oq, − qora, M3 — uch yurishda mot).
- Yurishni bosing yoki ← → tugmalaridan foydalaning: taxtada o‘sha holat, yonida yurish tavsifi va bahosi chiqadi. Ko‘k strelka Stockfish tanlagan yurish.
- Yurish turi ikonka bilan doskada va hisobotda ko‘rinadi, yurishlar ro‘yxatida faqat muhimlari (Brilliant, Great, Mistake, Miss, Blunder) belgilanadi. Turlar: Brilliant (ajoyib qurbon), Great (yagona kuchli yurish), Best, Excellent, Good, Book (debyut nazariyasi), Inaccuracy, Mistake, Miss (raqib xatosidan foydalanilmadi), Blunder.
- Turlar Stockfish bahosi va dasturning o‘z qoidalari bilan aniqlanadi, shuning uchun boshqa saytlardagi baho bilan ba’zan farq qiladi.

Har o‘yinchi ismi ostida u olgan toshlar, ularning soni va tosh ustunligi (masalan, **+3**) turadi: piyoda 1, ot va fil 3, rux 5, farzin 9. Oldingi yurishga qaytsangiz, o‘sha paytdagi hisob ko‘rinadi. Bu Stockfish bahosi emas, faqat toshlar farqi.

**PGN nusxalash** tugmasi o‘yinni PGN ko‘rinishida nusxalaydi (o‘yinchida — o‘yin tugagach).

Tahlil brauzerning o‘zida, internetsiz ishlaydi va o‘sha brauzerda saqlanadi.

## QR kod

Har o‘yinchining QR kodi uni PIN yozmasdan kiritadi. Kod ichida server manzili va PIN bor, shuning uchun uni PIN kabi maxfiy tuting. **Server manzili yoki port o‘zgarsa, eski kartalardagi QR ishlamaydi**: kartalarni qayta chop eting (PIN o‘zgarmaydi). Desktop oynadagi QR faqat sahifani ochadi.

## Ulanmasa

- Server va o‘yinchilar **bitta tarmoqda** bo‘lsin. Ba’zi Wi-Fi routerlarda “AP/Client isolation” yoqilgan bo‘ladi, uni o‘chirish kerak.
- Windows birinchi ochilishda xavfsizlik devori so‘rasa, **Private networks** uchun ruxsat bering.
- Linuxda `ufw` yoqilgan bo‘lsa: `sudo ufw allow 8080/tcp`.
- Port band bo‘lsa, dastur oynasida boshqa port yozib saqlang.

Server o‘chib qolsa yoki to‘xtatilsa, ketayotgan o‘yinlar pauzada saqlanadi. Qayta yoqqach, turnir sahifasida **Hammasini davom ettirish** tugmasini bosing.

## O‘rnatish fayllari

`dist/` papkasida. Dastur raqamli imzolanmagan, shuning uchun birinchi ochishda ogohlantirish chiqadi:

- Windows: **More info → Run anyway**.
- macOS: **System Settings → Privacy & Security → Open Anyway**.
- Linux: Ubuntu/Debian uchun `.deb` qulayroq (`sudo apt install ./MaktabShaxmat-*.deb`). AppImage uchun: `chmod +x MaktabShaxmat-*.AppImage`.

## Ma’lumotlar

Hammasi bitta `baza.json` faylida (parollar xeshlangan, PIN kodlar ochiq holda):

- Windows: `%APPDATA%\Maktab Shaxmat\data`
- macOS: `~/Library/Application Support/Maktab Shaxmat/data`
- Linux: `~/.config/Maktab Shaxmat/data`

Zaxira uchun dasturni yopib, shu papkani nusxalang. Aloqa shifrlanmagan HTTP orqali ishlaydi: faqat ishonchli maktab tarmog‘ida foydalaning va portni internetga ochmang.

## Dasturchilar uchun

```bash
npm install
npm start          # desktop dastur
npm run server     # oynasiz server (PORT, DATA_DIR, ADMIN_LOGIN, ADMIN_PASSWORD)
npm test
npm run dist:win   # dist:linux, dist:mac
```

`server/core.js` — butun mantiq, `server/pairing.js` — juftlash, `server/server.js` — HTTP va WebSocket, `web/` — brauzer qismi (yig‘ish bosqichisiz), `web/engine.js` — kompyuter raqib, `web/analysis.js` va `web/review.js` — Stockfish tahlili, `desktop/` — Electron oynasi.

## Reliz chiqarish

O‘rnatish fayllarini GitHub Actions yig‘adi (`.github/workflows/release.yml`). `package.json` dagi versiyani oshirib commit qiling, keyin shu versiya bilan teg yuklang:

```bash
git tag v1.4.0 && git push origin main v1.4.0
```

Testlar uchala tizimda o‘tsa, reliz o‘zi chiqadi. Tayyor fayllar: <https://github.com/khamdullaevuz/maktab-shaxmat/releases>
