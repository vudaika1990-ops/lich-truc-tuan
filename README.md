# Phân Công Lịch Trực Tuần (Google Apps Script + Cloudflare Pages)

Phiên bản tách riêng từ phân hệ **Phân công lịch trực** của hệ thống Quản Lý Văn Bản PRO, sử dụng:
- **Backend & Database:** Google Apps Script + Google Sheets (`apps-script/Code.gs`)
- **Frontend:** React + TypeScript + Tailwind CSS (`frontend/`), triển khai trên Cloudflare Pages
- **Xuất Excel (.xlsx):** Xử lý trực tiếp trên trình duyệt bằng `exceljs` giữ nguyên định dạng bảng mẫu.

## 1. Triển khai Google Apps Script
1. Mở [Google Apps Script](https://script.google.com/) hoặc tạo từ một Google Sheet trống (**Tiện ích mở rộng -> Apps Script**).
2. Dán nội dung `apps-script/Code.gs` vào `Code.gs` và `apps-script/appsscript.json` vào manifest.
3. Chọn **Triển khai (Deploy) -> Triển khai mới (New deployment) -> Ứng dụng web (Web app)**:
   - Thực thi dưới tên: **Tôi (Me)**
   - Ai có quyền truy cập: **Bất kỳ ai (Anyone)**
4. Sao chép URL Web App (`https://script.google.com/macros/s/.../exec`).

## 2. Cấu hình & Chạy Frontend
```bash
cd frontend
npm install
npm run dev
```
Có thể đặt biến môi trường `VITE_GAS_WEBAPP_URL` khi build cho Cloudflare Pages, hoặc nhập trực tiếp URL trong giao diện **Cấu hình Kết nối**.

## 3. Triển khai Cloudflare Pages
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: `frontend`
- Environment variable (tùy chọn): `VITE_GAS_WEBAPP_URL=https://script.google.com/macros/s/.../exec`
