const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const i18n = require('../i18n.js');
const core = require('../core.js');

const root = path.join(__dirname, '..');

test('全言語の辞書キーが一致し、空の文言がない', () => {
  const codes = i18n.LANGUAGES.map((l) => l.code);
  assert.deepStrictEqual(Object.keys(i18n.MESSAGES).sort(), [...codes].sort());
  const base = Object.keys(i18n.MESSAGES[i18n.FALLBACK]).sort();
  for (const code of codes) {
    assert.deepStrictEqual(Object.keys(i18n.MESSAGES[code]).sort(), base, code);
    for (const [key, value] of Object.entries(i18n.MESSAGES[code])) {
      assert.strictEqual(typeof value, 'string', `${code}.${key}`);
      assert.ok(value.trim().length > 0, `${code}.${key}`);
    }
  }
});

test('置換用の名前（{count}など）が全言語でそろう', () => {
  const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(i18n.MESSAGES[i18n.FALLBACK])) {
    const base = placeholders(i18n.MESSAGES[i18n.FALLBACK][key]);
    for (const lang of i18n.LANGUAGES) {
      assert.deepStrictEqual(placeholders(i18n.MESSAGES[lang.code][key]), base, `${lang.code}.${key}`);
    }
  }
});

test('初期言語は日本語なら日本語、それ以外は英語', () => {
  assert.strictEqual(i18n.detect('ja-JP'), 'ja');
  assert.strictEqual(i18n.detect('ja'), 'ja');
  assert.strictEqual(i18n.detect('en-US'), 'en');
  assert.strictEqual(i18n.detect('en-GB'), 'en');
  assert.strictEqual(i18n.detect('fr-FR'), 'en');
  assert.strictEqual(i18n.detect('ko-KR'), 'en'); // 候補。辞書を入れるまでは英語
  assert.strictEqual(i18n.detect('es-ES'), 'en');
  assert.strictEqual(i18n.detect('zh-CN'), 'en');
  assert.strictEqual(i18n.detect(''), 'en');
  assert.strictEqual(i18n.detect(undefined), 'en');
});

test('既存の日本語文言を変えていない', () => {
  assert.strictEqual(i18n.t('ja', 'appTitle'), '写真の位置情報・EXIF一括削除');
  assert.strictEqual(i18n.t('ja', 'saveAll'), 'EXIFを削除してすべて保存');
  assert.strictEqual(i18n.t('ja', 'clear'), '一覧をクリア');
  assert.strictEqual(i18n.t('ja', 'gpsPresent'), '位置情報（GPS）あり');
  assert.strictEqual(i18n.t('ja', 'summary', { total: 3, ok: 2, gps: 1 }),
    '全3件（処理可能 2件、位置情報あり 1件）');
  assert.strictEqual(i18n.t('ja', 'saveDone', { count: 2 }),
    '2件の保存を行いました。元のファイルは変更されていません。');
  assert.strictEqual(i18n.t('ja', 'footer', { suffix: i18n.t('ja', 'outputSuffix') }),
    '元のファイルは変更されません。結果は「_EXIF削除済み」という名前の別ファイルで保存されます。対応形式はJPEGのみです。');
});

test('英語の文言にアップロードしないことと限界が書いてある', () => {
  assert.match(i18n.t('en', 'subtitle'), /not uploaded/);
  assert.match(i18n.t('en', 'subtitle'), /only on this PC/);
  assert.match(i18n.t('en', 'limits'), /may remain/);
  assert.match(i18n.t('en', 'limits'), /does not guarantee/);
  assert.strictEqual(i18n.t('en', 'summary', { total: 3, ok: 2, gps: 1 }),
    '3 file(s) (2 ready, 1 with location data)');
});

test('保存ファイル名は言語ごとの接尾辞で、元の名前とは違う', () => {
  assert.strictEqual(core.outputName('IMG_0001.jpg'), 'IMG_0001_EXIF削除済み.jpg');
  assert.strictEqual(core.outputName('IMG_0001.jpg', i18n.t('ja', 'outputSuffix')), 'IMG_0001_EXIF削除済み.jpg');
  assert.strictEqual(core.outputName('IMG_0001.jpg', i18n.t('en', 'outputSuffix')), 'IMG_0001_EXIF-removed.jpg');
  assert.strictEqual(core.outputName('photo.JPEG', i18n.t('en', 'outputSuffix')), 'photo_EXIF-removed.jpeg');
  for (const lang of i18n.LANGUAGES) {
    assert.notStrictEqual(core.outputName('IMG_0001.jpg', i18n.t(lang.code, 'outputSuffix')), 'IMG_0001.jpg');
  }
});

test('画面が辞書を使い、切替メニューを LANGUAGES から組み立てる', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<script src="i18n\.js"><\/script>/);
  assert.match(html, /i18n\.LANGUAGES\.forEach/);
  assert.match(html, /i18n\.detect\(navigator\.language\)/);
  // 動的な文言を画面へ直接書いていない（初期表示の静的な日本語だけが残る）
  const script = html.slice(html.lastIndexOf('<script>'));
  for (const text of ['位置情報（GPS）あり', 'EXIFを削除して保存', '空のファイルです', '保存できませんでした']) {
    assert.ok(!script.includes(text), text);
  }
});

test('manifest は en-US が既定で ja-JP が次、Identity と Publisher は不変', () => {
  const xml = fs.readFileSync(path.join(root, 'packaging/AppxManifest.xml'), 'utf8');
  assert.match(xml, /Name="mokuo\.EXIF"/);
  assert.match(xml, /Publisher="CN=324284C2-30A1-4B26-92B6-C3C87E0E1096"/);
  assert.match(xml, /<PublisherDisplayName>mokuo<\/PublisherDisplayName>/);
  const languages = [...xml.matchAll(/<Resource Language="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(languages, ['en-US', 'ja-JP']);
  assert.match(xml, /Version="0\.2\.0\.0"/);
  for (const ref of ['PackageDisplayName', 'ApplicationDisplayName', 'ApplicationDescription']) {
    assert.ok(xml.includes(`ms-resource:Resources/${ref}`), ref);
  }
});

test('resw のキーが言語間でそろい、日本語名は公開中の名前のまま', () => {
  const read = (lang) => {
    const xml = fs.readFileSync(path.join(root, `packaging/Strings/${lang}/resources.resw`), 'utf8');
    return Object.fromEntries([...xml.matchAll(/<data name="([^"]+)">\s*<value>([^<]*)<\/value>/g)]
      .map((m) => [m[1], m[2].replace(/&amp;/g, '&')]));
  };
  const en = read('en-US');
  const ja = read('ja-JP');
  assert.deepStrictEqual(Object.keys(ja).sort(), Object.keys(en).sort());
  assert.strictEqual(ja.PackageDisplayName, '写真の位置情報・EXIF一括削除');
  assert.strictEqual(ja.ApplicationDisplayName, '写真の位置情報・EXIF一括削除');
  assert.strictEqual(en.PackageDisplayName, i18n.t('en', 'appTitle'));
  assert.strictEqual(en.ApplicationDisplayName, i18n.t('en', 'appTitle'));
  assert.ok(!('PublisherDisplayName' in en)); // 発行者表示名は manifest の正式値のまま
});
