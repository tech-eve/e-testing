# คู่มือ Deploy ระบบ Excam บน Vercel

ชุดนี้ใช้ **Vercel สำหรับหน้าเว็บและ API proxy** และยังคงใช้ **Google Apps Script + Google Sheets เป็น Backend/ฐานข้อมูล** เดิม

## ไฟล์ที่ใช้ Deploy

- `Index.html` — หน้าเว็บเดิมที่ปรับให้เรียก `/api/gas`
- `api/gas.js` — Vercel Serverless Function ที่ส่ง RPC ต่อไปยัง Apps Script
- `vercel.json` — rewrite `/` ไปที่ `Index.html`
- `Code.gs.txt` — backend สำหรับวางใน Apps Script

## 1. อัปเดต Google Apps Script

1. เปิดโปรเจกต์ Apps Script ที่ผูกกับ Google Sheets เดิม
2. นำโค้ดทั้งหมดจาก `Code.gs.txt` ไปแทน/รวมในไฟล์ `Code.gs` ของโปรเจกต์ โดยรักษาค่าตั้งค่า Spreadsheet ID เดิมไว้
3. ไปที่ **Project Settings → Script Properties** แล้วเพิ่ม property:
   - `GAS_API_TOKEN` = secret แบบสุ่มที่ยาวและคาดเดายาก
4. ไปที่ **Deploy → New deployment → Web app**
   - Execute as: บัญชีเจ้าของโปรเจกต์
   - Who has access: Anyone (การเรียก backend จะถูกตรวจ secret ใน `doPost`)
5. Deploy แล้วคัดลอก URL ที่ลงท้ายด้วย `/exec`

ตัวอย่างสร้าง secret แบบสุ่มด้วย PowerShell:

```powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[BitConverter]::ToString($bytes).Replace('-', '')
```

ใช้ secret เดียวกันทั้ง Script Property และ Vercel Environment Variable ห้ามวาง secret นี้ใน `Index.html` หรือ commit ลง Git

## 2. ตั้งค่า Vercel

1. Import repository/โฟลเดอร์นี้เป็น Vercel Project (Framework Preset: Other)
2. ตั้งค่า Environment Variables ใน **Project Settings → Environment Variables**:
   - `GAS_WEB_APP_URL` = URL Web App ของ Apps Script ที่ลงท้าย `/exec`
   - `GAS_API_TOKEN` = secret เดียวกับ Script Property
3. เลือก Environment ที่ต้องใช้ (Production และ Preview ตามต้องการ) แล้ว Redeploy
4. ตรวจหน้าเว็บที่ `/` และ API ด้วยการใช้งาน Login/โหลดข้อมูลจากระบบ

สามารถใช้ `.env.example` เป็นรายการอ้างอิงได้ แต่ต้องแทนค่าตัวอย่างใน Dashboard ของ Vercel และห้าม commit ไฟล์ `.env` ที่มี secret จริง

## 3. ตั้งค่าและ Deploy ด้วย Vercel CLI (Windows PowerShell)

### 3.1 ติดตั้งและเข้าสู่ระบบ

Vercel CLI รุ่นที่ติดตั้งผ่าน npm ต้องใช้ Node.js 22 ขึ้นไปตามเอกสารปัจจุบัน เปิด PowerShell แล้วตรวจเวอร์ชัน:

```powershell
node --version
npm --version
```

ถ้า Node.js ต่ำกว่า 22 ให้อัปเดต Node.js ก่อน แล้วติดตั้ง CLI และเข้าสู่ระบบ:

```powershell
npm install -g vercel
vercel --version
vercel login
```

ทำตามหน้าเบราว์เซอร์เพื่ออนุญาตบัญชี Vercel จากนั้นเข้าโฟลเดอร์โปรเจกต์:

```powershell
cd "C:\Users\ASUS\OneDrive\Desktop\Excam"
```

### 3.2 เชื่อมโฟลเดอร์กับ Vercel Project

```powershell
vercel link
```

เลือก Team/Scope และเลือก Project เดิม หรือสร้าง Project ใหม่ตามที่ CLI ถาม คำสั่งนี้จะสร้าง `.vercel` เพื่อเก็บการเชื่อมโยง Project ในเครื่อง

### 3.3 เพิ่ม Environment Variables

เพิ่ม URL Apps Script เป็น Config Variable และกำหนดให้ใช้ในทุก environment ที่จะ Deploy:

```powershell
vercel env add GAS_WEB_APP_URL --environment production,preview,development --type config
```

เมื่อ CLI ขอค่า ให้ใส่ URL Web App ของ Apps Script ที่ลงท้ายด้วย `/exec`

เพิ่ม token เป็น Secret Variable:

```powershell
vercel env add GAS_API_TOKEN --environment production,preview,development --type secret
```

เมื่อ CLI ขอค่า ให้ใส่ค่าเดียวกับ Script Property `GAS_API_TOKEN` ใน Apps Script อย่าใส่ token ใน command line, `Index.html` หรือ Git เพราะค่าที่พิมพ์ติดกับ command อาจถูกเก็บใน command history

