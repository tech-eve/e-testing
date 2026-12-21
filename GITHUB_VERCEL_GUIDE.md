# คู่มืออัปโหลด Excam ขึ้น GitHub และเชื่อม Vercel

คู่มือนี้ใช้ไฟล์ในโฟลเดอร์ `C:\Users\ASUS\OneDrive\Desktop\Excam` เพื่ออัปเดตเว็บ `e-testing-weld.vercel.app` ให้ใช้การเข้าสู่ระบบด้วย **ชื่อ-นามสกุลและรหัสสาขา** แทน Username/Password การอัปเดตต้องทำทั้ง Vercel และ Google Apps Script เพราะ Vercel ให้บริการหน้าเว็บและ API proxy ส่วน Apps Script เป็น backend ที่อ่าน Google Sheets

## ไฟล์ที่ต้องอยู่ใน GitHub repository

วางไฟล์และโฟลเดอร์ตามโครงสร้างนี้ไว้ที่ระดับบนสุดของ repository:

```text
Index.html
Code.gs
api/
  gas.js
vercel.json
package.json
.gitignore
.env.example
```

`Code.gs` ใช้คัดลอกเข้า Apps Script ส่วนไฟล์ที่ Vercel ใช้โดยตรงคือ `Index.html`, `api/gas.js`, `vercel.json` และ `package.json` เก็บโฟลเดอร์ `api` ไว้ตามเดิม เพราะ Vercel ใช้ไฟล์ `api/gas.js` เป็น API endpoint

ห้ามอัปโหลดไฟล์ `.env` หรือ `.env.local` ที่มีค่าจริง ห้ามใส่ `GAS_API_TOKEN` ใน GitHub, `Index.html` หรือไฟล์หน้าเว็บ ตัวอย่าง `.env.example` ในโฟลเดอร์นี้ใช้ placeholder และอัปโหลดได้

## 1. สร้าง GitHub repository

