/**
 * Climate Zones (Latitude & Köppen A/B/C/D/E/H) & Thai Station Climographs
 * Zero DOM / Canvas imports — Standard Meteorology Textbook Reference.
 */

export function getLatitudeZones(axialTiltDeg = 23.5) {
  const tilt = Math.max(0, Math.min(30, Number(axialTiltDeg) || 0));
  const polarEdge = 90 - tilt;
  return [
    {
      id: 'tropical',
      nameTh: 'เขตร้อน',
      minAbsLat: 0,
      maxAbsLat: tilt,
      rangeLabel: `0°–${tilt.toFixed(1)}°`,
      color: 'rgba(245, 158, 11, 0.30)',
      descTh: 'รับรังสีดวงอาทิตย์ใกล้ตั้งฉากตลอดปี อุณหภูมิสูง'
    },
    {
      id: 'temperate',
      nameTh: 'เขตอบอุ่น',
      minAbsLat: tilt,
      maxAbsLat: polarEdge,
      rangeLabel: `${tilt.toFixed(1)}°–${polarEdge.toFixed(1)}°`,
      color: 'rgba(16, 185, 129, 0.26)',
      descTh: 'มี 4 ฤดูกาลชัดเจน มุมแสงเปลี่ยนมากระหว่างปี'
    },
    {
      id: 'polar',
      nameTh: 'เขตหนาว',
      minAbsLat: polarEdge,
      maxAbsLat: 90,
      rangeLabel: `${polarEdge.toFixed(1)}°–90°`,
      color: 'rgba(56, 189, 248, 0.30)',
      descTh: 'รังสีตกเฉียงตลอดปี เกิดกลางวัน–กลางคืนขั้วโลก'
    }
  ];
}

export const KOPPEN_ZONES = [
  {
    code: 'A',
    nameTh: 'เขตร้อนชื้น',
    color: '#059669',
    latBandTh: '0°–20°',
    descTh: 'อุณหภูมิเฉลี่ยทุกเดือน ≥ 18 °C เช่น Af (ฝนชุกตลอดปี), Aw (สะวันนา)'
  },
  {
    code: 'B',
    nameTh: 'เขตแห้งแล้ง',
    color: '#d97706',
    latBandTh: '20°–32°',
    descTh: 'การระเหยมากกว่าหยาดน้ำฟ้า พบมากแถบความกดอากาศสูงกึ่งเขตร้อน'
  },
  {
    code: 'C',
    nameTh: 'เขตอบอุ่น',
    color: '#84cc16',
    latBandTh: '32°–48°',
    descTh: 'ฤดูหนาวไม่รุนแรง (เดือนหนาวสุด −3 ถึง 18 °C)'
  },
  {
    code: 'D',
    nameTh: 'เขตหนาวภาคพื้นทวีป',
    color: '#6366f1',
    latBandTh: '48°–68° เหนือ',
    hemisphereConstraint: 'north-only',
    descTh: 'พบเฉพาะซีกโลกเหนือ เพราะละติจูด 45°–65° ใต้เป็นมหาสมุทรเกือบทั้งหมด จึงไม่มีผืนทวีปขนาดใหญ่กักเก็บความหนาวจัด'
  },
  {
    code: 'E',
    nameTh: 'เขตขั้วโลก',
    color: '#0ea5e9',
    latBandTh: '68°–90°',
    descTh: 'เดือนร้อนสุดเฉลี่ย < 10 °C เป็นทุนดราและพืดน้ำแข็ง'
  },
  {
    code: 'H',
    nameTh: 'เขตภูเขาสูง',
    color: '#64748b',
    latBandTh: 'ทุกละติจูด (สูงมาก)',
    descTh: 'ภูมิอากาศแปรผันตามระดับความสูง (อุณหภูมิลด ~6.5 °C ต่อ 1 km)'
  }
];

