import ExcelJS from 'exceljs';

interface DutyEntry {
  name: string;
  swapped_with?: string;
}

interface DutyDay {
  date: string;
  display_date: string;
  thu: string;
  is_weekend: boolean;
  day: {
    bao_cao_ngay: DutyEntry[];
    truc_dien_thoai: DutyEntry[];
    truc_camera: DutyEntry[];
  };
  night: {
    truc_dien_thoai: DutyEntry[];
    truc_camera: DutyEntry[];
  };
}

export interface WeekScheduleExportData {
  week_start: string;
  display_range: string;
  days: DutyDay[];
}

function formatEntryDisplay(entry: DutyEntry): string {
  const name = String(entry?.name || '').trim();
  const swappedWith = String(entry?.swapped_with || '').trim();
  if (!name) return '';
  if (swappedWith && swappedWith !== name) {
    return `${name} (đổi với ${swappedWith})`;
  }
  return name;
}

function joinEntries(entries: DutyEntry[] = []): string {
  return entries.map(formatEntryDisplay).filter(Boolean).join(', ');
}

/**
 * Xuất lịch trực tuần ra file Excel (.xlsx) đúng bố cục bảng mẫu của ứng dụng gốc.
 */
export async function exportWeekExcel(schedule: WeekScheduleExportData): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Lich Truc Tuan', {
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
    },
  });

  const thinSide: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF000000' } };
  const mediumSide: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: 'FF000000' } };
  const alignCenter: Partial<ExcelJS.Alignment> = {
    horizontal: 'center',
    vertical: 'middle',
    wrapText: true,
  };

  // Tiêu đề
  ws.mergeCells('A1:G1');
  ws.getCell('A1').value = 'LỊCH TRỰC TUẦN';
  ws.getCell('A1').font = { name: 'Times New Roman', size: 14, bold: true };
  ws.getCell('A1').alignment = alignCenter;
  ws.getRow(1).height = 24;

  ws.mergeCells('A2:G2');
  ws.getCell('A2').value = `(${schedule.display_range})`;
  ws.getCell('A2').font = { name: 'Times New Roman', size: 12, bold: true };
  ws.getCell('A2').alignment = alignCenter;
  ws.getRow(2).height = 20;
  ws.getRow(3).height = 8;

  // Header 2 tầng (Dòng 4-5)
  ws.mergeCells('A4:A5');
  ws.getCell('A4').value = 'THỨ';
  ws.mergeCells('B4:B5');
  ws.getCell('B4').value = 'NGÀY';
  ws.mergeCells('C4:E4');
  ws.getCell('C4').value = 'NGÀY';
  ws.mergeCells('F4:G4');
  ws.getCell('F4').value = 'ĐÊM';

  ws.getCell('C5').value = 'BÁO CÁO NGÀY';
  ws.getCell('D5').value = 'TRỰC ĐIỆN THOẠI';
  ws.getCell('E5').value = 'TRỰC CAMERA';
  ws.getCell('F5').value = 'TRỰC ĐIỆN THOẠI';
  ws.getCell('G5').value = 'TRỰC CAMERA';

  ws.getRow(4).height = 24;
  ws.getRow(5).height = 30;

  for (const r of [4, 5]) {
    for (let c = 1; c <= 7; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { name: 'Times New Roman', size: 11, bold: true };
      cell.alignment = alignCenter;
    }
  }

  // Dữ liệu 7 ngày (Dòng 6 -> 12)
  (schedule.days || []).forEach((dayObj, idx) => {
    const rowIdx = 6 + idx;
    ws.getRow(rowIdx).height = 28;

    const rowValues = [
      dayObj.thu,
      dayObj.display_date,
      joinEntries(dayObj.day?.bao_cao_ngay),
      joinEntries(dayObj.day?.truc_dien_thoai),
      joinEntries(dayObj.day?.truc_camera),
      joinEntries(dayObj.night?.truc_dien_thoai),
      joinEntries(dayObj.night?.truc_camera),
    ];

    rowValues.forEach((val, i) => {
      const colIdx = i + 1;
      const cell = ws.getCell(rowIdx, colIdx);
      cell.value = val;
      cell.alignment = alignCenter;
      const isBold =
        colIdx === 1 ||
        colIdx === 4 ||
        colIdx === 6 ||
        (colIdx === 3 && String(val).includes('đổi với'));
      cell.font = { name: 'Times New Roman', size: 11, bold: isBold };

      if (dayObj.is_weekend) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF92D050' },
        };
      }
    });
  });

  // Viền đậm khung ngoài bảng (A4:G12)
  for (let r = 4; r <= 12; r++) {
    for (let c = 1; c <= 7; c++) {
      const cell = ws.getCell(r, c);
      cell.border = {
        left: c === 1 ? mediumSide : thinSide,
        right: c === 7 ? mediumSide : thinSide,
        top: r === 4 ? mediumSide : thinSide,
        bottom: r === 12 ? mediumSide : thinSide,
      };
    }
  }

  // Độ rộng cột cân đối cho in ngang (Landscape)
  const colWidths: Record<number, number> = { 1: 8, 2: 14, 3: 24, 4: 18, 5: 32, 6: 18, 7: 32 };
  Object.entries(colWidths).forEach(([colIdx, width]) => {
    ws.getColumn(Number(colIdx)).width = width;
  });

  const buffer = await wb.xlsx.writeBuffer();
  const mondayStr = String(schedule.week_start || '').replace(/-/g, '') || 'tuan';
  const filename = `LichTrucTuan_${mondayStr}.xlsx`;

  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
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

  return filename;
}
