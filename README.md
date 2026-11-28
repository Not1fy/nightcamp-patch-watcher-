# ☁️ คู่มือติดตั้ง Night Camp Patch Detector บน GitHub Actions (รันฟรี 24 ชม. ไม่ต้องเปิดคอม)

ชุดนี้เตรียมทุกอย่างไว้ครบแล้ว รวมถึงต้นฉบับแพตช์ `v0.3.146` (`game-20261128-1729`) และไฟล์ Workflow (`.github/workflows/watch-nightcamp.yml`)

---

## ขั้นตอนที่ 1: สร้าง Discord Webhook (สำหรับรับแจ้งเตือน)
1. เข้า Discord เซิร์ฟเวอร์ของคุณ → คลิกเฟือง **Edit Channel (แก้ไขห้อง)** ที่ต้องการให้บอทแจ้งเตือน
2. ไปที่ **Integrations (การเชื่อมต่อ)** → **Webhooks** → กด **New Webhook**
3. ตั้งชื่อเช่น `Night Camp Patch Bot` แล้วกด **Copy Webhook URL** เก็บไว้ *(อย่าให้คนอื่นเห็นลิงก์นี้!)*

---

## ขั้นตอนที่ 2: สร้าง Repository บน GitHub และอัปโหลดไฟล์ชุดนี้
1. เข้า [https://github.com/new](https://github.com/new)
2. ตั้งชื่อ Repo เช่น `nightcamp-patch-watcher`
   - เลือก **Public** = ฟรีไม่จำกัดนาทีตลอดไป *(แนะนำ — โค้ดนี้ไม่มีความลับใด ๆ เพราะ Webhook อยู่ใน Secrets แยกต่างหาก)*
   - หรือเลือก **Private** = ฟรีเดือนละ 2,000 นาที *(ตั้งเช็คทุก 15 นาทีใช้ ~400–600 นาที/เดือน อยู่ในโควตาฟรีสบาย ๆ)*
3. กด **Create repository**
4. อัปโหลดไฟล์ทั้งหมดในโฟลเดอร์ `Nightcamp-Patch-Detector-GitHub` ขึ้น Repo นี้ (สามารถใช้ **GitHub Desktop** หรือรันคำสั่งด้านล่างในโฟลเดอร์นี้):
   ```bash
   git init -b main
   git add .
   git commit -m "init: Night Camp Patch Detector 24/7"
   git remote add origin https://github.com/<ชื่อผู้ใช้ของคุณ>/nightcamp-patch-watcher.git
   git push -u origin main
   ```

---

## ขั้นตอนที่ 3: ใส่ Discord Webhook ใน GitHub Secrets (ปลอดภัย 100%)
1. เข้าหน้า Repo ของคุณบน GitHub → ไปที่แท็บ **Settings**
2. เมนูซ้ายเลือก **Secrets and variables** → **Actions**
3. กดปุ่มเขียว **New repository secret**
   - **Name:** `DISCORD_WEBHOOK_URL`
   - **Secret:** วางลิงก์ Discord Webhook ที่ก๊อปมาในขั้นตอนที่ 1
4. กด **Add secret**

---

## ขั้นตอนที่ 4: เปิดสิทธิ์ให้ Workflow บันทึก Snapshot & ทดสอบยิงเข้า Discord!
1. ไปที่แท็บ **Settings** → เมนูซ้าย **Actions** → **General**
2. เลื่อนลงมาที่ **Workflow permissions** → ติ๊กเลือก **Read and write permissions** แล้วกด **Save**
3. ไปที่แท็บ **Actions** ด้านบน → คลิก **Watch Night Camp Patches** ทางซ้าย
4. กดปุ่ม **Run workflow** (มุมขวา) → ติ๊กช่อง **`ส่งข้อความทดสอบเข้า Discord Webhook`** → กดปุ่มเขียว **Run workflow**
5. รอ ~15 วินาที จะมีกล่องสีเขียวเด้งเข้าห้อง Discord ของคุณว่า **`✅ Night Camp Patch Detector เชื่อมต่อสำเร็จ!`** — แปลว่าพร้อมทำงาน 24 ชั่วโมงแล้วครับ!

---

## 💡 ตัวเลือกเสริม: เปิดอ่านรายงาน HTML Visual Diff บนเว็บจากมือถือได้เลย (GitHub Pages)
1. ไปที่ **Settings** → **Pages**
2. ตรง **Build and deployment** เลือก Source = **Deploy from a branch** → Branch = **`main`** โฟลเดอร์ `/ (root)` → กด **Save**
3. กลับไปที่ **Settings** → **Secrets and variables** → **Actions** → แท็บ **Variables** → กด **New repository variable**:
   - **Name:** `REPORT_BASE_URL`
   - **Value:** `https://<ชื่อผู้ใช้ของคุณ>.github.io/<ชื่อRepo>/patch-data/reports`
4. พอมีแพตช์ใหม่เข้า Discord จะมีลิงก์ **`🌐 เปิด Visual HTML Diff`** ให้จิ้มเปิดอ่านโค้ดสีเขียว/แดงสวย ๆ บนมือถือหรือคอมได้ทันที!

---

## ⚙ การปรับความถี่ในการเช็ค
เปิดไฟล์ `.github/workflows/watch-nightcamp.yml` แล้วแก้บรรทัด `cron`:
- ทุก 10 นาที: `'*/10 * * * *'`
- ทุก 15 นาที (ค่าเริ่มต้น): `'*/15 * * * *'`
- ทุก 30 นาที: `'*/30 * * * *'`
