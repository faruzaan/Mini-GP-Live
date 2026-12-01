# Mini GP Live

Balap mobil mini 3D untuk acara live. Layar utama menampilkan sirkuit Three.js;
penonton bergabung dari HP lewat QR, memilih mobil, lalu tap untuk mengisi
energi dan memicu turbo.

**Live sekarang:** <https://43.157.210.140.nip.io/>  
Halaman penonton: `https://43.157.210.140.nip.io/play`

> URL `nip.io` di atas adalah alamat sementara yang langsung menunjuk ke VPS.
> Untuk acara sungguhan, gunakan domain sendiri (lihat bagian Deployment).

## Cara menjalankan acara

1. Buka `https://43.157.210.140.nip.io/` di laptop/TV yang terhubung proyektor.
2. Tekan `F` untuk fullscreen. QR dan kode room tampil di layar.
3. Minta penonton scan QR dan memilih satu dari enam mobil.
4. Tekan `S` (atau tombol **Mulai balapan**) untuk memulai countdown.
5. Setelah penonton tap, energi mobil naik. Energi penuh memicu turbo otomatis.
6. Saat mobil pertama finis, podium dan confetti tampil. Tekan `R` untuk ronde
   berikutnya tanpa reload.

Shortcut host:

| Tombol | Fungsi |
| --- | --- |
| `S` | Mulai balapan |
| `R` | Reset ke lobby |
| `0` / `1` / `2` / `3` | Kamera director / chase / wide / finish |
| `F` | Fullscreen |
| `H` | Sembunyikan/tampilkan bar kontrol |
| `Q` | Perbesar QR fullscreen (klik QR juga bisa) |

Tambahkan `?broadcast=1` pada URL host untuk menyembunyikan bar kontrol
otomatis saat layar dipakai sebagai browser source OBS. Tambahkan `?perf=1`
untuk overlay FPS, frame time, draw call, dan resolusi render.

## Fitur

- **Server-authoritative**: simulasi 30 Hz di server, snapshot 30 Hz ke host dan
  5 Hz ke HP. Hasil balapan tidak bisa dimanipulasi dari browser. Host memakai
  snapshot interpolation ±120 ms agar gerakan mobil tetap halus saat jaringan
  atau frame rate sedikit tidak rata.
- **Ringan untuk penonton**: halaman `/play` tidak memuat Three.js, hanya UI
  dan Socket.IO (±20 KB gzip + CSS).
- **QR + room code**: penonton bisa join dari kamera HP tanpa install.
- **Boost berbasis tap**: batas tap per pemain, batch 200 ms, energi mobil
  bersama, turbo 2,4 detik, cooldown, dan rubber band agar balapan tetap ketat.
  Jumlah pendukung juga menambah kekuatan turbo (tim teramai boost-nya lebih
  kuat), jadi memilih pihak tetap berpengaruh saat semua mobil penuh energi.
- **Enam mobil** dengan nama, warna, dan nomor yang mudah dikonfigurasi.
- **Tahan reconnect**: refresh HP atau host tidak menghilangkan room selama
  server hidup.
- **Mobile-friendly**: tombol boost besar, getar, wake lock layar, sound toggle.
- **Sirkuit prosedural**: jalan, curb, grandstand, jumbotron, crowd, dan mobil
  dibuat dari primitif Three.js. Tidak ada aset model eksternal.
- **Director broadcast**: cut otomatis antar kamera trackside/chase/wide,
  kamera start, kamera finis, dan kamera manual.
- **Hidup**: smoke ban saat start, percikan turbo, bendera berkibar, crowd
  bergelombang, papan iklan LED, lower-third FINAL LAP / PHOTO FINISH.
- **Audio**: mesin yang mengikuti kecepatan, kerumunan, turbo whoosh, countdown,
  dan fanfare finis. Di-unlock oleh klik Start (aturan autoplay browser).
- **Quality mode** Auto/High/Low + adaptive resolution; bisa diganti di bar
  admin. `Auto` disarankan untuk laptop iGPU.
- **Mode OBS**: `?broadcast=1`; overlay performa `?perf=1`.

## Arsitektur