export const THAI_CLIMOGRAPHS = {
  'chiang-mai': {
    id: 'chiang-mai',
    nameTh: 'เชียงใหม่',
    koppen: 'Aw',
    regionTh: 'ภาคเหนือ',
    latDeg: 18.8,
    summaryTh: 'มีฤดูแล้งชัดเจน (พ.ย.–เม.ย.) ฝนตกชุกช่วง พ.ค.–ต.ค. จากมรสุมตะวันตกเฉียงใต้',
    months: [
      { m: 'ม.ค.', rainMm: 7, tempC: 21.1 },
      { m: 'ก.พ.', rainMm: 9, tempC: 23.4 },
      { m: 'มี.ค.', rainMm: 18, tempC: 26.8 },
      { m: 'เม.ย.', rainMm: 52, tempC: 29.2 },
      { m: 'พ.ค.', rainMm: 158, tempC: 28.4 },
      { m: 'มิ.ย.', rainMm: 121, tempC: 27.6 },
      { m: 'ก.ค.', rainMm: 152, tempC: 27.1 },
      { m: 'ส.ค.', rainMm: 224, tempC: 26.8 },
      { m: 'ก.ย.', rainMm: 205, tempC: 26.6 },
      { m: 'ต.ค.', rainMm: 118, tempC: 25.8 },
      { m: 'พ.ย.', rainMm: 46, tempC: 23.8 },
      { m: 'ธ.ค.', rainMm: 16, tempC: 21.2 }
    ]
  },
  'khon-kaen': {
    id: 'khon-kaen',
    nameTh: 'ขอนแก่น',
    koppen: 'Aw',
    regionTh: 'ภาคตะวันออกเฉียงเหนือ',
    latDeg: 16.4,
    summaryTh: 'สลับฤดูแล้งจัดกับฤดูฝนชัดเจน ฝนมากสุดช่วง ส.ค.–ก.ย. จากร่องมรสุมและพายุหมุน',
    months: [
      { m: 'ม.ค.', rainMm: 6, tempC: 23.0 },
      { m: 'ก.พ.', rainMm: 17, tempC: 25.6 },
      { m: 'มี.ค.', rainMm: 36, tempC: 28.4 },
      { m: 'เม.ย.', rainMm: 68, tempC: 30.1 },
      { m: 'พ.ค.', rainMm: 175, tempC: 29.3 },
      { m: 'มิ.ย.', rainMm: 166, tempC: 28.6 },
      { m: 'ก.ค.', rainMm: 155, tempC: 28.2 },
      { m: 'ส.ค.', rainMm: 208, tempC: 27.8 },
      { m: 'ก.ย.', rainMm: 234, tempC: 27.4 },
      { m: 'ต.ค.', rainMm: 112, tempC: 26.6 },
      { m: 'พ.ย.', rainMm: 18, tempC: 24.7 },
      { m: 'ธ.ค.', rainMm: 5, tempC: 22.8 }
    ]
  },
  'nakhon-si': {
    id: 'nakhon-si',
    nameTh: 'นครศรีธรรมราช',
    koppen: 'Af',
    regionTh: 'ภาคใต้ฝั่งอ่าวไทย',
    latDeg: 8.4,
    summaryTh: 'ฝนตกชุกตลอดปี ไม่มีฤดูแล้งชัด ฝนสูงสุด พ.ย.–ธ.ค. เพราะมรสุมตะวันออกเฉียงเหนือพัดผ่านอ่าวไทย',
    months: [
      { m: 'ม.ค.', rainMm: 148, tempC: 26.2 },
      { m: 'ก.พ.', rainMm: 68, tempC: 26.7 },
      { m: 'มี.ค.', rainMm: 78, tempC: 27.6 },
      { m: 'เม.ย.', rainMm: 108, tempC: 28.3 },
      { m: 'พ.ค.', rainMm: 158, tempC: 28.0 },
      { m: 'มิ.ย.', rainMm: 112, tempC: 27.9 },
      { m: 'ก.ค.', rainMm: 118, tempC: 27.6 },
      { m: 'ส.ค.', rainMm: 124, tempC: 27.5 },
      { m: 'ก.ย.', rainMm: 156, tempC: 27.2 },
      { m: 'ต.ค.', rainMm: 298, tempC: 26.8 },
      { m: 'พ.ย.', rainMm: 582, tempC: 26.3 },
      { m: 'ธ.ค.', rainMm: 465, tempC: 25.9 }
    ]
  },
  ranong: {
    id: 'ranong',
    nameTh: 'ระนอง',
    koppen: 'Am',
    regionTh: 'ภาคใต้ฝั่งอันดามัน',
    latDeg: 9.9,
    summaryTh: 'ด้านรับลมมรสุมตะวันตกเฉียงใต้หน้าเทือกเขา ฝนชุกหนักมากช่วง พ.ค.–ต.ค.',
    months: [
      { m: 'ม.ค.', rainMm: 16, tempC: 26.8 },
      { m: 'ก.พ.', rainMm: 24, tempC: 27.5 },
      { m: 'มี.ค.', rainMm: 54, tempC: 28.3 },
      { m: 'เม.ย.', rainMm: 152, tempC: 28.6 },
      { m: 'พ.ค.', rainMm: 486, tempC: 27.6 },
      { m: 'มิ.ย.', rainMm: 618, tempC: 27.0 },
      { m: 'ก.ค.', rainMm: 662, tempC: 26.8 },
      { m: 'ส.ค.', rainMm: 742, tempC: 26.6 },
      { m: 'ก.ย.', rainMm: 678, tempC: 26.5 },
      { m: 'ต.ค.', rainMm: 418, tempC: 26.8 },
      { m: 'พ.ย.', rainMm: 138, tempC: 26.9 },
      { m: 'ธ.ค.', rainMm: 36, tempC: 26.6 }
    ]
  }
};

