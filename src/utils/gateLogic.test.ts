import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAndroidIntentUrl,
  createSeedKeys,
  DEFAULT_GATE_CONFIG,
  deriveAppNameFromFile,
  generateFormattedKey,
  getEffectiveKeyStatus,
  verifyAccessKey,
} from './gateLogic';
import {
  generateGateConfigJson,
  generateJavaGateActivity,
  generateManifestPatchGuide,
} from './codeGenerators';

test('verifyAccessKey unlocks with valid key and binds device', () => {
  const keys = createSeedKeys();
  const result = verifyAccessKey({
    keys,
    inputKey: 'demo-2026-open',
    deviceId: 'phone-xyz',
    caseSensitive: false,
    errorMessage: 'Invalid key',
  });
  assert.equal(result.valid, true);
  assert.equal(result.matchedKey?.usedCount, 1);
  assert.ok(result.matchedKey?.boundDevices.includes('phone-xyz'));
});

test('verifyAccessKey enforces case sensitivity when enabled', () => {
  const keys = createSeedKeys();
  const result = verifyAccessKey({
    keys,
    inputKey: 'demo-2026-open',
    deviceId: 'phone-xyz',
    caseSensitive: true,
    errorMessage: 'Wrong case',
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'not_found');
  assert.equal(result.message, 'Wrong case');
});

test('getEffectiveKeyStatus categorizes disabled/expired/exhausted', () => {
  const base = createSeedKeys()[0];
  assert.equal(getEffectiveKeyStatus(base), 'active');
  assert.equal(getEffectiveKeyStatus({ ...base, status: 'disabled' }), 'disabled');
  assert.equal(getEffectiveKeyStatus({ ...base, expiresAt: '2020-01-01' }), 'expired');
  assert.equal(getEffectiveKeyStatus({ ...base, maxUses: 1, usedCount: 1 }), 'exhausted');
});

test('generateFormattedKey uses prefix and produces valid segments', () => {
  const generated = generateFormattedKey('vip', 2, 4);
  assert.match(generated, /^VIP-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
});

test('deriveAppNameFromFile strips version suffix and extension', () => {
  assert.equal(deriveAppNameFromFile('my_music-player-v3.2.1.apk'), 'My Music Player');
});

test('buildAndroidIntentUrl creates real Android launcher intent URI', () => {
  const url = buildAndroidIntentUrl('com.real.app', 'com.real.app.MainActivity');
  assert.ok(url.startsWith('intent://#Intent;package=com.real.app;'));
  assert.ok(url.includes('com.real.app/com.real.app.MainActivity'));
});

test('code generators include Join Channel popup config and real package target', () => {
  const config = {
    ...DEFAULT_GATE_CONFIG,
    popupMode: 'both' as const,
    channelTitle: 'Join Our Telegram',
    channelName: '@my_real_channel',
    channelUrl: 'https://t.me/my_real_channel',
    title: 'Welcome to My Real App',
    verificationMode: 'online' as const,
  };
  const apk = {
    id: 'apk-real-1',
    fileName: 'MyRealApp.apk',
    appName: 'My Real App',
    packageName: 'com.real.app',
    versionName: '1.2.0',
    sizeBytes: 123456,
    sha256: 'abc123',
    entryCount: 40,
    dexCount: 1,
    hasManifest: true,
    hasResources: true,
    abis: ['arm64-v8a'],
    activities: ['com.real.app.MainActivity'],
    permissions: ['android.permission.INTERNET'],
    iconDataUrl: null,
    uploadedAt: '2026-12-30T08:00:00.000Z',
    hasUploadedBinary: true,
    downloadUrl: '/api/apk/download',
    manifestNotes: [],
  };

  const java = generateJavaGateActivity(apk, config, ['hash1'], 'https://gate.example.com');
  assert.ok(java.includes('Join Our Telegram'));
  assert.ok(java.includes('https://t.me/my_real_channel'));
  assert.ok(java.includes('Welcome to My Real App'));
  assert.ok(java.includes('com.real.app.gate'));

  const manifest = generateManifestPatchGuide(apk, config);
  assert.ok(manifest.includes('android.permission.INTERNET'));
  assert.ok(manifest.includes('com.real.app.gate.GateActivity'));

  const json = JSON.parse(generateGateConfigJson(apk, config, ['hash1'], 'https://gate.example.com'));
  assert.equal(json.popupMode, 'both');
  assert.equal(json.channelPopup.enabled, true);
  assert.equal(json.channelPopup.channelUrl, 'https://t.me/my_real_channel');
  assert.equal(json.keyPopup.title, 'Welcome to My Real App');
});
