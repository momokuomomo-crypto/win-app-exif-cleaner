// 画面文言の辞書と言語切替（ブラウザ / Node 共通）
//
// 言語を足すときは、このファイルの2か所だけを触る:
//   1. LANGUAGES に { code, label, bcp47, match } を1件足す
//   2. MESSAGES に同じ code の辞書を、既存言語とまったく同じキーで足す
// 画面側（index.html）は LANGUAGES から切替メニューを組み立てるので触らない。
// test/i18n.test.js が全言語のキー一致を検査する。
//
// 候補（2026-12-15時点。翻訳はまだ入れていない）:
//   - 韓国語: code 'ko-KR', label '한국어', bcp47 'ko-KR', match ['ko']
//   - スペイン語: code 'es', label 'Español', bcp47 'es', match ['es']
//   - 中国語（簡体字）: code 'zh-Hans', label '简体中文', bcp47 'zh-Hans',
//     match ['zh-hans', 'zh-cn', 'zh-sg']（繁体字 zh-Hant / zh-tw を拾わない）
// あわせて packaging/AppxManifest.xml の Resources、packaging/Strings/<BCP-47>/、
// packaging/pack-msix.ps1 の MakePRI /dq、Store掲載文・privacy・スクリーンショットも要る。
// 手順の全体は docs/i18n-and-store-update.md に書いてある。
(function (global) {
  'use strict';

  var FALLBACK = 'en';

  var LANGUAGES = [
    { code: 'ja', label: '日本語', bcp47: 'ja-JP', match: ['ja'] },
    { code: 'en', label: 'English', bcp47: 'en-US', match: ['en'] }
  ];

  var MESSAGES = {
    ja: {
      appTitle: '写真の位置情報・EXIF一括削除',
      subtitle: 'JPEG写真に記録された位置情報（GPS）・撮影日時・カメラ情報などのEXIFを取り除いて、別ファイルで保存します。写真そのものの見た目は変わりません。ファイル内容は外部送信せず、このPCの中だけで処理します。',
      languageLabel: '言語',
      dropAriaLabel: 'JPEGファイルを選ぶ',
      dropTitle: 'JPEGファイルをここにドラッグ＆ドロップ',
      dropHint: 'またはクリックしてファイルを選ぶ（.jpg / .jpeg、複数選択可、1ファイル50MBまで。PNGなど他の形式は対象外です）',
      saveAll: 'EXIFを削除してすべて保存',
      clear: '一覧をクリア',
      footer: '元のファイルは変更されません。結果は「{suffix}」という名前の別ファイルで保存されます。対応形式はJPEGのみです。',
      limits: '削除するのはAPP1（EXIF／XMP）です。コメント領域やメーカー独自の領域などに書かれた情報は残る場合があります。写真の向きがEXIFで指定されていた場合は、表示される向きが変わることがあります。すべての情報が消えることや、提出先の条件に合うことは保証しません。',
      tooManyFiles: '一度に扱えるのは{max}件までです。先に一覧をクリアしてください。',
      emptyFile: '空のファイルです。',
      fileTooLarge: 'ファイルが大きすぎます（上限50MB）。',
      unsupportedFormat: '{format}は対象外です。対応形式はJPEG（.jpg / .jpeg）のみです。',
      unknownFormat: '不明な形式',
      thisFormat: 'この形式',
      readError: 'ファイルを読み込めませんでした。',
      noExif: 'EXIFなし（削除する情報はありません）',
      gpsPresent: '位置情報（GPS）あり',
      gpsAbsent: '位置情報（GPS）なし',
      dateTime: '撮影日時: {value}',
      camera: '機種: {value}',
      willRemoveApp1: '保存時にAPP1（EXIF等）を削除',
      saveOne: 'EXIFを削除して保存',
      summary: '全{total}件（処理可能 {ok}件、位置情報あり {gps}件）',
      saveError: '保存できませんでした。保存先を確認してください。',
      saveDone: '{count}件の保存を行いました。元のファイルは変更されていません。',
      outputSuffix: '_EXIF削除済み'
    },
    en: {
      appTitle: 'Photo Location & EXIF Remover',
      subtitle: 'Remove EXIF data such as location (GPS), date and time, and camera details from JPEG photos, and save the result as a separate file. The photo itself looks the same. Your files are not uploaded; everything is processed only on this PC.',
      languageLabel: 'Language',
      dropAriaLabel: 'Choose JPEG files',
      dropTitle: 'Drag and drop JPEG files here',
      dropHint: 'or click to choose files (.jpg / .jpeg, multiple files allowed, up to 50 MB each. Other formats such as PNG are not supported)',
      saveAll: 'Remove EXIF and save all',
      clear: 'Clear list',
      footer: 'Your original files are not changed. Each result is saved as a separate file with "{suffix}" added to its name. JPEG files only.',
      limits: 'This app removes the APP1 section (EXIF / XMP). Information written elsewhere, such as a comment section or a maker-specific area, may remain. If the orientation of a photo was set in EXIF, it may appear rotated after removal. This app does not guarantee that all information is removed, or that the result meets the rules of wherever you send it.',
      tooManyFiles: 'You can work with up to {max} files at a time. Please clear the list first.',
      emptyFile: 'This file is empty.',
      fileTooLarge: 'This file is too large (limit: 50 MB).',
      unsupportedFormat: '{format} is not supported. This app works with JPEG files (.jpg / .jpeg) only.',
      unknownFormat: 'Unknown format',
      thisFormat: 'This format',
      readError: 'This file could not be read.',
      noExif: 'No EXIF (nothing to remove)',
      gpsPresent: 'Location (GPS) found',
      gpsAbsent: 'No location (GPS)',
      dateTime: 'Date and time: {value}',
      camera: 'Camera: {value}',
      willRemoveApp1: 'APP1 (EXIF etc.) will be removed on save',
      saveOne: 'Remove EXIF and save',
      summary: '{total} file(s) ({ok} ready, {gps} with location data)',
      saveError: 'The file could not be saved. Please check where you are saving it.',
      saveDone: 'Saved {count} file(s). Your original files have not been changed.',
      outputSuffix: '_EXIF-removed'
    }
  };

  function languageOf(code) {
    for (var i = 0; i < LANGUAGES.length; i++) {
      if (LANGUAGES[i].code === code) return LANGUAGES[i];
    }
    return null;
  }

  // Windows / ブラウザの言語（navigator.language など）から初期言語を決める。
  // 対応していない言語は英語にする。
  function detect(browserLanguage) {
    var tag = String(browserLanguage || '').toLowerCase();
    if (!tag) return FALLBACK;
    var i, j, lang;
    for (i = 0; i < LANGUAGES.length; i++) {
      lang = LANGUAGES[i];
      if (tag === lang.code.toLowerCase() || tag === lang.bcp47.toLowerCase()) return lang.code;
    }
    for (i = 0; i < LANGUAGES.length; i++) {
      lang = LANGUAGES[i];
      for (j = 0; j < lang.match.length; j++) {
        if (tag === lang.match[j] || tag.indexOf(lang.match[j] + '-') === 0) return lang.code;
      }
    }
    return FALLBACK;
  }

  function t(code, key, params) {
    var dict = MESSAGES[code] || MESSAGES[FALLBACK];
    var text = dict[key];
    if (text === undefined) text = MESSAGES[FALLBACK][key];
    if (text === undefined) return key;
    return String(text).replace(/\{(\w+)\}/g, function (whole, name) {
      return params && params[name] !== undefined ? String(params[name]) : whole;
    });
  }

  var api = {
    FALLBACK: FALLBACK,
    LANGUAGES: LANGUAGES,
    MESSAGES: MESSAGES,
    languageOf: languageOf,
    detect: detect,
    t: t
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ExifCleanerI18n = api;
})(typeof window !== 'undefined' ? window : globalThis);