/**
 * Classifies tropical Köppen climate code (Af / Am / Aw) from 12-month data:
 *   Af: P_dry >= 60 mm
 *   Am: P_dry < 60 mm and P_dry >= 100 - P_ann / 25
 *   Aw: P_dry < 100 - P_ann / 25
 */
export function classifyTropicalKoppen(months = []) {
  if (!Array.isArray(months) || months.length === 0) {
    return { koppen: 'Aw', minTempC: 0, annualRainMm: 0, driestMonthMm: 0, amThresholdMm: 100 };
  }
  const annualRainMm = months.reduce((sum, x) => sum + Number(x.rainMm || 0), 0);
  const driestMonthMm = Math.min(...months.map((x) => Number(x.rainMm || 0)));
  const minTempC = Math.min(...months.map((x) => Number(x.tempC || 0)));
  const amThresholdMm = Number((100 - annualRainMm / 25).toFixed(2));
  let koppen = 'Aw';
  if (driestMonthMm >= 60) koppen = 'Af';
  else if (driestMonthMm >= amThresholdMm) koppen = 'Am';
  return { koppen, minTempC, annualRainMm, driestMonthMm, amThresholdMm };
}

export function getStationClimograph(id = 'chiang-mai') {
  const st = THAI_CLIMOGRAPHS[id] || THAI_CLIMOGRAPHS['chiang-mai'];
  const cls = classifyTropicalKoppen(st.months);
  const avgTempC = st.months.reduce((sum, x) => sum + x.tempC, 0) / st.months.length;
  const maxRainMonth = st.months.reduce((best, cur) => (cur.rainMm > best.rainMm ? cur : best), st.months[0]);
  const dryMonthsCount = st.months.filter((x) => x.rainMm < 60).length;
  return {
    ...st,
    annualRainMm: cls.annualRainMm,
    driestMonthMm: cls.driestMonthMm,
    amThresholdMm: cls.amThresholdMm,
    verifiedKoppen: cls.koppen,
    avgTempC: Number(avgTempC.toFixed(1)),
    maxRainMonth,
    dryMonthsCount
  };
}

export function compareStations(idA = 'chiang-mai', idB = 'nakhon-si') {
  const a = getStationClimograph(idA);
  const b = getStationClimograph(idB);
  return {
    stationA: a,
    stationB: b,
    annualRainDiffMm: b.annualRainMm - a.annualRainMm,
    dryMonthsDiff: a.dryMonthsCount - b.dryMonthsCount
  };
}