```text
HP penonton (/play) ── tap ter-batch ──▶ Node + Socket.IO
                                          │  simulasi 30 Hz (server)
                                          │  snapshot 30 Hz / 5 Hz
                                          ▼
                               Layar host (/) — Three.js
```

- `src/host/` — scene Three.js, kamera director, HUD, QR, audio, partikel.
- `src/host/quality.ts` — profil quality Auto/High/Low.
- `src/host/scene/interpolation.ts` — buffer snapshot + interpolasi gerakan mobil.
- `src/player/` — halaman HP tanpa Three.js.
- `src/shared/` — config mobil, konfigurasi race, geometri sirkuit, tipe pesan.
- `server/` — room manager, race engine, Express + Socket.IO.
- `scripts/load-test.ts` — simulasi banyak penonton.
- `deploy/` — contoh service systemd dan Nginx.

## Development

```bash
npm install
npm run dev
```

- Host dev: `http://localhost:5173/`
- Player dev: `http://localhost:5173/play?room=KODE`
- Server Socket.IO: `127.0.0.1:3300` (diproksikan oleh Vite)
- Untuk tes dari HP di Wi-Fi yang sama, buka host lewat IP LAN laptop
  (`http://192.168.x.x:5173/`); QR otomatis memakai origin tersebut.

Build dan jalankan seperti produksi:

```bash
npm run build
npm start
# buka http://127.0.0.1:3300/
```

`npm run build` menghasilkan `dist/` (client) dan `dist-server/server.mjs`
(server yang sudah di-bundle). Produksi tidak memerlukan `tsx`.

Test:

```bash
npm test
npm run smoke
BASE_URL=https://43.157.210.140.nip.io npm run smoke
npm run loadtest -- --url http://127.0.0.1:3300 --players 100 --duration 8
```

`npm run smoke` memakai Chromium untuk membuka host + halaman HP, memilih
mobil, memulai race, menekan boost, dan memastikan energi naik. Load test
membuat room baru, 100 player, memulai race, lalu setiap player mengirim tap
5×/detik. Pada VPS ini ±4,5% CPU dan ±90 MB RAM untuk 100 player; target aman
50–200 penonton aktif.

Jika Chromium tidak ada di `/usr/bin/google-chrome`, set `CHROME_PATH`.

## Performa & quality

Host adalah bagian terberat karena merender Three.js. Versi ini dioptimalkan
untuk laptop iGPU:

- **Auto** (default): target internal ±1,45 juta piksel (sekitar 1605×903 pada
  layar 1080p), tanpa shadow real-time, dan resolusi diturunkan otomatis bila
  frame time memburuk.
- **High**: native 1080p + shadow map 1536 untuk laptop dengan GPU lebih kuat.
- **Low**: ±900 ribu piksel internal dan tanpa shadow.
- Backdrop blur besar di panel host dihapus; diganti panel opaque.
- Draw call mobil turun drastis dengan menggabungkan body dan memakai satu
  `InstancedMesh` untuk 24 roda. Draw call scene berkisar ±100–135 saat race
  (sebelumnya >360).
- Jumbotron memakai tekstur 512×256 dan update maksimal 1×/detik.
- Lobby dibatasi 30 fps pada Auto/Low; render berhenti saat tab tidak aktif.

Gunakan `?perf=1` untuk melihat angka aktual di laptop host, lalu pilih High
hanya jika FPS masih nyaman. Baris `SNAP/BUF/EXT` menunjukkan interval snapshot,
kedalaman buffer interpolasi, dan apakah host sedang mengekstrapolasi karena
snapshot terlambat. Tombol quality ada di bar admin.

## Konfigurasi

- **Mobil / branding default**
  `src/shared/cars.ts` — nama, nomor, dan warna 6 mobil.
  `src/shared/protocol.ts` — judul acara, jumlah lap, durasi target lap,
  formula energi/turbo, rate limit tap, dan frekuensi snapshot.
- **Sirkuit**
  `src/shared/track.ts` — control point Catmull-Rom, lebar trek, lane, dan
  faktor kecepatan tikungan.
- **Quality / performa**
  `src/host/quality.ts` — budget piksel, shadow, dan FPS lobby tiap mode.
