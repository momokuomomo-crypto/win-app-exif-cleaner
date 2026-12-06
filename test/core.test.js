const { test } = require('node:test');
const assert = require('node:assert');
const core = require('../core.js');

// ---- テスト用素材の構築 ----

// リトルエンディアンのTIFF（EXIF本体）を組み立てる
// IFD0: Make / Model / DateTime / ExifIFDポインタ / GPSポインタ
// GPS: 北緯35度39分18秒、東経139度44分27秒
function buildTiff() {
  const buf = new Uint8Array(266);
  const w16 = (off, v) => { buf[off] = v & 0xff; buf[off + 1] = (v >> 8) & 0xff; };
  const w32 = (off, v) => { w16(off, v & 0xffff); w16(off + 2, (v >>> 16) & 0xffff); };
  const ascii = (off, s) => { for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i); };
  const entry = (ifdOff, idx, tag, type, count, value) => {
    const e = ifdOff + 2 + idx * 12;
    w16(e, tag); w16(e + 2, type); w32(e + 4, count); w32(e + 8, value);
  };
  const rational = (off, num, den) => { w32(off, num); w32(off + 4, den); };

  ascii(0, 'II'); w16(2, 42); w32(4, 8); // ヘッダ、IFD0はオフセット8
  const IFD0 = 8, EXIF_IFD = 74, GPS_IFD = 92;
  const MAKE = 158, MODEL = 166, DT = 178, DTO = 198, LAT = 218, LNG = 242;

  w16(IFD0, 5);
  entry(IFD0, 0, 0x010f, 2, 8, MAKE);        // Make
  entry(IFD0, 1, 0x0110, 2, 12, MODEL);      // Model
  entry(IFD0, 2, 0x0132, 2, 20, DT);         // DateTime
  entry(IFD0, 3, 0x8769, 4, 1, EXIF_IFD);    // ExifIFDポインタ
  entry(IFD0, 4, 0x8825, 4, 1, GPS_IFD);     // GPSポインタ
  w32(IFD0 + 2 + 5 * 12, 0);

  w16(EXIF_IFD, 1);
  entry(EXIF_IFD, 0, 0x9003, 2, 20, DTO);    // DateTimeOriginal
  w32(EXIF_IFD + 2 + 12, 0);

  w16(GPS_IFD, 5);
  const ver = GPS_IFD + 2 + 0 * 12 + 8;
  w16(GPS_IFD + 2, 0x0000); w16(GPS_IFD + 4, 1); w32(GPS_IFD + 6, 4);
  buf[ver] = 2; buf[ver + 1] = 3; buf[ver + 2] = 0; buf[ver + 3] = 0; // GPSVersionID
  entry(GPS_IFD, 1, 0x0001, 2, 2, 0); buf[GPS_IFD + 2 + 1 * 12 + 8] = 0x4e; // LatRef 'N'
  entry(GPS_IFD, 2, 0x0002, 5, 3, LAT);      // Latitude
  entry(GPS_IFD, 3, 0x0003, 2, 2, 0); buf[GPS_IFD + 2 + 3 * 12 + 8] = 0x45; // LngRef 'E'
  entry(GPS_IFD, 4, 0x0004, 5, 3, LNG);      // Longitude
  w32(GPS_IFD + 2 + 5 * 12, 0);

  ascii(MAKE, 'TestCam\0');
  ascii(MODEL, 'TestModel X\0');
  ascii(DT, '2023:12:31 23:59:59\0');
  ascii(DTO, '2024:01:02 03:04:05\0');
  rational(LAT, 35, 1); rational(LAT + 8, 39, 1); rational(LAT + 16, 1800, 100);
  rational(LNG, 139, 1); rational(LNG + 8, 44, 1); rational(LNG + 16, 2700, 100);
  return buf;
}

function segment(marker, data) {
  const len = data.length + 2;
  const out = new Uint8Array(2 + len);
  out[0] = 0xff; out[1] = marker;
  out[2] = (len >> 8) & 0xff; out[3] = len & 0xff;
  out.set(data, 4);
  return out;
}

