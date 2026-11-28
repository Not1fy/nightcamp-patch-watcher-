# ☁️ คู่มือตั้งค่า Night Camp Patch Detector v2.0 (GitHub Actions 24 ชม.)

ระบบ v2.0 รองรับครบทั้ง **ตรวจจับ 4 ชั้น + Deep Code Diff + 🤖 Gemini AI สรุปภาษาเกมเมอร์ + 🕵️ Datamine & Spoiler Radar + 📡 Server & Announcement Monitor + ⭐ Watchlist & Smart Role Ping**

---

## 1. ตั้งค่าหลักที่ต้องมี (Secrets)
ไปที่หน้า Repo บน GitHub → **Settings → Secrets and variables → Actions → แท็บ Secrets**:

| Secret Name | จำเป็นไหม | วิธีได้มา |
| :--- | :---: | :--- |
| `DISCORD_WEBHOOK_URL` | **จำเป็น** | ลิงก์ Discord Webhook ของห้องที่ต้องการให้แจ้งเตือน |
| `GEMINI_API_KEY` | แนะนำ (ฟรี!) | ขอคีย์ฟรีได้ที่ [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) เพื่อให้ AI แปลโค้ด Diff เป็นภาษาไทยอ่านง่ายส่งเข้า Discord อัตโนมัติ *(ถ้ายังไม่ใส่ ระบบจะยังทำงานปกติแค่ข้ามส่วน AI)* |

---

## 2. ตั้งค่าเสริมแบบโปร (Variables — ไม่ต้อง Hardcode)
ไปที่ **Settings → Secrets and variables → Actions → แท็บ Variables → New repository variable**:

| Variable Name | ตัวอย่างค่า | หน้าที่ |
| :--- | :--- | :--- |
| `REPORT_BASE_URL` | `https://not1fy.github.io/nightcamp-patch-watcher-/patch-data/reports` | แนบปุ่ม **`🌐 เปิด Visual HTML Diff`** ใน Discord ให้กดเปิดดูจากมือถือได้เลย *(ต้องเปิด GitHub Pages ก่อนตามข้อ 3)* |
| `DISCORD_PING_OFFICIAL` | `<@&123456789012345678>` หรือ `@everyone` | แท็ก Role/ทุกคน อัตโนมัติเฉพาะเมื่อออก **Official Patch / Force Reload** |
| `DISCORD_PING_SILENT` | *(ปล่อยว่างไว้ = เงียบไม่แท็ก)* | ถ้าอยากให้แท็กตอน Silent Hotfix ด้วย ค่อยใส่ `<@&ROLE_ID>` |
| `DISCORD_WATCH_KEYWORDS` | `assassin,baphomet,rune,drop,pet` | คำสำคัญที่อยากจับตาเป็นพิเศษ (คั่นด้วยจุลภาค) — ถ้าแพตช์แก้โดนคำเหล่านี้ Embed จะเปลี่ยนเป็นสีม่วงพร้อมป้าย **`⭐ Watchlist Match`** |

---

## 3. เปิดหน้าเว็บ Visual HTML Diff ออนไลน์ฟรี (GitHub Pages)
1. ไปที่ **Settings → Pages**
2. ตรง **Build and deployment** → Source = **Deploy from a branch** → Branch = **`main`** โฟลเดอร์ **`/ (root)`** → กด **Save**
3. รอ ~1 นาที จะเปิดหน้าคลังรายงานทั้งหมดได้ทันทีที่:
   `https://<ชื่อผู้ใช้ของคุณ>.github.io/<ชื่อRepo>/patch-data/reports/`

---

## 4. กดทดสอบว่าทุกฟีเจอร์ติดครบแล้ว
ไปที่แท็บ **Actions → Watch Night Camp Patches → Run workflow** → ติ๊กช่อง **`ส่งข้อความทดสอบเข้า Discord Webhook`** → กด **Run workflow**
กล่องสีเขียวใน Discord จะสรุปสถานะให้ดูเลยว่า `Gemini AI`, `Watchlist`, และ `Visual HTML Pages` เปิดใช้งานครบแล้วหรือยังครับ!