ออปชัน `--environment` หลายค่าในคำสั่งเดียวต้องใช้ Vercel CLI 64.6.0 ขึ้นไป แนะนำให้ติดตั้ง CLI รุ่นล่าสุด หากต้องการตั้งแยก environment ให้รันคำสั่ง `vercel env add` ซ้ำโดยระบุ `production`, `preview` หรือ `development` ทีละรายการ

ตรวจชื่อและ environment ที่ตั้งค่าไว้:

```powershell
vercel env list
```

Secret values อาจไม่ถูกแสดงกลับหลังบันทึก เป็นพฤติกรรมปกติของ Vercel

### 3.4 ทดสอบในเครื่อง

```powershell
vercel dev
```

`vercel dev` โหลด Development Environment Variables จาก Project ให้อัตโนมัติ แล้วแสดง URL ในเครื่อง เช่น `http://localhost:3000` เปิด URL นั้นและลอง Login/โหลดข้อมูลจากชีตเดิม

ถ้าต้องการสร้างหรืออัปเดต `.env.local` สำหรับเครื่องมืออื่น:

```powershell
vercel env pull .env.local
```

ไฟล์ `.env.local` มี secret ห้ามส่งต่อหรือ commit เข้า Git โครงการนี้ละเว้นไฟล์ `.env.*` ไว้ใน `.gitignore` อยู่แล้ว

### 3.5 Deploy Preview และ Production

สร้าง Preview Deployment:

```powershell
vercel deploy
```

เปิด URL ที่ CLI แสดง แล้วตรวจหน้าหลักและ API หาก Project มี Production Deployment อยู่แล้ว คำสั่งนี้จะสร้าง Preview ตามปกติ **แต่การ Deploy ครั้งแรกของ Project ใหม่อาจถูกกำหนดเป็น Production แม้ไม่ใส่ `--prod`** ถ้าต้องการทดสอบก่อนเปิดจริง ให้ใช้ Project สำหรับทดสอบแยก หรือเตรียม Production Deployment/branch ให้เรียบร้อยก่อน

เมื่อทดสอบผ่านแล้วจึง Deploy Production:

```powershell
vercel deploy --prod
```

ดูรายการ Environment Variables และ logs ได้ด้วย:

```powershell
vercel env list
vercel logs --environment production --query 'level:error' --since 5m
```

เมื่อแก้ Environment Variable แล้ว ต้อง Deploy ใหม่ เพราะ Deployment เดิมยังใช้ค่าที่มีตอนสร้าง Deployment นั้น

### 3.6 ทดสอบ API proxy โดยตรง (ทางเลือก)

แทน `https://YOUR-PROJECT.vercel.app` ด้วย URL Preview/Production ของคุณ:

```powershell
$body = @{ method = 'getUserLoginMode'; args = @() } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri 'https://YOUR-PROJECT.vercel.app/api/gas' -ContentType 'application/json' -Body $body
```

หากเห็น JSON ที่มี `success` และ `requirePassword` แสดงว่า Vercel Function ติดต่อ Apps Script ได้ หากได้ `500` ให้ตรวจ Vercel Environment Variables; หากได้ `502` ให้ตรวจ URL `/exec`, Apps Script Web App deployment และ Script Property token ให้ตรงกัน

## 4. อัปเดตภายหลัง

เมื่อแก้โค้ด Apps Script ให้ Deploy เวอร์ชันใหม่ของ Web App โดยใช้ URL `/exec` เดิม (Manage deployments → Edit → New version) หากเปลี่ยน URL ให้แก้ `GAS_WEB_APP_URL` ใน Vercel แล้ว Redeploy

## หมายเหตุสำคัญ

- `Index.html` ยังใช้รูปแบบ callback ของ `google.script.run` แต่มี compatibility layer ที่ส่งคำขอไปยัง Vercel `/api/gas`; token อยู่เฉพาะฝั่ง server
- Apps Script `doPost` ตรวจ `GAS_API_TOKEN` และอนุญาตเฉพาะรายชื่อ RPC ที่กำหนดไว้
- ผู้ใช้ทั่วไปและ Admin ยังอ่าน/เขียน Google Sheets เดิมตามโค้ด backend
- Log การเข้าใช้ที่เพิ่มไว้ก่อนหน้านี้ยังเก็บใน LocalStorage ของแต่ละเบราว์เซอร์ ไม่ได้รวมเป็น Log กลาง
- PDF report ใช้หน้าต่าง Print ของเบราว์เซอร์และเลือก Save as PDF
- ก่อนเปิดใช้งานจริง ให้ตรวจสิทธิ์/การเข้าถึงของ Apps Script, ชีตข้อมูล, และบัญชี User/Admin ที่มีอยู่

## เอกสารทางการที่ใช้อ้างอิง

- [Vercel CLI overview](https://vercel.com/docs/cli) — ติดตั้ง CLI และข้อกำหนด Node.js บน Windows
- [Deploying a project from the CLI](https://vercel.com/docs/projects/deploy-from-cli) — `vercel link`, preview, ตรวจ deployment และ production
- [vercel env](https://vercel.com/docs/cli/env) — เพิ่ม/ดู/ดึง Environment Variables และตัวเลือก environment
- [Environment variables](https://vercel.com/docs/environment-variables) — การ scope variables และการ redeploy หลังเปลี่ยนค่า