function concat(parts) {
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const ENTROPY = new Uint8Array([0x00, 0x11, 0x22, 0xff, 0x00, 0x33, 0x44]);

function buildJpeg(tiff) {
  const app0 = segment(0xe0, new Uint8Array([0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0])); // JFIF
  const parts = [new Uint8Array([0xff, 0xd8]), app0];
  if (tiff) {
    const exifData = concat([new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]), tiff]); // 'Exif\0\0'
    parts.push(segment(0xe1, exifData));
  }
  const dqt = new Uint8Array(65); dqt[0] = 0; dqt.fill(0x10, 1);
  parts.push(segment(0xdb, dqt));
  parts.push(segment(0xc0, new Uint8Array([8, 0, 1, 0, 1, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]))); // SOF0
  parts.push(segment(0xda, new Uint8Array([3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]))); // SOSヘッダ
  parts.push(ENTROPY);
  parts.push(new Uint8Array([0xff, 0xd9]));
  return concat(parts);
}

const JPEG_WITH_EXIF = buildJpeg(buildTiff());
const JPEG_NO_EXIF = buildJpeg(null);

// ---- テスト ----

test('JPEG判定と形式判定', () => {
  assert.strictEqual(core.isJpeg(JPEG_WITH_EXIF), true);
  assert.strictEqual(core.detectFormat(JPEG_WITH_EXIF), 'jpeg');
  assert.strictEqual(core.detectFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), 'png');
  assert.strictEqual(core.detectFormat(new Uint8Array([0x47, 0x49, 0x46, 0x38])), 'gif');
  assert.strictEqual(core.detectFormat(new Uint8Array([1, 2, 3, 4])), 'unknown');
  assert.strictEqual(core.isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false);
});

test('セグメントを解析できる', () => {
  const segs = core.listSegments(JPEG_WITH_EXIF);
  const names = segs.map((s) => s.name);
  assert.deepStrictEqual(names, ['APP0', 'APP1', 'DQT', 'SOF', 'SOS']);
  const app1 = segs[1];
  assert.strictEqual(core.isExifSegment(JPEG_WITH_EXIF, app1), true);
  assert.strictEqual(core.isXmpSegment(JPEG_WITH_EXIF, app1), false);
});

test('EXIFの内容（GPS・日時・機種）を読み取れる', () => {
  const info = core.parseExif(JPEG_WITH_EXIF);
  assert.strictEqual(info.hasExif, true);
  assert.strictEqual(info.hasGps, true);
  assert.strictEqual(info.make, 'TestCam');
  assert.strictEqual(info.model, 'TestModel X');
  assert.strictEqual(info.dateTime, '2024:01:02 03:04:05'); // DateTimeOriginal優先
  assert.ok(Math.abs(info.latitude - (35 + 39 / 60 + 18 / 3600)) < 1e-9);
  assert.ok(Math.abs(info.longitude - (139 + 44 / 60 + 27 / 3600)) < 1e-9);
});

test('GPSポインタが無ければGPSなしと判定する', () => {
  const tiff = buildTiff();
  const gpsEntryValueOff = 8 + 2 + 4 * 12 + 8; // IFD0の5番目のエントリの値
  tiff[gpsEntryValueOff] = 0; tiff[gpsEntryValueOff + 1] = 0;
  tiff[gpsEntryValueOff + 2] = 0; tiff[gpsEntryValueOff + 3] = 0;
  const info = core.parseExif(buildJpeg(tiff));
  assert.strictEqual(info.hasExif, true);
  assert.strictEqual(info.hasGps, false);
  assert.strictEqual(info.latitude, null);
});