1. เข้า [github.com](https://github.com) และลงชื่อเข้าใช้
2. กดเครื่องหมาย `+` ด้านขวาบน แล้วเลือก **New repository**
3. ตั้งชื่อ เช่น `excam` เลือก **Private** เพื่อไม่เปิดเผยซอร์สต่อสาธารณะ
4. หากกำลังนำไฟล์โปรเจกต์นี้ขึ้น repository ใหม่ ให้ยังไม่เลือกสร้าง README, `.gitignore` หรือ License ในหน้า GitHub เพราะโฟลเดอร์ Excam มีไฟล์เหล่านี้อยู่แล้ว
5. กด **Create repository** และเปิดหน้า repository ที่สร้าง

ถ้ามี repository ของโปรเจกต์นี้อยู่แล้ว ให้ใช้ repository เดิมแทนการสร้างใหม่ อย่าสร้าง repo ใหม่โดยไม่จำเป็น เพราะ Vercel Project เดิมอาจเชื่อมกับ repo เดิมอยู่

## 2. อัปโหลดไฟล์จาก Windows ไป GitHub ผ่านเว็บไซต์

1. เปิดหน้าแรกของ repository ที่ต้องการใช้
2. กด **Add file → Upload files**
3. จาก File Explorer เปิดโฟลเดอร์ `C:\Users\ASUS\OneDrive\Desktop\Excam`
4. ลาก `Index.html`, `Code.gs`, `vercel.json`, `package.json`, `.gitignore` และ `.env.example` ไปยังช่องอัปโหลด
5. ลากโฟลเดอร์ `api` ไปด้วยทั้งโฟลเดอร์ เพื่อให้ `api/gas.js` อยู่ใน path ที่ถูกต้อง
6. ตรวจรายการไฟล์ก่อน commit ว่ามี `api/gas.js` และไม่มี `.env` หรือ `.env.local`
7. ใส่ commit message เช่น `Update name and branch code login`
8. เลือก commit เข้า branch หลัก เช่น `main` แล้วกด **Commit changes**

GitHub ระบุว่าการอัปโหลดผ่านเว็บรองรับได้สูงสุด 100 ไฟล์ต่อครั้ง และแต่ละไฟล์ไม่เกิน 25 MiB ดูขั้นตอนจาก [GitHub Docs: Adding a file to a repository](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository)

## 3. เชื่อม repository กับ Vercel Project เดิม

ใช้โปรเจกต์เดิม `e-testing-weld` เพื่อคงโดเมน `e-testing-weld.vercel.app` ไว้

1. เข้า [vercel.com/dashboard](https://vercel.com/dashboard) และเลือก Project `e-testing-weld`
2. เปิด **Settings → Git**
3. ตรวจส่วน **Connected Git Repository**
4. ถ้ายังไม่เชื่อม ให้เลือกเชื่อม GitHub แล้วอนุญาต Vercel เข้าถึง repository ที่สร้างไว้
5. ถ้ามี repository เดิมเชื่อมอยู่แล้ว ให้ตรวจว่าเป็น repository ที่เพิ่งอัปโหลดไฟล์ล่าสุด อย่าเปลี่ยน repository หากไม่แน่ใจว่า repo ใหม่นี้เป็นแหล่งซอร์สที่ต้องการ
6. ตรวจ **Production Branch** ว่าตรงกับ branch ที่ commit ไฟล์ เช่น `main`
7. ใน Settings ของ Project ตรวจ **Root Directory** ให้ชี้ไปยังโฟลเดอร์ที่มี `Index.html`, `api` และ `vercel.json` อยู่ด้วยกัน โดยทั่วไปคือ `./`
8. ถ้ามีตัวเลือก Framework Preset ให้ใช้ **Other** สำหรับโครงสร้างนี้

เมื่อเชื่อมแล้ว Vercel จะสร้าง deployment เมื่อมีการ push/commit ไปยัง branch ต่าง ๆ และ branch Production จะอัปเดต Production Deployment ตามการตั้งค่าของ Project อ่านเพิ่มที่ [Vercel Docs: Deploying GitHub Projects](https://vercel.com/docs/git/vercel-for-github)

## 4. ตรวจ Environment Variables ใน Vercel

ใน Project `e-testing-weld` ไปที่ **Settings → Environment Variables** แล้วตรวจค่าต่อไปนี้:

- `GAS_WEB_APP_URL` — URL Web App ของ Apps Script ที่ลงท้าย `/exec`
- `GAS_API_TOKEN` — secret ที่ตั้งไว้ใน Apps Script Script Properties ให้ตรงกันทุกตัวอักษร

กำหนดให้ Environment ที่ต้องการใช้งานมีตัวแปรครบ โดยปกติอย่างน้อยคือ **Production** ถ้าแก้ Environment Variable ต้องสร้าง deployment ใหม่ เพราะ deployment เก่ายังคงใช้ค่าที่มีตอนสร้าง

อย่าส่งค่า token ให้ผู้อื่น อย่าวาง token ลง GitHub หรือใน source code

## 5. อัปเดต Google Apps Script backend

1. เปิด Apps Script Project ที่ผูกกับ Google Sheets ของ Excam
2. เปิดไฟล์ `Code.gs` แล้วแทนโค้ดด้วยไฟล์ `Code.gs` ที่อยู่ในโฟลเดอร์โปรเจกต์นี้ หาก Apps Script Project เดิมกำหนด `SS_ID` ไว้ ให้คง Spreadsheet ID เดิมไว้ ถ้าเป็น script ที่ผูกกับ Sheet โดยตรงและใช้ `SS_ID = ""` อยู่แล้ว ให้คงรูปแบบเดิม
3. ไปที่ **Project Settings → Script Properties** ตรวจว่ามี `GAS_API_TOKEN` และตรงกับ Environment Variable ของ Vercel
4. กด **Deploy → Manage deployments** เลือก Web App เดิม แล้วกดแก้ไข เลือก **New version** และ Deploy
5. ใช้ URL `/exec` เดิม หากได้ URL ใหม่ ให้อัปเดต `GAS_WEB_APP_URL` ใน Vercel แล้ว Deploy ใหม่
6. ก่อนย้ายช่องข้อมูล รันสำรองชีต `login` ไว้ก่อน
7. ใน Apps Script Editor เลือกฟังก์ชัน `migrateToNameBranchLogin` แล้วกด **Run** หนึ่งครั้ง ยืนยันสิทธิ์ที่ระบบร้องขอ

Migration นี้ล้างเฉพาะคอลัมน์ B ซึ่งเป็นช่อง legacy/password และตั้งหัวตารางใหม่ โดยคง `staffKey` คอลัมน์ A ไว้ ประวัติสอบและใบประกาศเดิมจึงยังอ้างรหัสพนักงานภายในเดิมได้ ห้ามลบหรือสร้าง `staffKey` ใหม่ให้แถวเดิม

ชีต `login` ยังเก็บรายชื่อและ `staffKey` เดิมไว้ ระบบจะนำ `staffKey` เดิมกลับมาใช้เมื่อชื่อเต็มและรหัสสาขาที่กรอกตรงกับแถวเดิม เพื่อเชื่อมประวัติสอบเก่า:

| คอลัมน์ | ข้อมูล |
| --- | --- |
| A | `staffKey` ภายใน — ห้ามเปลี่ยนแถวเดิม |
| B | ช่อง legacy ไม่ใช้แล้ว |
| C | ชื่อ-นามสกุลเต็ม |
| D | ชื่อสาขา |
| E | รหัสสาขา |
| F | Role (`admin` หรือ `employee`) |
| G | แบรนด์ |
| H | หัวข้อสอบที่อนุญาต |

ผู้สอบที่ไม่พบในชีตสามารถกรอกชื่อและรหัสสาขาเองได้ ระบบจะไม่ปฏิเสธเพราะไม่มีรายชื่อในทะเบียน และจะสร้าง `guest_...` key แบบคงที่จากชื่อกับรหัสสาขาเพื่อผูกประวัติใหม่ ช่องสาขาจะแสดงชื่อสาขาจากทะเบียนเมื่อหารหัสพบ หากไม่พบจะแสดงรหัสที่กรอก

การเข้าสู่ระบบแบบนี้ไม่ยืนยันตัวบุคคล หากข้อมูลที่กรอกตรงกับบัญชี Admin ในชีต ระบบยังอาจให้ Role ของบัญชีนั้น ผู้ที่รู้ชื่อและรหัสสาขาของ Admin จึงอาจเข้าถึงหน้าผู้ดูแลได้ ห้ามใช้วิธีนี้หากต้องการป้องกันการปลอมตัวหรือจำกัดสิทธิ์ Admin

## 6. ตรวจว่าการเผยแพร่สำเร็จ

1. เปิด **Vercel → Project `e-testing-weld` → Deployments** แล้วรอ deployment จาก commit ล่าสุดขึ้นสถานะ Ready
2. เปิด `https://e-testing-weld.vercel.app/` ในหน้าต่างไม่ระบุตัวตน หรือกด `Ctrl+F5`
3. หน้า Login ต้องมีช่อง `ชื่อ-นามสกุล` และ `รหัสสาขา` เท่านั้น ไม่ควรแสดงสมัคร Username/Password หรือการตั้งค่า Login Mode เก่า
4. ทดสอบได้ทั้งชื่อและรหัสสาขาที่มีในชีต และข้อมูลใหม่ที่ไม่มีในชีต ระบบควรให้เข้าได้ทั้งคู่
5. หากขึ้น `Unauthorized` ให้ตรวจว่า `GAS_API_TOKEN` ใน Vercel ตรงกับ Script Property ชื่อเดียวกันใน Apps Script ทุกตัวอักษร แล้ว Deploy Vercel ใหม่
6. หากขึ้น `Method not allowed` ให้ตรวจว่า commit ที่ Deploy มี `api/gas.js` ที่อนุญาต `loginUserByIdentity` และ Apps Script Web App ที่ URL ใน `GAS_WEB_APP_URL` เป็นเวอร์ชันที่มี `loginUserByIdentity` ใน allowlist ของ `doPost`

`Method not allowed` เกิดได้เมื่อหน้าเว็บเรียก RPC ใหม่ แต่ Vercel API proxy หรือ Apps Script backend ที่ Production ยังเป็นเวอร์ชันเก่า การ Deploy เฉพาะ `Index.html` จึงไม่พอ ต้องอัปเดตทั้งสองส่วน

`Unauthorized` จาก API หมายถึง Vercel เรียก Apps Script ด้วย token ที่ไม่ตรงหรือไม่มีค่า ไม่ใช่การปฏิเสธชื่อพนักงาน ค่า `GAS_API_TOKEN` ใช้ยืนยันการเชื่อมต่อระหว่างระบบ และไม่ใช่ Username/Password ของพนักงาน ห้ามลบการตรวจ token ใน backend

## เอกสารทางการ

- [GitHub Docs: Creating a new repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)
- [GitHub Docs: Adding a file to a repository](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository)
- [Vercel Docs: Deploying GitHub Projects](https://vercel.com/docs/git/vercel-for-github)
- [Vercel Docs: Deploying Git Repositories](https://vercel.com/docs/git)
