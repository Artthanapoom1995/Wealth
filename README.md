# พอร์ตของภูมิ — Wealth Dashboard

แดชบอร์ดสรุปการเงินส่วนตัว (Net worth, กระแสเงินสด, รายรับ/จ่าย, สัดส่วนสินทรัพย์,
waterfall, candlestick, เป้าหมายการออม) — Node + Express + libSQL/SQLite,
แก้ไขข้อมูลได้เต็มรูปแบบผ่านหน้า "จัดการข้อมูล" และเปิดบนมือถือ/ไอโฟนได้สวยงาม

## รันในเครื่อง

```bash
npm install
npm start        # http://localhost:3000
```

ครั้งแรกจะใส่ข้อมูลตัวอย่างให้อัตโนมัติ (เก็บใน `db/wealth.db`)
- `npm run reset` — ล้างแล้วใส่ข้อมูลตัวอย่างใหม่
- `npm test` — รันชุดทดสอบ end-to-end (ทุก endpoint + ระบบ login)

### เปิดดูบนมือถือในเครื่องเดียวกัน (Wi-Fi เดียวกัน)
ขณะรัน `npm start` เปิดบนไอโฟนที่ `http://<LAN-IP ของคอม>:3000`
(ถ้าเชื่อมไม่ได้ ให้อนุญาต Node.js ผ่าน Windows Firewall ขาเข้า)

## โครงสร้าง

| ไฟล์ | หน้าที่ |
|---|---|
| `server.js` | Express — REST API (`/api/*`) + เสิร์ฟหน้าเว็บ |
| `db/schema.sql` | ตาราง: snapshots, yearly, candles, budget, goals, meta |
| `db/index.js` | libSQL client (ไฟล์ในเครื่อง หรือ Turso ผ่าน env) |
| `db/seed.js` | ข้อมูลตัวอย่าง + auto-seed ตอนบูตถ้า DB ว่าง |
| `public/index.html` | หน้า dashboard (responsive) |
| `public/app.js` | เรนเดอร์กราฟ (ApexCharts) + หน้าจัดการข้อมูล (CRUD) |

## ความปลอดภัย (login)

ตั้ง env `DASHBOARD_PASSWORD` เพื่อล็อกเว็บด้วยรหัสผ่าน (session cookie แบบ HMAC-signed)
- ไม่ตั้ง → เปิดให้ทุกคนเข้าได้ (สะดวกตอน dev ในเครื่อง)
- ตั้งเมื่อไหร่ → ต้องล็อกอินก่อนถึงจะเห็น/แก้ข้อมูล · ปุ่ม "ออกจากระบบ" อยู่ในหน้าจัดการข้อมูล

## Deploy ขึ้นเว็บจริง (ฟรี)

ดู [DEPLOY.md](DEPLOY.md) — Render (host) + Turso (database) ทั้งคู่ฟรี ไม่ต้องใช้บัตรเครดิต

## REST API

`GET /api/dashboard` (ข้อมูลรวม + KPI) · และ CRUD ครบที่
`/api/snapshots` · `/api/yearly` · `/api/candles` · `/api/budget` · `/api/goals` · `/api/meta`
