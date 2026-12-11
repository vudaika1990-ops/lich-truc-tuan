/**
 * Tiện ích tải tệp an toàn và tương thích 100% trên mọi trình duyệt:
 * - Chuyển đổi chuỗi Base64 / Data URL sang Blob URL nhị phân
 * - Gắn thẻ <a> ẩn vào DOM và kích hoạt sự kiện click của trình duyệt
 * - Tự động dọn dẹp bộ nhớ Blob URL sau khi hoàn tất
 */
export function downloadFile(
  data: string,
  filename: string,
  mimeType = 'application/octet-stream'
) {
  if (!data) return;

  try {
    let blob: Blob;

    if (data.startsWith('data:')) {
      const parts = data.split(';base64,');
      const detectedMime = parts[0].replace('data:', '') || mimeType;
      const b64 = parts[1] || '';
      const binaryStr = atob(b64);
      const len = binaryStr.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      blob = new Blob([bytes], { type: detectedMime });
    } else {
      // Kiểm tra xem data có phải chuỗi base64 nhị phân thô không
      try {
        const cleanB64 = data.trim().replace(/\s/g, '');
        const binaryStr = atob(cleanB64);
        const len = binaryStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: mimeType });
      } catch {
        // Nếu không phải chuỗi base64 hợp lệ, tạo text blob thông thường
        blob = new Blob([data], { type: mimeType });
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();

    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 1500);
  } catch (err) {
    console.error('Lỗi khi tải tệp xuống:', err);
    // Phương án dự phòng trực tiếp nếu trình duyệt chặn Blob
    const fallbackLink = document.createElement('a');
    fallbackLink.href = data;
    fallbackLink.download = filename;
    fallbackLink.target = '_blank';
    document.body.appendChild(fallbackLink);
    fallbackLink.click();
    setTimeout(() => document.body.removeChild(fallbackLink), 1500);
  }
}
