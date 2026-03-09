# Devamsızlık Takip PWA – Web’de Yayınlama

Uygulama tamamen statik (HTML, CSS, JS). Aşağıdaki yöntemlerden biriyle ücretsiz ve HTTPS üzerinden yayınlayabilirsiniz.

---

## 1. Netlify (Önerilen)

1. [netlify.com](https://netlify.com) adresine gidin, ücretsiz hesap açın.
2. **Sites** → **Add new site** → **Deploy manually** (veya **Import from Git** ile repo bağlayın).
3. **Manual deploy**: Proje klasörünü sürükleyip bırakın (drag & drop) veya şu komutla yükleyin:

   ```bash
   cd /Users/codev/absenteizm
   npx netlify deploy --prod --dir=.
   ```

4. Netlify size bir adres verir (örn. `https://random-name.netlify.app`). **Site ismini** **Site settings** → **Domain management** → **Change site name** ile değiştirebilirsiniz.

**Git ile:** Repoyu Netlify’a bağlayın; `netlify.toml` sayesinde otomatik olarak bu klasör yayınlanır.

---

## 2. Vercel

1. [vercel.com](https://vercel.com) adresine gidin, GitHub ile giriş yapın.
2. **Add New** → **Project** → Repoyu seçin (veya **Import** ile klasörü yükleyin).
3. **Root Directory** proje klasörü olsun, **Build Command** boş bırakın, **Output Directory** boş veya `.` olsun.
4. **Deploy** ile yayınlanır; örn. `https://proje-adin.vercel.app`.

Komut satırından:

```bash
cd /Users/codev/absenteizm
npx vercel --prod
```

---

## 3. GitHub Pages

1. Projeyi bir GitHub reposuna push edin.
2. Repo → **Settings** → **Pages** → **Source**: **GitHub Actions**.
3. Projede `.github/workflows/deploy.yml` oluşturup aşağıdaki workflow’u ekleyin; her push’ta site güncellenir.

`.github/workflows/deploy.yml` örneği:

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/upload-pages-artifact@v3
        with:
          path: .
      - uses: actions/deploy-pages@v4
        id: deploy
```

4. **Settings** → **Pages** → **Actions** ile deploy’u tetikleyin. Site `https://kullanici-adin.github.io/repo-adin/` adresinde açılır.

**Not:** GitHub Pages alt dizinde (örn. `/repo-adin/`) çalışırsa, `index.html` ve `manifest.json` içindeki yolları buna göre güncellemeniz gerekebilir (base path). Kök domain kullanıyorsanız ek işlem gerekmez.

---

## 4. Yerel sunucu ile test

Yayına almadan önce HTTPS benzeri ortamda test etmek için:

```bash
cd /Users/codev/absenteizm
npx serve . -l 3000
```

Tarayıcıda `http://localhost:3000` açın. Service Worker HTTP’de de çalışır (localhost için); canlı yayında mutlaka **HTTPS** kullanın.

---

## PWA notları

- Service Worker yalnızca **HTTPS** (veya localhost) üzerinde etkinleşir; bu yüzden Netlify/Vercel/GitHub Pages uygun.
- Yayınladıktan sonra telefondan “Ana ekrana ekle” ile PWA olarak kurabilirsiniz.
- `manifest.json` ve `sw.js` proje kökünde olduğu için bu ayarlarla doğru yüklenir.
