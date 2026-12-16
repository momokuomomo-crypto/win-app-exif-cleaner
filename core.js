// 写真の位置情報・EXIF一括削除 - コアロジック（ブラウザ / Node 共通）
// JPEGのセグメントを解析し、APP1セグメント（EXIF / XMP）を取り除く。
// 画像データ本体（SOS以降）はバイト単位でそのまま保持する。
(function (global) {
  'use strict';

  var MAX_FILE_BYTES = 50 * 1024 * 1024;
  var MAX_FILES = 100;

  function u16be(bytes, off) { return (bytes[off] << 8) | bytes[off + 1]; }

  function isJpeg(bytes) {
    return !!bytes && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8;
  }

  // 先頭バイト列から形式を推定する（対象外形式の案内用）
  function detectFormat(bytes) {
    if (!bytes || bytes.length < 4) return 'unknown';
    if (isJpeg(bytes)) return 'jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'gif';
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'bmp';
    if ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a) ||
        (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)) return 'tiff';
    return 'unknown';
  }

  function markerName(marker) {
    if (marker === 0xd8) return 'SOI';
    if (marker === 0xd9) return 'EOI';
    if (marker === 0xda) return 'SOS';
    if (marker >= 0xe0 && marker <= 0xef) return 'APP' + (marker - 0xe0);
    if (marker === 0xdb) return 'DQT';
    if (marker === 0xc4) return 'DHT';
    if (marker === 0xc0 || marker === 0xc2) return 'SOF';
    if (marker === 0xfe) return 'COM';
    if (marker >= 0xd0 && marker <= 0xd7) return 'RST';
    return 'OTHER';
  }

  // SOS手前までのセグメント一覧を返す。SOSは残り全体を1セグメントとして扱う。
  // 戻り値: [{ marker, name, offset, size, dataOffset, dataLength }]
  function listSegments(bytes) {
    var segments = [];
    if (!isJpeg(bytes)) return segments;
    var pos = 2; // SOIの次
    while (pos + 1 < bytes.length) {
      if (bytes[pos] !== 0xff) break;
      var marker = bytes[pos + 1];
      if (marker === 0x00 || marker === 0xff) { pos += 1; continue; } // 詰め物バイト
      if (marker === 0xda) { // SOS: ここから先（画像データ＋EOI）は一括
        segments.push({ marker: marker, name: 'SOS', offset: pos, size: bytes.length - pos, dataOffset: pos, dataLength: bytes.length - pos });
        return segments;
      }
      if (marker === 0xd9) { // EOI
        segments.push({ marker: marker, name: 'EOI', offset: pos, size: 2, dataOffset: pos, dataLength: 0 });
        return segments;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { // 長さフィールドなし
        segments.push({ marker: marker, name: markerName(marker), offset: pos, size: 2, dataOffset: pos, dataLength: 0 });
        pos += 2;
        continue;
      }
      if (pos + 3 >= bytes.length) break;
      var len = u16be(bytes, pos + 2); // 長さフィールド自身を含む
      if (len < 2 || pos + 2 + len > bytes.length) break;
      segments.push({
        marker: marker, name: markerName(marker), offset: pos, size: 2 + len,
        dataOffset: pos + 4, dataLength: len - 2
      });
      pos += 2 + len;
    }
    return segments;
  }

  function segmentStartsWith(bytes, seg, text) {
    if (seg.dataLength < text.length) return false;
    for (var i = 0; i < text.length; i++) {
      if (bytes[seg.dataOffset + i] !== text.charCodeAt(i)) return false;
    }
    return true;
  }

  function isExifSegment(bytes, seg) {
    return seg.marker === 0xe1 && segmentStartsWith(bytes, seg, 'Exif\0\0');
  }

  function isXmpSegment(bytes, seg) {
    return seg.marker === 0xe1 && segmentStartsWith(bytes, seg, 'http://ns.adobe.com/xap/1.0/\0');
  }

  // ---- TIFF（EXIF本体）の簡易パース ----

  function parseExif(bytes) {
    var info = { hasExif: false, hasGps: false, dateTime: '', make: '', model: '', latitude: null, longitude: null };
    var segments = listSegments(bytes);
    var seg = null;
    for (var i = 0; i < segments.length; i++) {
      if (isExifSegment(bytes, segments[i])) { seg = segments[i]; break; }
    }
    if (!seg) return info;
    info.hasExif = true;
    try {
      var tiff = seg.dataOffset + 6; // 'Exif\0\0' の次
      var end = seg.dataOffset + seg.dataLength;
      var little;
      if (bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49) little = true;
      else if (bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d) little = false;
      else return info;
      function u16(off) {
        if (off < tiff || off + 2 > end) throw new Error('range');
        return little ? (bytes[off] | (bytes[off + 1] << 8)) : ((bytes[off] << 8) | bytes[off + 1]);
      }
      function u32(off) {
        if (off < tiff || off + 4 > end) throw new Error('range');
        return little
          ? (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0
          : (((bytes[off] << 24) >>> 0) + (bytes[off + 1] << 16) + (bytes[off + 2] << 8) + bytes[off + 3]);
      }
      var TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
      function readIfd(ifdRel) {
        var entries = {};
        if (!ifdRel) return entries;
        var base = tiff + ifdRel;
        var count = u16(base);
        for (var n = 0; n < count; n++) {
          var e = base + 2 + n * 12;
          if (e + 12 > end) break;
          var tag = u16(e);
          var type = u16(e + 2);
          var num = u32(e + 4);
          var size = (TYPE_SIZE[type] || 1) * num;
          var valueOff = size <= 4 ? e + 8 : tiff + u32(e + 8);
          entries[tag] = { type: type, count: num, valueOff: valueOff, inlineOff: e + 8 };
        }
        return entries;
      }
      function readAscii(entry) {
        if (!entry || entry.type !== 2) return '';
        var out = '';
        for (var i = 0; i < entry.count; i++) {
          var off = entry.count <= 4 ? entry.inlineOff + i : entry.valueOff + i;
          if (off >= end) break;
          var c = bytes[off];
          if (c === 0) break;
          out += String.fromCharCode(c);
        }
        return out;
      }
      function readRational(entry, idx) {
        if (!entry || (entry.type !== 5 && entry.type !== 10)) return null;
        var off = entry.valueOff + idx * 8;
        var num = u32(off);
        var den = u32(off + 4);
        return den === 0 ? null : num / den;
      }
      function readPointer(entry) {
        if (!entry) return 0;
        return entry.type === 4 ? u32(entry.inlineOff) : (entry.type === 3 ? u16(entry.inlineOff) : 0);
      }

      var ifd0 = readIfd(u32(tiff + 4));
      info.make = readAscii(ifd0[0x010f]);
      info.model = readAscii(ifd0[0x0110]);
      info.dateTime = readAscii(ifd0[0x0132]);

      var exifIfd = readIfd(readPointer(ifd0[0x8769]));
      var dto = readAscii(exifIfd[0x9003]);
      if (dto) info.dateTime = dto;

      var gpsIfd = readIfd(readPointer(ifd0[0x8825]));
      var gpsTags = Object.keys(gpsIfd).length;
      if (gpsTags > 0) {
        // GPSVersionIDだけの場合は位置情報なしとして扱う
        var hasCoord = gpsIfd[0x0002] || gpsIfd[0x0004];
        info.hasGps = !!hasCoord;
        if (hasCoord) {
          var lat = null, lng = null;
          if (gpsIfd[0x0002]) {
            var d = readRational(gpsIfd[0x0002], 0), m = readRational(gpsIfd[0x0002], 1), s = readRational(gpsIfd[0x0002], 2);
            if (d !== null && m !== null && s !== null) lat = d + m / 60 + s / 3600;
            if (readAscii(gpsIfd[0x0001]) === 'S') lat = -lat;
          }
          if (gpsIfd[0x0004]) {
            var d2 = readRational(gpsIfd[0x0004], 0), m2 = readRational(gpsIfd[0x0004], 1), s2 = readRational(gpsIfd[0x0004], 2);
            if (d2 !== null && m2 !== null && s2 !== null) lng = d2 + m2 / 60 + s2 / 3600;
            if (readAscii(gpsIfd[0x0003]) === 'W') lng = -lng;
          }
          info.latitude = lat;
          info.longitude = lng;
        }
      }
    } catch (e) {
      // 壊れたEXIFは「あり」だけ分かればよい（削除自体はセグメント単位で行う）
    }
    return info;
  }

  // EXIF / XMP の APP1 セグメントを取り除く。
  // 戻り値: { bytes, removedApp1, removedExif, removedBytes }
  function stripExif(bytes) {
    var segments = listSegments(bytes);
    var parts = [bytes.subarray(0, 2)]; // SOI
    var removedApp1 = 0;
    var removedExif = false;
    var removedBytes = 0;
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      if (seg.marker === 0xe1) { // APP1（EXIF / XMP）は丸ごと除去
        removedApp1++;
        removedBytes += seg.size;
        if (isExifSegment(bytes, seg)) removedExif = true;
        continue;
      }
      parts.push(bytes.subarray(seg.offset, seg.offset + seg.size));
      if (seg.name === 'SOS') break; // SOSは残り全体を含む
    }
    var total = 0;
    parts.forEach(function (p) { total += p.length; });
    var out = new Uint8Array(total);
    var at = 0;
    parts.forEach(function (p) { out.set(p, at); at += p.length; });
    return { bytes: out, removedApp1: removedApp1, removedExif: removedExif, removedBytes: removedBytes };
  }

  function analyze(bytes) {
    var format = detectFormat(bytes);
    if (format !== 'jpeg') {
      return { format: format, isJpeg: false, exif: null, hasApp1: false };
    }
    var segments = listSegments(bytes);
    var hasApp1 = segments.some(function (s) { return s.marker === 0xe1; });
    return { format: 'jpeg', isJpeg: true, exif: parseExif(bytes), hasApp1: hasApp1, segments: segments };
  }

  // suffix は画面言語ごとの辞書（i18n.js の outputSuffix）から渡す。
  // 省略時はこれまでどおり日本語の名前になる。元の名前とは必ず違う名前を返す。
  function outputName(name, suffix) {
    var s = suffix || '_EXIF削除済み';
    var m = /^(.*?)(\.jpe?g)$/i.exec(name || '');
    if (m) return m[1] + s + m[2].toLowerCase();
    return (name || 'photo') + s + '.jpg';
  }

  var api = {
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    MAX_FILES: MAX_FILES,
    isJpeg: isJpeg,
    detectFormat: detectFormat,
    listSegments: listSegments,
    isExifSegment: isExifSegment,
    isXmpSegment: isXmpSegment,
    parseExif: parseExif,
    stripExif: stripExif,
    analyze: analyze,
    outputName: outputName
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ExifCleanerCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
