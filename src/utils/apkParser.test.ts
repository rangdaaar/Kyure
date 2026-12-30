import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleApkArchive, extractStringsFromAxml, parseApkBuffer } from './apkParser';

test('parseApkBuffer extracts real package, activities, permissions, and DEX info', async () => {
  const archive = await buildSampleApkArchive('Pulse Notes', 'com.pulse.notes', '1.8.2');
  const ab = archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) as ArrayBuffer;

  const { metadata, launcherActivity } = await parseApkBuffer(ab, 'PulseNotes-v1.8.2.apk');
  assert.equal(metadata.packageName, 'com.pulse.notes');
  assert.equal(metadata.versionName, '1.8.2');
  assert.equal(metadata.appName, 'Pulse Notes');
  assert.equal(metadata.hasManifest, true);
  assert.equal(metadata.hasResources, true);
  assert.equal(metadata.dexCount, 1);
  assert.deepEqual(metadata.abis, ['arm64-v8a', 'armeabi-v7a']);
  assert.ok(metadata.activities.includes('com.pulse.notes.MainActivity'));
  assert.ok(metadata.activities.includes('com.pulse.notes.SettingsActivity'));
  assert.ok(metadata.permissions.includes('android.permission.INTERNET'));
  assert.ok(metadata.permissions.includes('android.permission.POST_NOTIFICATIONS'));
  assert.equal(launcherActivity, 'com.pulse.notes.MainActivity');
});

test('parseApkBuffer rejects non-ZIP garbage files cleanly', async () => {
  const junk = new TextEncoder().encode('not an apk file at all').buffer;
  await assert.rejects(() => parseApkBuffer(junk, 'broken.apk'), /not a valid APK\/ZIP/i);
});

test('extractStringsFromAxml extracts plain XML manifest attributes', () => {
  const xml = new TextEncoder().encode(
    '<manifest package="com.demo.reader" android:versionName="3.0"><uses-permission android:name="android.permission.INTERNET"/><application android:label="Demo Reader"><activity android:name="com.demo.reader.MainActivity"/></application></manifest>',
  );
  const tokens = extractStringsFromAxml(xml);
  assert.ok(tokens.includes('__pkg__:com.demo.reader'));
  assert.ok(tokens.includes('__ver__:3.0'));
  assert.ok(tokens.includes('__label__:Demo Reader'));
  assert.ok(tokens.includes('__act__:com.demo.reader.MainActivity'));
  assert.ok(tokens.includes('__perm__:android.permission.INTERNET'));
});
