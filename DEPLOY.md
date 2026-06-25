# 🚀 วิธี deploy ขึ้นเว็บจริง (ฟรี) — Render + Turso

แอปนี้เป็น Node + Express + libSQL
- **ในเครื่อง** (ไม่ตั้งค่าอะไร) → ใช้ไฟล์ `db/wealth.db`
- **บนเว็บ** → ใช้ **Turso** (SQLite บนคลาวด์ ฟรี ข้อมูลถาวร) + host บน **Render** (ฟรี)

ใช้เวลาประมาณ 15 นาที ทั้งหมดฟรี ไม่ต้องใช้บัตรเครดิต

---

## ขั้นที่ 1 — เอาโค้ดขึ้น GitHub

> ถ้ายังไม่มีบัญชี GitHub สมัครที่ https://github.com (ฟรี)

ในโฟลเดอร์โปรเจกต์ รันทีละบรรทัด (ผม init + commit ให้แล้ว เหลือแค่ push):

```bash
# สร้าง repo ใหม่บน github.com ก่อน (ตั้งชื่อ เช่น wealth-dashboard) แล้วเอา URL มาใส่
git remote add origin https://github.com/<ชื่อคุณ>/wealth-dashboard.git
git branch -M main
git push -u origin main
```

---

## ขั้นที่ 2 — สร้างฐานข้อมูล Turso (ฟรี)

1. ไปที่ https://turso.tech → **Sign up** (ล็อกอินด้วย GitHub ง่ายสุด)
2. กด **Create Database**
   - ตั้งชื่อ เช่น `wealth`
   - เลือก region ใกล้ไทย เช่น **Singapore (sin)**
3. เข้าไปที่ database ที่สร้าง แล้วเก็บค่า 2 อย่าง:
   - **URL** หน้าตาแบบ `libsql://wealth-xxxx.turso.io`
   - **Token** — กดเมนู **Create Token** (หรือ Generate token) แล้วคัดลอกไว้

> ตัวเลือก CLI (ถ้าถนัด): `turso db create wealth` แล้ว `turso db show wealth --url` และ `turso db tokens create wealth`

---

## ขั้นที่ 3 — Deploy บน Render (ฟรี)

1. ไปที่ https://render.com → **Sign up** (ล็อกอินด้วย GitHub)
2. กด **New +** → **Web Service** → เลือก repo `wealth-dashboard`
3. Render จะตรวจเจอ Node อัตโนมัติ ตรวจให้ตรงนี้:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** **Free**
4. เลื่อนไปหัวข้อ **Environment Variables** กด **Add** ใส่ 2 ตัว:

   | Key | Value |
   |---|---|
   | `TURSO_DATABASE_URL` | URL จากขั้นที่ 2 (`libsql://...`) |
   | `TURSO_AUTH_TOKEN` | Token จากขั้นที่ 2 |
   | `DASHBOARD_PASSWORD` | ตั้งรหัสผ่านเอง — สำหรับล็อกอินเข้าดู/แก้ข้อมูล |
   | `SESSION_SECRET` | (ไม่บังคับ) สตริงสุ่มยาวๆ เพิ่มความปลอดภัยของ session |

   > 🔒 **สำคัญ:** ถ้าไม่ตั้ง `DASHBOARD_PASSWORD` ใครมีลิงก์ก็เข้าดู/แก้ข้อมูลการเงินคุณได้ — แนะนำให้ตั้งเสมอเมื่อขึ้นเว็บจริง

5. กด **Create Web Service** → รอ build ~2-3 นาที
6. เสร็จแล้วจะได้ลิงก์ เช่น `https://wealth-dashboard-xxxx.onrender.com`

ครั้งแรกที่เปิด แอปจะ **ใส่ข้อมูลตัวอย่างให้อัตโนมัติ** (auto-seed) แล้วเปิดดูได้บนมือถือทันที 🎉

> 💡 ทางลัด: เพราะมีไฟล์ `render.yaml` อยู่แล้ว จะใช้ **New + → Blueprint** ก็ได้ Render จะตั้งค่าให้เอง เหลือแค่กรอก 2 secret

---

## ข้อควรรู้เกี่ยวกับ Render Free

- เว็บจะ **"หลับ" หลังไม่มีคนเข้า ~15 นาที** → เปิดครั้งถัดไปจะรอ ~30-50 วิ (ระหว่างรอจะเห็นหน้า "กำลังโหลด" ไม่ใช่จอขาว) — ข้อมูลไม่หาย เพราะอยู่บน Turso
- **กันเว็บหลับ (ฟรี):** สมัคร https://uptimerobot.com → Add New Monitor → ใส่ URL `https://<ของคุณ>.onrender.com/healthz` → ตั้ง ping ทุก 5 นาที (แอปมี endpoint `/healthz` ไว้ให้แล้ว)
- หรือย้ายไป Vercel ภายหลัง (ไม่มี cold start) — โค้ดรองรับอยู่แล้ว

---

## รันในเครื่อง (dev)

```bash
npm install
npm start          # เปิด http://localhost:3000  (ใช้ไฟล์ db/wealth.db)
npm run reset      # ล้าง + ใส่ข้อมูลตัวอย่างใหม่
```

อยากทดสอบต่อ Turso จากในเครื่อง: ก็อป `.env.example` เป็น `.env` แล้วใส่ค่า 2 ตัว
