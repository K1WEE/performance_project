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

## คำสั่งทดสอบ

```powershell
npm test        # รัน Unit Tests (ShowEngine & 4-Point Homography)
npm run typecheck
npm run build
```

## Scene Builder และ Ghost Arcade OSC

เปิด `http://localhost:3001/scene-builder` (หรือกด **Scene Builder** ใน Operator) เพื่อสร้างเลเยอร์เสริมของแต่ละ Cue บนจอ Wall:

1. กด **New** เพื่อเพิ่ม Container หรือ ลาก prop ลงผืนฉาก ระบบจะสร้าง Container แรกให้เอง
2. ลาก **Campfire**, Text, รูป หรือวิดีโอที่อัปโหลดมาวางใน Container แล้วเลือกเพื่อย้าย ปรับขนาด หมุน ซ่อน หรือล็อก
3. เมื่อบันทึกแล้ว เลเยอร์จะปรากฏใน `/wall` จริงและใน OBS Preview / Program ของระบบนี้

การเชื่อม Ghost Arcade เป็นตัวเลือกของแต่ละ Cue (ค่าเริ่มต้นปิด):

1. ใน Ghost Arcade เปิด **Settings → Integrations → OSC**, เปิด listener ที่ UDP `8000` และเตรียม VJ clip ที่ต้องการ
2. ใน Scene Builder เปิด **Enable OSC**, ใส่ IP ของเครื่อง Ghost และ OSC address เช่น `/ghost/vj/a/layer/1/clip/1`
3. เมื่อ Cue ถูกนำขึ้น Live ผ่าน Transition ระบบจะส่งค่า `1.0` ไปที่ address นั้น

เพื่อความปลอดภัย ระบบยอมส่ง OSC ไปที่ `localhost` หรือ private LAN IPv4 เท่านั้น และล็อกไว้ที่พอร์ต Ghost Arcade มาตรฐาน `8000`.

### Mapping Workspace, Scene Folders และ Shared Canvas

ใน Scene Builder มี 3 โหมดที่เปลี่ยนได้จากปุ่ม **Compose / Map / Draw**:

1. **Compose** — จัด Container และ props (กองไฟ, ข้อความ, รูป, วิดีโอ) ตามปกติ
2. **Map** — เลือก Container แล้วกด **New 4-corner surface** เพื่อรวมเป็นภาพเดียว จากนั้นลากจุด `TL / TR / BR / BL` บนผืนฉากให้พอดีกับหน้า/ด้านของวัตถุจริง การปรับจะแสดงบน `/wall` และ Preview แบบทันที
3. **Draw** — วาดเส้นหรือวางข้อความบน shared canvas ของ Cue โดยตรง ไม่สร้าง Container หรือ layer แยก

กด **Save Folder** ทางซ้ายเพื่อตั้งชื่อและเก็บชุด Container + mapping ของ Cue นั้นไว้ใช้ซ้ำกับ Cue อื่นผ่าน **ใช้กับ Cue นี้**. ส่วน **Media library** มีปุ่ม `พับ / ย่อ / เต็ม`; กดไอคอนมุมขวาของสื่อเพื่อเปิดดูไฟล์เต็มในแท็บใหม่ หรือคลิก/ลากสื่อนั้นไปใส่ฉากได้.