- **Environment server** (lihat `.env.example`):

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `PORT` | `3300` | Port internal Node |
| `HOST` | `0.0.0.0` | Gunakan `127.0.0.1` di belakang Nginx |
| `PUBLIC_URL` | kosong | Origin yang dipakai untuk QR, mis. `https://race.contoh.id` |
| `EVENT_TITLE` | `Mini GP Live` | Judul di layar host |
| `EVENT_SUBTITLE` | `Balap mini, dukungan nyata.` | Subjudul |

Mengubah jumlah mobil membutuhkan penambahan lane di `TRACK_LANES` dan layout
UI; konfigurasi saat ini dirancang untuk 6 mobil.

## Deployment yang sedang berjalan

VPS ini menjalankan:

- systemd: `mini-race-live.service`
- environment: `/etc/mini-race-live.env`
- Nginx: `/etc/nginx/sites-available/mini-race-live`
- TLS: Let's Encrypt untuk `43.157.210.140.nip.io` (perpanjangan otomatis
  oleh Certbot + deploy hook reload Nginx)
- Node hanya listen di `127.0.0.1:3300`; port publik hanya 80/443.
- Template ada di `deploy/`.

Redeploy setelah perubahan kode:

```bash
cd /home/ubuntu/projects/mini-race-live
npm ci
npm run build
sudo systemctl restart mini-race-live
```

Lihat status/log:

```bash
sudo systemctl status mini-race-live
journalctl -u mini-race-live -f
curl -s https://43.157.210.140.nip.io/api/health
```

### Memakai domain sendiri (disarankan untuk acara)

Domain `faruzaan.web.id` sudah punya wildcard Cloudflare Origin Certificate di
VPS. Untuk memakai `race.faruzaan.web.id`:

1. Di Cloudflare DNS, tambahkan `A` record `race` → `43.157.210.140`,
   proxy **Proxied** (oranye), mode SSL **Full (strict)**.
2. Pasang upgrade map sekali:
   `sudo cp deploy/nginx-upgrade-map.conf /etc/nginx/conf.d/mini-race-live-upgrade.conf`
   (di VPS ini sudah terpasang).
3. Salin `deploy/nginx-race-subdomain.conf` ke
   `/etc/nginx/sites-available/race.faruzaan.web.id`, symlink ke
   `sites-enabled`, lalu `sudo nginx -t && sudo systemctl reload nginx`.
4. Ubah `PUBLIC_URL=https://race.faruzaan.web.id` di
   `/etc/mini-race-live.env`, lalu restart service.
5. Buka host dari domain baru; QR akan otomatis memakai domain tersebut.

Tanpa Cloudflare/token DNS, alamat `nip.io` bisa langsung dipakai selama VPS
dan port 80/443 tetap terbuka.

### Docker

```bash
docker build -t mini-race-live .
docker run --rm -p 3300:3300 -e PUBLIC_URL=http://localhost:3300 mini-race-live
```

Untuk produksi, letakkan di belakang reverse proxy TLS seperti Nginx/Caddy.

## Catatan operasional

- Room disimpan di memori. Restart server menghapus room; buka host lagi dan
  tampilkan QR baru.
- Host harus tetap membuka tab `/`. Jika host refresh, room yang sama dipakai
  kembali lewat token di `sessionStorage`.
- Pemain yang refresh otomatis reconnect dan kembali ke mobil yang sama.
- Penonton yang join di tengah balapan tetap bisa memilih mobil dan tap.
- Setelah race selesai, pemain tetap di mobilnya; host bisa langsung reset.
- Batas tap server adalah 9 tap/detik per pemain dan energi mobil dibatasi,
  sehingga spam tidak membuat satu mobil melaju tanpa batas.
- Audio host dimulai setelah klik Start (kebijakan autoplay browser). Tombol
  SOUND ON/OFF ada di bar admin dan di footer HP.
- Tekan `Q` untuk QR fullscreen saat penonton kesulitan scan dari jauh.
- Tidak ada taruhan, akun, chat, atau pembayaran. Semua interaksi hanya boost.

## Lisensi

MIT.
