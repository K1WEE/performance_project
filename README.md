# Survive The Mekong — Dual-Projector Interactive Stage Controller

ซอฟต์แวร์ควบคุมโชว์ Interactive Survival บนเวทีสำหรับโปรเจคเตอร์ 2 ตัว (กำแพง + พื้น) พร้อมระบบโหวตมือถือสไตล์ Kahoot, มินิเกมแม่น้ำจับปลา Real-Time 60fps และระบบจับการเคลื่อนไหวด้วยกล้อง 4 โหมด (`ml5.js` + `MediaPipe Offline` + `Color Tracking` + `Motion Tracking`)

## วิธีเริ่มต้นใช้งาน (Quick Start)

```powershell
# 1. ติดตั้งแพ็กเกจ (ทำครั้งแรกครั้งเดียว)
npm install

# 2. ดาวน์โหลดไฟล์โมเดล MediaPipe สำหรับใช้งานแบบ Offline 100% บนเวที
npm run setup:mediapipe

# 3. รันระบบทั้งหมด (Server + Client)
npm run dev
```

หรือสำหรับวันแสดงจริง (Production Build — เร็วและเสถียรที่สุด รันพอร์ตเดียว `3001`):

```powershell
npm run build
npm start
```

## การจัดวางหน้าจอ Extended Display (3 จอ)

| หน้าจอ | URL (Dev) | URL (Prod) | หน้าที่ |
| :--- | :--- | :--- | :--- |
| **Monitor 1 (หลังเวที)** | `http://localhost:5173/operator` | `http://localhost:3001/operator` | Operator Control Center, Cue List, Script Editor, กล้อง Tracking & Warping |
| **Monitor 2 (โปรเจคเตอร์กำแพง)** | `http://localhost:5173/wall` | `http://localhost:3001/wall` | ฉายภาพ/วิดีโอพื้นหลัง + Dynamic HUD (HP/Water/Hunger/Health/Arsenic) + กราฟโหวต % |
| **Monitor 3 (โปรเจคเตอร์พื้น)** | `http://localhost:5173/floor` | `http://localhost:3001/floor` | ฉายแม่น้ำโขง Real-Time 60fps ปลาว่าย คลื่นน้ำโต้ตอบ มินิเกมจับปลา และสีสารหนู |
| **Smartphones (ผู้ชม)** | `http://<LAN-IP>:5173/vote` | `http://<LAN-IP>:3001/vote` | หน้าโหวตสไตล์ Kahoot (สแกน QR Code จากหน้า Lobby หรือมุมขวาจอกำแพง) |

> **ทิปวันแสดงจริง:** ลากหน้าต่าง `/wall` ไปจอโปรเจคเตอร์กำแพง และ `/floor` ไปจอโปรเจคเตอร์พื้น แล้ว **ดับเบิลคลิก** ที่หน้าจอเพื่อเข้าโหมด Fullscreen (และกดคลิก 1 ครั้งบนจอที่เลือกเป็น Audio Output เพื่อปลดล็อกเสียงเบราว์เซอร์)

## ระบบโหวตมือถือผ่าน 4G/5G (กรณีผู้ชมไม่ได้ต่อ Wi-Fi เวที)

รัน Cloudflare Tunnel แบบฟรีบนเครื่องเวที:
```powershell
cloudflared tunnel --url http://localhost:3001
```
จากนั้นคัดลอก URL ที่ได้ (เช่น `https://xxxx.trycloudflare.com`) ไปวางในแท็บ **QR & Net** บนหน้า `/operator` แล้วกดอัปเดต — QR Code บนจอกำแพงจะเปลี่ยนอัตโนมัติทันที

## ระบบกล้อง 4 โหมด (`client/src/lib/cameraTracker.ts`)

1. **`ml5.js` BodyPose (MoveNet):** จับโครงกระดูกนักแสดงด้วย `ml5.bodyPose()` โดยตรง (เลือกจับมือ / เท้า / ทั้งสองอย่าง / ลำตัว)
2. **MediaPipe Pose (Offline 100%):** ใช้ไฟล์ `.task` + WASM ที่เก็บไว้ใน `client/public/mediapipe/` ไม่ต้องใช้อินเทอร์เน็ตในฮอลล์
3. **Color Prop Tracking:** จิ้มสีปลายอุปกรณ์/ฉมวกจากภาพกล้องสดเพื่อจับตำแหน่ง
4. **Motion Diff Tracking:** จับความต่างของเฟรม (เหมาะกับกล้องติดเพดานมุมก้ม 90°)

**ตรวจจับใบหน้า (Face Detection):** สวิตช์ในแท็บ Camera ใช้โมเดล MediaPipe BlazeFace ตีกรอบใบหน้าพร้อม % ความมั่นใจบนภาพกล้อง ใช้ร่วมกับโหมดไหนก็ได้ (ไม่วิเคราะห์อารมณ์) — ถ้ายังไม่ได้รัน `npm run setup:mediapipe` จะโหลดโมเดลจากอินเทอร์เน็ตแทน

ใต้ภาพกล้องมีแถบสรุปว่ากำลังจับอะไรอยู่ (จำนวนคน / ใบหน้า / จุด Tracking) และบนภาพจะตีกรอบ + ป้ายชื่อให้ทุกอย่างที่จับได้

ทุกโหมดส่งพิกัดผ่าน **4-Point Homography Calibration** และมี **Floor Mini-Map Manual Override** + ปุ่ม **Catch Fish Now** ให้ Operator กดแทนได้ทันทีหากจำเป็น

## ฉาก Campfire — ก่อไฟปิ้งปลา (`mode: 'campfire'`)

ฉากที่ใช้กล้องจับท่าแขนของนักแสดง (ต้องใช้โหมด ml5 หรือ MediaPipe):

1. **เก็บฟืน** — ยืนตัวตรง กวาดแขนขึ้นเร็วๆ 1 ครั้ง = ฟืน 1 ชิ้นลอยไปรวมที่กองกลางจอ (ค่าเริ่มต้น 4 ชิ้น)
2. **ไฟติด** — เก็บครบ กองฟืนติดไฟ แล้วรอ X วินาทีปลาโผล่ขึ้นมาข้างจอ
3. **ปิ้งปลา** — กวาดแขน (ขึ้นหรือด้านข้าง) = ลากปลามาวางบนไฟ เริ่มนับถอยหลัง ปลาเปลี่ยนภาพ 5 ระดับ (ดิบ → สุกพอดี ไม่มีไหม้)
4. **กิน** — กวาดแขนขึ้น 1 ครั้ง = กัด 1 คำ ภาพหายเป็นวงกลมทีละคำจนหมด แล้วทั้งฉากค่อยๆ เฟดหาย

ตั้งค่าได้ใน Scene Properties: รูป/ขนาด/ตำแหน่งของฟืน กองฟืน ไฟ ปลา 5 ระดับ, เวลาปิ้ง, จำนวนคำ, ความไวการจับท่า
หน้า Operator แท็บ **Sources → Fire** มีปุ่มทำแทนท่าของนักแสดง (+1 ฟืน / ลากปลา / ข้ามเวลา / กัด) และปุ่มเริ่มฉากใหม่

## คำสั่งทดสอบ

```powershell
npm test        # รัน Unit Tests (ShowEngine & 4-Point Homography)
npm run typecheck
npm run build
```
