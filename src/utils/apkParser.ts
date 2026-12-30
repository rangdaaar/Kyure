import JSZip from 'jszip';
import type { ApkMetadata } from '../types';
import { deriveAppNameFromFile, makeSafeId, sha256Hex } from './gateLogic';

/**
 * Extracts readable strings from a binary AndroidManifest.xml (AXML) buffer.
 * Supports UTF-16LE and UTF-8 string pool formats commonly emitted by aapt/aapt2.
 */
export function extractStringsFromAxml(buffer: Uint8Array): string[] {
  const results = new Set<string>();
  if (buffer.byteLength < 12) return [];

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

  // Android binary XML magic is 0x0003 (little-endian)
  const chunkType = view.getUint16(0, true);
  if (chunkType === 0x0003 && buffer.byteLength >= 36) {
    const stringPoolType = view.getUint16(8, true);
    if (stringPoolType === 0x0001) {
      const poolHeaderSize = view.getUint16(10, true);
      const stringCount = view.getUint32(16, true);
      const flags = view.getUint32(24, true);
      const stringsStart = 8 + view.getUint32(28, true);
      const isUtf8 = (flags & (1 << 8)) !== 0;

      const offsetsStart = 8 + poolHeaderSize;
      const safeCount = Math.min(stringCount, 3000);

      for (let i = 0; i < safeCount; i++) {
        const offsetPos = offsetsStart + i * 4;
        if (offsetPos + 4 > buffer.byteLength) break;
        const strOffset = stringsStart + view.getUint32(offsetPos, true);
        if (strOffset >= buffer.byteLength) continue;

        if (isUtf8) {
          let cursor = strOffset;
          if (cursor < buffer.byteLength) {
            cursor += (buffer[cursor] & 0x80) !== 0 ? 2 : 1;
          }
          if (cursor >= buffer.byteLength) continue;
          let byteLen = buffer[cursor++];
          if ((byteLen & 0x80) !== 0 && cursor < buffer.byteLength) {
            byteLen = ((byteLen & 0x7f) << 8) | buffer[cursor++];
          }
          if (byteLen > 0 && cursor + byteLen <= buffer.byteLength) {
            const decoded = new TextDecoder('utf-8').decode(buffer.subarray(cursor, cursor + byteLen));
            if (decoded.trim()) results.add(decoded.trim());
          }
        } else {
          if (strOffset + 2 > buffer.byteLength) continue;
          let charLen = view.getUint16(strOffset, true);
          let cursor = strOffset + 2;
          if ((charLen & 0x8000) !== 0 && cursor + 2 <= buffer.byteLength) {
            charLen = ((charLen & 0x7fff) << 16) | view.getUint16(cursor, true);
            cursor += 2;
          }
          const byteLen = charLen * 2;
          if (byteLen > 0 && cursor + byteLen <= buffer.byteLength) {
            const decoded = new TextDecoder('utf-16le').decode(buffer.subarray(cursor, cursor + byteLen));
            if (decoded.trim()) results.add(decoded.trim());
          }
        }
      }
    }
  }

  // Fallback for plain XML manifests
  if (results.size === 0) {
    const asText = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    const pkgMatch = asText.match(/package\s*=\s*["']([a-zA-Z0-9._]+)["']/);
    const verMatch = asText.match(/versionName\s*=\s*["']([^"']+)["']/);
    const labelMatch = asText.match(/android:label\s*=\s*["']([^"']+)["']/);
    if (pkgMatch?.[1]) results.add(`__pkg__:${pkgMatch[1]}`);
    if (verMatch?.[1]) results.add(`__ver__:${verMatch[1]}`);
    if (labelMatch?.[1]) results.add(`__label__:${labelMatch[1]}`);

    const actRegex = /<activity[^>]*android:name\s*=\s*["']([^"']+)["']/g;
    let actMatch: RegExpExecArray | null;
    while ((actMatch = actRegex.exec(asText)) !== null) {
      if (actMatch[1]) results.add(`__act__:${actMatch[1]}`);
    }

    const permRegex = /uses-permission[^>]*android:name\s*=\s*["']([^"']+)["']/g;
    let permMatch: RegExpExecArray | null;
    while ((permMatch = permRegex.exec(asText)) !== null) {
      if (permMatch[1]) results.add(`__perm__:${permMatch[1]}`);
    }
  }

  return Array.from(results);
}

export function guessManifestMetadata(strings: string[], fallbackName: string): {
  packageName: string;
  versionName: string;
  appName: string;
  launcherHint: string | null;
  activities: string[];
  permissions: string[];
} {
  let packageName = '';
  let versionName = '';
  let appName = '';
  const activities = new Set<string>();
  const permissions = new Set<string>();

  for (const s of strings) {
    if (s.startsWith('__pkg__:')) packageName = s.slice(8);
    else if (s.startsWith('__ver__:')) versionName = s.slice(8);
    else if (s.startsWith('__label__:')) appName = s.slice(10);
    else if (s.startsWith('__act__:')) activities.add(s.slice(8));
    else if (s.startsWith('__perm__:')) permissions.add(s.slice(9));
  }

  if (!packageName) {
    const pkgCandidate = strings.find(
      (s) =>
        /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){2,}$/.test(s) &&
        !s.startsWith('android.') &&
        !s.startsWith('androidx.') &&
        !s.startsWith('com.android.') &&
        !s.startsWith('com.google.') &&
        !s.startsWith('http'),
    );
    packageName = pkgCandidate ?? `com.app.${fallbackName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'custom'}`;
  }

  if (!versionName) {
    const verCandidate = strings.find((s) => /^\d+\.\d+(\.\d+)?(-[a-zA-Z0-9]+)?$/.test(s));
    versionName = verCandidate ?? '1.0.0';
  }

  for (const s of strings) {
    if (s.startsWith('__')) continue;
    if (/^android\.permission\.[A-Z0-9_]+$/.test(s)) {
      permissions.add(s);
    } else if (
      /(Activity|Screen|Entry)$/.test(s) &&
      (s.includes('.') || /^[A-Z][a-zA-Z0-9]+Activity$/.test(s)) &&
      !s.startsWith('android.') &&
      !s.startsWith('androidx.') &&
      !s.startsWith('com.google.android.gms.')
    ) {
      const resolved = s.startsWith('.') ? `${packageName}${s}` : s;
      activities.add(resolved);
    }
  }

  const activityList = Array.from(activities).slice(0, 40);
  const launcherHint =
    activityList.find((a) => /(MainActivity|SplashActivity|LauncherActivity|HomeActivity)$/i.test(a)) ||
    activityList[0] ||
    null;

  return {
    packageName,
    versionName,
    appName: appName || fallbackName,
    launcherHint,
    activities: activityList,
    permissions: Array.from(permissions).sort().slice(0, 40),
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function parseApkBuffer(
  buffer: ArrayBuffer,
  fileName: string,
): Promise<{ metadata: ApkMetadata; launcherActivity: string }> {
  const sha256 = await sha256Hex(buffer);
  const derivedName = deriveAppNameFromFile(fileName);
  const notes: string[] = [];

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('This file is not a valid APK/ZIP archive. Please upload a real .apk file.');
  }

  const fileEntries = Object.values(zip.files).filter((entry) => !entry.dir);
  const entryNames = fileEntries.map((entry) => entry.name);

  const hasManifest = entryNames.includes('AndroidManifest.xml');
  const hasResources = entryNames.includes('resources.arsc');
  const dexFiles = entryNames.filter((name) => /^classes\d*\.dex$/i.test(name));
  const abiSet = new Set<string>();
  for (const name of entryNames) {
    const match = name.match(/^lib\/([^/]+)\//);
    if (match?.[1]) abiSet.add(match[1]);
  }

  if (!hasManifest) {
    notes.push('AndroidManifest.xml was not found at archive root.');
  }
  if (dexFiles.length === 0) {
    notes.push('No classes.dex bytecode files detected.');
  } else {
    notes.push(`Detected ${dexFiles.length} DEX bytecode file${dexFiles.length > 1 ? 's' : ''}.`);
  }

  let guessed = {
    packageName: `com.app.${derivedName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'custom'}`,
    versionName: '1.0.0',
    appName: derivedName,
    launcherHint: null as string | null,
    activities: [] as string[],
    permissions: [] as string[],
  };

  if (hasManifest) {
    const manifestEntry = zip.file('AndroidManifest.xml');
    if (manifestEntry) {
      const manifestBytes = await manifestEntry.async('uint8array');
      const strings = extractStringsFromAxml(manifestBytes);
      guessed = guessManifestMetadata(strings, derivedName);
      notes.push(`Manifest parsed (${strings.length} readable tokens, ${guessed.activities.length} activities).`);
    }
  }

  // Extract highest-resolution PNG/WebP app icon inside res/
  let iconDataUrl: string | null = null;
  const iconCandidates = entryNames
    .filter(
      (name) =>
        /^res\/(mipmap|drawable).*\.(png|webp)$/i.test(name) &&
        /(ic_launcher|app_icon|icon)\.(png|webp)$/i.test(name) &&
        !name.includes('round') &&
        !name.includes('background'),
    )
    .sort((a, b) => {
      const rank = (path: string) => {
        if (path.includes('xxxhdpi')) return 5;
        if (path.includes('xxhdpi')) return 4;
        if (path.includes('xhdpi')) return 3;
        if (path.includes('hdpi')) return 2;
        if (path.includes('mdpi')) return 1;
        return 0;
      };
      return rank(b) - rank(a);
    });

  if (iconCandidates.length > 0) {
    const iconFile = zip.file(iconCandidates[0]);
    if (iconFile) {
      const iconBytes = await iconFile.async('uint8array');
      const mime = iconCandidates[0].toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png';
      iconDataUrl = `data:${mime};base64,${bytesToBase64(iconBytes)}`;
      notes.push(`Extracted icon from ${iconCandidates[0]}.`);
    }
  }

  const launcherActivity = guessed.launcherHint || `${guessed.packageName}.MainActivity`;
  const finalActivities = guessed.activities.includes(launcherActivity)
    ? guessed.activities
    : [launcherActivity, ...guessed.activities];

  return {
    metadata: {
      id: makeSafeId('apk'),
      fileName,
      appName: guessed.appName,
      packageName: guessed.packageName,
      versionName: guessed.versionName,
      sizeBytes: buffer.byteLength,
      sha256,
      entryCount: fileEntries.length,
      dexCount: dexFiles.length,
      hasManifest,
      hasResources,
      abis: Array.from(abiSet).sort(),
      activities: finalActivities,
      permissions: guessed.permissions,
      iconDataUrl,
      uploadedAt: new Date().toISOString(),
      hasUploadedBinary: true,
      downloadUrl: '/api/apk/download',
      manifestNotes: notes,
    },
    launcherActivity,
  };
}

/**
 * Helper used in unit tests to construct a valid APK/ZIP archive in memory.
 */
export async function buildSampleApkArchive(
  appName = 'Pulse Notes',
  packageName = 'com.pulse.notes',
  versionName = '1.8.2',
): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'AndroidManifest.xml',
    `<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${packageName}" android:versionName="${versionName}">\n  <uses-permission android:name="android.permission.INTERNET" />\n  <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n  <application android:label="${appName}">\n    <activity android:name="${packageName}.MainActivity" android:exported="true" />\n    <activity android:name="${packageName}.SettingsActivity" android:exported="false" />\n  </application>\n</manifest>`,
  );
  zip.file('classes.dex', new Uint8Array([0x64, 0x65, 0x78, 0x0a, 0x30, 0x33, 0x39, 0x00]));
  zip.file('resources.arsc', new Uint8Array([0x02, 0x00, 0x0c, 0x00]));
  zip.file('lib/arm64-v8a/libnative.so', new Uint8Array([0x7f, 0x45, 0x4c, 0x46]));
  zip.file('lib/armeabi-v7a/libnative.so', new Uint8Array([0x7f, 0x45, 0x4c, 0x46]));
  return zip.generateAsync({ type: 'uint8array' });
}