test('EXIF削除でAPP1が消え、画像データ本体はそのまま残る', () => {
  const result = core.stripExif(JPEG_WITH_EXIF);
  const out = result.bytes;
  assert.strictEqual(result.removedExif, true);
  assert.strictEqual(result.removedApp1, 1);
  assert.ok(result.removedBytes > 0);
  // 構造：SOI〜EOIが保たれる
  assert.strictEqual(out[0], 0xff); assert.strictEqual(out[1], 0xd8);
  assert.strictEqual(out[out.length - 2], 0xff); assert.strictEqual(out[out.length - 1], 0xd9);
  // 'Exif' のバイト列が残っていない
  const text = Buffer.from(out).toString('latin1');
  assert.strictEqual(text.includes('Exif'), false);
  assert.strictEqual(text.includes('TestCam'), false);
  // APP0（JFIF）は残る
  const segs = core.listSegments(out);
  assert.deepStrictEqual(segs.map((s) => s.name), ['APP0', 'DQT', 'SOF', 'SOS']);
  // SOS以降（エントロピー含む）がバイト単位で同一
  const sosIn = core.listSegments(JPEG_WITH_EXIF).find((s) => s.name === 'SOS');
  const sosOut = segs.find((s) => s.name === 'SOS');
  assert.deepStrictEqual(
    out.subarray(sosOut.offset),
    JPEG_WITH_EXIF.subarray(sosIn.offset)
  );
  assert.ok(Buffer.from(out).includes(Buffer.from(ENTROPY)));
  // 削除後はEXIFなしと判定される
  assert.strictEqual(core.parseExif(out).hasExif, false);
});

test('EXIFのないJPEGはバイト単位で同一のまま', () => {
  const result = core.stripExif(JPEG_NO_EXIF);
  assert.strictEqual(result.removedApp1, 0);
  assert.deepStrictEqual(result.bytes, JPEG_NO_EXIF);
  assert.strictEqual(core.parseExif(JPEG_NO_EXIF).hasExif, false);
});

test('XMPのAPP1も取り除く', () => {
  const xmpText = 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta></x:xmpmeta>';
  const xmpData = new Uint8Array([...xmpText].map((c) => c.charCodeAt(0)));
  const jpeg = concat([
    new Uint8Array([0xff, 0xd8]),
    segment(0xe1, xmpData),
    segment(0xda, new Uint8Array([1, 1, 0x00, 0, 63, 0])),
    ENTROPY,
    new Uint8Array([0xff, 0xd9])
  ]);
  const segs = core.listSegments(jpeg);
  assert.strictEqual(core.isXmpSegment(jpeg, segs[0]), true);
  const result = core.stripExif(jpeg);
  assert.strictEqual(result.removedApp1, 1);
  assert.strictEqual(result.removedExif, false);
  assert.strictEqual(Buffer.from(result.bytes).toString('latin1').includes('xmpmeta'), false);
});

test('壊れたEXIFでも例外にならない', () => {
  const broken = concat([
    new Uint8Array([0xff, 0xd8]),
    segment(0xe1, new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x49, 0x49, 0x2a, 0x00, 0xff, 0xff, 0xff, 0xff])),
    segment(0xda, new Uint8Array([1, 1, 0x00, 0, 63, 0])),
    new Uint8Array([0xff, 0xd9])
  ]);
  const info = core.parseExif(broken);
  assert.strictEqual(info.hasExif, true);
  assert.strictEqual(info.hasGps, false);
  const result = core.stripExif(broken);
  assert.strictEqual(result.removedExif, true);
});

test('analyzeが対象外形式を返す', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const a = core.analyze(png);
  assert.strictEqual(a.isJpeg, false);
  assert.strictEqual(a.format, 'png');
  const j = core.analyze(JPEG_WITH_EXIF);
  assert.strictEqual(j.isJpeg, true);
  assert.strictEqual(j.hasApp1, true);
  assert.strictEqual(j.exif.hasGps, true);
});

test('保存ファイル名を作る', () => {
  assert.strictEqual(core.outputName('IMG_0001.jpg'), 'IMG_0001_EXIF削除済み.jpg');
  assert.strictEqual(core.outputName('photo.JPEG'), 'photo_EXIF削除済み.jpeg');
  assert.strictEqual(core.outputName('photo'), 'photo_EXIF削除済み.jpg');
});
