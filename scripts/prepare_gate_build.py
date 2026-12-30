#!/usr/bin/env python3
"""Prepare a decoded Android APK for GateAPK popup injection.

Supports two modes:
1. Default (prepare):
   - Reads .data/gateapk-store.json (config, apk metadata, access keys).
   - Parses decoded AndroidManifest.xml with xml.etree.ElementTree.
   - Detects the real MAIN/LAUNCHER activity (including cross-package
     activities like com.example.MainActivity and activity-alias targets).
   - Moves that MAIN/LAUNCHER intent-filter to <package>.gate.GateActivity.
   - Writes decoded_apk/assets/gate_config.json with SHA-256 hashed active keys.
   - Generates zero-dependency GateActivity.java (Join Channel + Welcome Key).
   - Emits build metadata to stdout and optional --github-output file.

2. --inject-dex:
   - Appends compiled classes*.dex files from --dex-dir into --apk using
     the next unused DEX slot (e.g. classes10.dex for a 9-DEX APK).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import xml.etree.ElementTree as ET

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ANDROID_ATTR = f"{{{ANDROID_NS}}}"

DEFAULT_CONFIG: Dict = {
    "popupMode": "both",
    "title": "Welcome to our app",
    "subtitle": "Enter your access key below to unlock and open this app.",
    "inputPlaceholder": "Enter access key",
    "unlockButtonText": "Unlock App",
    "errorMessage": "Invalid or expired key. Please check and try again.",
    "supportButtonText": "Get an access key",
    "supportUrl": "",
    "showSupportButton": True,
    "formatHint": "Format: XXXX-XXXX-XXXX",
    "footerNote": "Verified once before opening the app.",
    "channelTitle": "Join our channel",
    "channelSubtitle": "Join our official channel for updates before opening the app.",
    "channelName": "@your_channel",
    "channelUrl": "",
    "channelJoinButtonText": "Join Channel",
    "channelContinueText": "I Joined — Continue",
    "channelRequireTap": True,
    "channelCountdownSec": 3,
    "layout": "dialog",
    "theme": "dark",
    "accentColor": "#2563EB",
    "borderRadius": 16,
    "backdropBlur": True,
    "showAppIcon": True,
    "blockBackButton": True,
    "rememberKey": True,
    "caseSensitive": False,
    "verificationMode": "offline",
    "targetActivity": "",
    "apiBaseUrl": "",
}


def sanitize_artifact_name(raw_name: str) -> str:
    stem = Path(raw_name).stem
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-._")
    if not cleaned:
        cleaned = "app"
    return f"{cleaned}-gated"


def resolve_component_name(package_name: str, name: str) -> str:
    trimmed = (name or "").strip()
    if not trimmed:
        return ""
    if trimmed.startswith("."):
        return f"{package_name}{trimmed}"
    if "." not in trimmed:
        return f"{package_name}.{trimmed}"
    return trimmed


def register_all_namespaces(xml_path: Path) -> None:
    raw = xml_path.read_text(encoding="utf-8", errors="ignore")
    ET.register_namespace("android", ANDROID_NS)
    for match in re.finditer(r'xmlns:([A-Za-z0-9_.-]+)="([^"]+)"', raw):
        prefix, uri = match.group(1), match.group(2)
        if prefix and uri and prefix != "android":
            ET.register_namespace(prefix, uri)


def is_main_launcher_filter(intent_filter: ET.Element) -> bool:
    has_main = False
    has_launcher = False
    for action in intent_filter.findall("action"):
        if action.get(f"{ANDROID_ATTR}name") == "android.intent.action.MAIN":
            has_main = True
    for category in intent_filter.findall("category"):
        if category.get(f"{ANDROID_ATTR}name") == "android.intent.category.LAUNCHER":
            has_launcher = True
    return has_main and has_launcher


def detect_and_patch_manifest(
    manifest_path: Path,
    configured_target: str,
    verification_mode: str,
) -> Tuple[str, str, str, int]:
    """Patch AndroidManifest.xml and return (package_name, gate_class, target_activity, min_sdk)."""
    register_all_namespaces(manifest_path)
    tree = ET.parse(manifest_path)
    root = tree.getroot()

    package_name = (root.get("package") or "").strip()
    if not package_name:
        raise RuntimeError("AndroidManifest.xml is missing a package attribute.")

    min_sdk = 21
    uses_sdk = root.find("uses-sdk")
    if uses_sdk is not None:
        raw_min = uses_sdk.get(f"{ANDROID_ATTR}minSdkVersion")
        if raw_min and raw_min.isdigit():
            min_sdk = int(raw_min)

    application = root.find("application")
    if application is None:
        raise RuntimeError("AndroidManifest.xml is missing an <application> element.")

    # Ensure sideload installation works even on debug/testOnly builds.
    if application.get(f"{ANDROID_ATTR}testOnly") == "true":
        del application.attrib[f"{ANDROID_ATTR}testOnly"]

    gate_class = f"{package_name}.gate.GateActivity"

    # Make re-running idempotent by removing any previous GateActivity entry.
    for existing in list(application.findall("activity")):
        existing_name = resolve_component_name(
            package_name, existing.get(f"{ANDROID_ATTR}name", "")
        )
        if existing_name == gate_class:
            application.remove(existing)

    detected_target = ""
    launcher_filter_removed = False

    # Inspect both <activity> and <activity-alias> elements.
    for tag in ("activity", "activity-alias"):
        for elem in application.findall(tag):
            for flt in list(elem.findall("intent-filter")):
                if is_main_launcher_filter(flt):
                    raw_name = elem.get(f"{ANDROID_ATTR}name", "")
                    if tag == "activity-alias":
                        raw_target = elem.get(f"{ANDROID_ATTR}targetActivity", "")
                        candidate = resolve_component_name(
                            package_name, raw_target or raw_name
                        )
                    else:
                        candidate = resolve_component_name(package_name, raw_name)
                    if candidate and not detected_target:
                        detected_target = candidate
                    elem.remove(flt)
                    launcher_filter_removed = True

    resolved_configured = resolve_component_name(package_name, configured_target)
    if detected_target:
        target_activity = detected_target
    elif resolved_configured:
        target_activity = resolved_configured
    else:
        raise RuntimeError(
            "Could not detect a MAIN/LAUNCHER activity in AndroidManifest.xml "
            "and no targetActivity was configured."
        )

    if not launcher_filter_removed:
        print(
            f"[warn] No MAIN/LAUNCHER filter found to strip; using targetActivity={target_activity}",
            file=sys.stderr,
        )

    # Add INTERNET permission when online verification is enabled.
    if verification_mode == "online":
        has_internet = any(
            perm.get(f"{ANDROID_ATTR}name") == "android.permission.INTERNET"
            for perm in root.findall("uses-permission")
        )
        if not has_internet:
            perm_elem = ET.Element("uses-permission")
            perm_elem.set(f"{ANDROID_ATTR}name", "android.permission.INTERNET")
            root.insert(0, perm_elem)

    # Create GateActivity launcher entry.
    gate_activity = ET.SubElement(application, "activity")
    gate_activity.set(f"{ANDROID_ATTR}name", gate_class)
    gate_activity.set(f"{ANDROID_ATTR}exported", "true")
    gate_activity.set(
        f"{ANDROID_ATTR}theme", "@android:style/Theme.DeviceDefault.NoActionBar"
    )
    gate_activity.set(
        f"{ANDROID_ATTR}configChanges",
        "orientation|screenSize|keyboardHidden|smallestScreenSize|screenLayout",
    )
    gate_activity.set(
        f"{ANDROID_ATTR}windowSoftInputMode", "adjustResize|stateHidden"
    )

    intent_filter = ET.SubElement(gate_activity, "intent-filter")
    action = ET.SubElement(intent_filter, "action")
    action.set(f"{ANDROID_ATTR}name", "android.intent.action.MAIN")
    category = ET.SubElement(intent_filter, "category")
    category.set(f"{ANDROID_ATTR}name", "android.intent.category.LAUNCHER")

    if hasattr(ET, "indent"):
        ET.indent(tree, space="    ")

    tree.write(manifest_path, encoding="utf-8", xml_declaration=True)
    return package_name, gate_class, target_activity, min_sdk


def build_gate_config_payload(
    store: Dict,
    package_name: str,
    target_activity: str,
) -> Dict:
    raw_cfg = store.get("config") if isinstance(store.get("config"), dict) else store
    cfg = dict(DEFAULT_CONFIG)
    for k, v in raw_cfg.items():
        if k == "keys":
            continue
        if v is not None:
            cfg[k] = v

    case_sensitive = bool(cfg.get("caseSensitive", False))
    raw_keys = store.get("keys") or []
    key_hashes: List[str] = []
    key_expiry: Dict[str, str] = {}

    for item in raw_keys:
        if isinstance(item, str):
            raw_key = item.strip()
            exp = None
        elif isinstance(item, dict):
            if item.get("status", "active") != "active":
                continue
            raw_key = str(item.get("key") or "").strip()
            exp = item.get("expiresAt")
        else:
            continue
        if not raw_key:
            continue
        normalized = raw_key if case_sensitive else raw_key.upper()
        digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
        if digest not in key_hashes:
            key_hashes.append(digest)
        if exp:
            key_expiry[digest] = str(exp)[:10]

    apk_meta = store.get("apk") if isinstance(store.get("apk"), dict) else {}
    return {
        "packageName": package_name,
        "appName": str(apk_meta.get("appName") or ""),
        "targetActivity": target_activity,
        "popupMode": cfg.get("popupMode", "both"),
        "title": cfg.get("title", "Welcome to our app"),
        "subtitle": cfg.get("subtitle", ""),
        "inputPlaceholder": cfg.get("inputPlaceholder", "Enter access key"),
        "unlockButtonText": cfg.get("unlockButtonText", "Unlock App"),
        "errorMessage": cfg.get("errorMessage", "Invalid or expired key."),
        "supportButtonText": cfg.get("supportButtonText", "Get an access key"),
        "supportUrl": cfg.get("supportUrl", ""),
        "showSupportButton": bool(cfg.get("showSupportButton", True)),
        "formatHint": cfg.get("formatHint", ""),
        "footerNote": cfg.get("footerNote", ""),
        "channelTitle": cfg.get("channelTitle", "Join our channel"),
        "channelSubtitle": cfg.get("channelSubtitle", ""),
        "channelName": cfg.get("channelName", ""),
        "channelUrl": cfg.get("channelUrl", ""),
        "channelJoinButtonText": cfg.get("channelJoinButtonText", "Join Channel"),
        "channelContinueText": cfg.get("channelContinueText", "Continue"),
        "channelRequireTap": bool(cfg.get("channelRequireTap", True)),
        "channelCountdownSec": max(0, int(cfg.get("channelCountdownSec") or 0)),
        "layout": cfg.get("layout", "dialog"),
        "theme": cfg.get("theme", "dark"),
        "accentColor": cfg.get("accentColor", "#2563EB"),
        "borderRadius": max(0, min(32, int(cfg.get("borderRadius") or 16))),
        "backdropBlur": bool(cfg.get("backdropBlur", True)),
        "showAppIcon": bool(cfg.get("showAppIcon", True)),
        "blockBackButton": bool(cfg.get("blockBackButton", True)),
        "rememberKey": bool(cfg.get("rememberKey", True)),
        "caseSensitive": case_sensitive,
        "verificationMode": cfg.get("verificationMode", "offline"),
        "apiBaseUrl": str(cfg.get("apiBaseUrl") or "").rstrip("/"),
        "keyHashes": key_hashes,
        "keyExpiry": key_expiry,
    }


def java_string_literal(value: str) -> str:
    escaped = (
        value.replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("\r", "\\r")
        .replace("\n", "\\n")
    )
    return f'"{escaped}"'


def generate_gate_activity_java(package_name: str, target_activity: str) -> str:
    gate_pkg = f"{package_name}.gate"
    target_literal = java_string_literal(target_activity)
    return f"""package {gate_pkg};

import android.animation.ObjectAnimator;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

public class GateActivity extends Activity {{
    private static final String PREFS_NAME = "gateapk_prefs";
    private static final String PREF_UNLOCKED_HASH = "unlocked_hash";
    private static final String PREF_CHANNEL_JOINED = "channel_joined";
    private static final String FALLBACK_TARGET = {target_literal};

    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable countdownRunnable;

    private String targetActivity = FALLBACK_TARGET;
    private String popupMode = "both";
    private String titleText = "Welcome to our app";
    private String subtitleText = "Enter your access key below to unlock and open this app.";
    private String inputPlaceholder = "Enter access key";
    private String unlockButtonText = "Unlock App";
    private String errorMessage = "Invalid or expired key. Please check and try again.";
    private String supportButtonText = "Get an access key";
    private String supportUrl = "";
    private boolean showSupportButton = true;
    private String formatHint = "";
    private String footerNote = "";

    private String channelTitle = "Join our channel";
    private String channelSubtitle = "Join our official channel before opening the app.";
    private String channelName = "";
    private String channelUrl = "";
    private String channelJoinButtonText = "Join Channel";
    private String channelContinueText = "Continue";
    private boolean channelRequireTap = true;
    private int channelCountdownSec = 3;

    private String layoutMode = "dialog";
    private String themeMode = "dark";
    private int accentColor = Color.parseColor("#2563EB");
    private int cornerRadiusDp = 16;
    private boolean showAppIcon = true;
    private boolean blockBackButton = true;
    private boolean rememberKey = true;
    private boolean caseSensitive = false;
    private String verificationMode = "offline";
    private String apiBaseUrl = "";

    private final Set<String> keyHashes = new HashSet<>();
    private final Map<String, String> keyExpiry = new HashMap<>();

    private FrameLayout rootContainer;
    private boolean channelTapped = false;
    private boolean isVerifying = false;
    private int countdownRemaining = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {{
        super.onCreate(savedInstanceState);
        loadConfig();

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (rememberKey) {{
            boolean needsChannel = "channel".equals(popupMode) || "both".equals(popupMode);
            boolean needsKey = "key".equals(popupMode) || "both".equals(popupMode);
            boolean channelDone = !needsChannel || prefs.getBoolean(PREF_CHANNEL_JOINED, false);
            String savedHash = prefs.getString(PREF_UNLOCKED_HASH, null);
            boolean keyDone = !needsKey || (savedHash != null && (
                "online".equals(verificationMode) || isHashValidOffline(savedHash)
            ));
            if (channelDone && keyDone) {{
                openRealApp();
                return;
            }}
        }}

        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(getBackdropColor());
        setContentView(rootContainer);

        if ("channel".equals(popupMode) || "both".equals(popupMode)) {{
            if (rememberKey && prefs.getBoolean(PREF_CHANNEL_JOINED, false) && "both".equals(popupMode)) {{
                renderKeyStep();
            }} else {{
                renderChannelStep();
            }}
        }} else {{
            renderKeyStep();
        }}
    }}

    @Override
    protected void onDestroy() {{
        stopCountdown();
        super.onDestroy();
    }}

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {{
        if (!blockBackButton) {{
            super.onBackPressed();
        }}
    }}

    private void loadConfig() {{
        try {{
            InputStream is = getAssets().open("gate_config.json");
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int read;
            while ((read = is.read(buffer)) != -1) {{
                bos.write(buffer, 0, read);
            }}
            is.close();
            JSONObject obj = new JSONObject(new String(bos.toByteArray(), StandardCharsets.UTF_8));

            String cfgTarget = obj.optString("targetActivity", "");
            if (!TextUtils.isEmpty(cfgTarget)) {{
                targetActivity = cfgTarget;
            }}
            popupMode = obj.optString("popupMode", popupMode);
            titleText = obj.optString("title", titleText);
            subtitleText = obj.optString("subtitle", subtitleText);
            inputPlaceholder = obj.optString("inputPlaceholder", inputPlaceholder);
            unlockButtonText = obj.optString("unlockButtonText", unlockButtonText);
            errorMessage = obj.optString("errorMessage", errorMessage);
            supportButtonText = obj.optString("supportButtonText", supportButtonText);
            supportUrl = obj.optString("supportUrl", supportUrl);
            showSupportButton = obj.optBoolean("showSupportButton", showSupportButton);
            formatHint = obj.optString("formatHint", formatHint);
            footerNote = obj.optString("footerNote", footerNote);

            channelTitle = obj.optString("channelTitle", channelTitle);
            channelSubtitle = obj.optString("channelSubtitle", channelSubtitle);
            channelName = obj.optString("channelName", channelName);
            channelUrl = obj.optString("channelUrl", channelUrl);
            channelJoinButtonText = obj.optString("channelJoinButtonText", channelJoinButtonText);
            channelContinueText = obj.optString("channelContinueText", channelContinueText);
            channelRequireTap = obj.optBoolean("channelRequireTap", channelRequireTap);
            channelCountdownSec = Math.max(0, obj.optInt("channelCountdownSec", channelCountdownSec));

            layoutMode = obj.optString("layout", layoutMode);
            themeMode = obj.optString("theme", themeMode);
            String hex = obj.optString("accentColor", "#2563EB");
            try {{
                accentColor = Color.parseColor(hex);
            }} catch (Exception ignored) {{
                accentColor = Color.parseColor("#2563EB");
            }}
            cornerRadiusDp = Math.max(0, Math.min(32, obj.optInt("borderRadius", cornerRadiusDp)));
            showAppIcon = obj.optBoolean("showAppIcon", showAppIcon);
            blockBackButton = obj.optBoolean("blockBackButton", blockBackButton);
            rememberKey = obj.optBoolean("rememberKey", rememberKey);
            caseSensitive = obj.optBoolean("caseSensitive", caseSensitive);
            verificationMode = obj.optString("verificationMode", verificationMode);
            apiBaseUrl = obj.optString("apiBaseUrl", "").replaceAll("/+$", "");

            keyHashes.clear();
            JSONArray hashes = obj.optJSONArray("keyHashes");
            if (hashes != null) {{
                for (int i = 0; i < hashes.length(); i++) {{
                    String h = hashes.optString(i, "").toLowerCase(Locale.US);
                    if (!TextUtils.isEmpty(h)) {{
                        keyHashes.add(h);
                    }}
                }}
            }}

            keyExpiry.clear();
            JSONObject expObj = obj.optJSONObject("keyExpiry");
            if (expObj != null) {{
                JSONArray names = expObj.names();
                if (names != null) {{
                    for (int i = 0; i < names.length(); i++) {{
                        String k = names.optString(i, "");
                        if (!TextUtils.isEmpty(k)) {{
                            keyExpiry.put(k.toLowerCase(Locale.US), expObj.optString(k, ""));
                        }}
                    }}
                }}
            }}
        }} catch (Exception ignored) {{
        }}
    }}

    private int dp(int value) {{
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()
        ));
    }}

    private boolean isLightTheme() {{
        return "light".equals(themeMode);
    }}

    private int getBackdropColor() {{
        if (isLightTheme()) return Color.parseColor("#E2E8F0");
        if ("obsidian".equals(themeMode)) return Color.parseColor("#020617");
        return Color.parseColor("#090D16");
    }}

    private int getCardBgColor() {{
        if (isLightTheme()) return Color.parseColor("#FFFFFF");
        if ("obsidian".equals(themeMode)) return Color.parseColor("#0B0F19");
        return Color.parseColor("#111827");
    }}

    private int getCardStrokeColor() {{
        if (isLightTheme()) return Color.parseColor("#CBD5E1");
        if ("obsidian".equals(themeMode)) return Color.parseColor("#1E293B");
        return Color.parseColor("#273244");
    }}

    private int getPrimaryTextColor() {{
        return isLightTheme() ? Color.parseColor("#0F172A") : Color.parseColor("#F8FAFC");
    }}

    private int getMutedTextColor() {{
        return isLightTheme() ? Color.parseColor("#475569") : Color.parseColor("#94A3B8");
    }}

    private int getInputBgColor() {{
        return isLightTheme() ? Color.parseColor("#F8FAFC") : Color.parseColor("#0B1220");
    }}

    private GradientDrawable roundedRect(int fillColor, int strokeColor, int strokeDp, int radiusDp) {{
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(dp(radiusDp));
        if (strokeDp > 0) {{
            d.setStroke(dp(strokeDp), strokeColor);
        }}
        return d;
    }}

    private LinearLayout buildCardContainer() {{
        rootContainer.removeAllViews();

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);

        LinearLayout outer = new LinearLayout(this);
        outer.setOrientation(LinearLayout.VERTICAL);
        outer.setGravity(
            "bottom-sheet".equals(layoutMode) ? Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
                : Gravity.CENTER
        );
        if ("fullscreen".equals(layoutMode)) {{
            outer.setPadding(0, 0, 0, 0);
        }} else if ("bottom-sheet".equals(layoutMode)) {{
            outer.setPadding(dp(12), dp(24), dp(12), 0);
        }} else {{
            outer.setPadding(dp(20), dp(24), dp(20), dp(24));
        }}

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(24), dp(28), dp(24), dp(24));

        int radius = "fullscreen".equals(layoutMode) ? 0 : cornerRadiusDp;
        card.setBackground(roundedRect(getCardBgColor(), getCardStrokeColor(), 1, radius));

        LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            "fullscreen".equals(layoutMode) ? ViewGroup.LayoutParams.MATCH_PARENT
                : ViewGroup.LayoutParams.WRAP_CONTENT
        );
        outer.addView(card, cardParams);
        scroll.addView(outer, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        rootContainer.addView(scroll, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        if (showAppIcon) {{
            ImageView iconView = new ImageView(this);
            try {{
                Drawable appIcon = getPackageManager().getApplicationIcon(getApplicationInfo());
                iconView.setImageDrawable(appIcon);
            }} catch (Exception ignored) {{
            }}
            LinearLayout.LayoutParams iconParams = new LinearLayout.LayoutParams(dp(64), dp(64));
            iconParams.bottomMargin = dp(16);
            card.addView(iconView, iconParams);
        }}

        return card;
    }}

    private void addStepHeader(LinearLayout card, String heading, String sub) {{
        TextView title = new TextView(this);
        title.setText(heading);
        title.setTextColor(getPrimaryTextColor());
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        tp.bottomMargin = dp(8);
        card.addView(title, tp);

        if (!TextUtils.isEmpty(sub)) {{
            TextView subtitle = new TextView(this);
            subtitle.setText(sub);
            subtitle.setTextColor(getMutedTextColor());
            subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            subtitle.setGravity(Gravity.CENTER);
            subtitle.setLineSpacing(dp(2), 1.0f);
            LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            sp.bottomMargin = dp(18);
            card.addView(subtitle, sp);
        }}
    }}

    private void renderChannelStep() {{
        stopCountdown();
        channelTapped = false;
        countdownRemaining = 0;

        LinearLayout card = buildCardContainer();
        addStepHeader(card, channelTitle, channelSubtitle);

        if (!TextUtils.isEmpty(channelName)) {{
            TextView badge = new TextView(this);
            badge.setText(channelName);
            badge.setTextColor(accentColor);
            badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            badge.setTypeface(Typeface.DEFAULT_BOLD);
            badge.setGravity(Gravity.CENTER);
            badge.setPadding(dp(16), dp(10), dp(16), dp(10));
            badge.setBackground(roundedRect(getInputBgColor(), getCardStrokeColor(), 1, 10));
            LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            bp.bottomMargin = dp(18);
            card.addView(badge, bp);
        }}

        final Button joinBtn = new Button(this);
        joinBtn.setText(channelJoinButtonText);
        joinBtn.setAllCaps(false);
        joinBtn.setTextColor(Color.WHITE);
        joinBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        joinBtn.setTypeface(Typeface.DEFAULT_BOLD);
        joinBtn.setBackground(roundedRect(accentColor, accentColor, 0, 12));
        LinearLayout.LayoutParams jp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(48)
        );
        jp.bottomMargin = dp(12);
        card.addView(joinBtn, jp);

        final Button continueBtn = new Button(this);
        continueBtn.setAllCaps(false);
        continueBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        continueBtn.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(46)
        );
        card.addView(continueBtn, cp);

        final Runnable updateContinueState = new Runnable() {{
            @Override
            public void run() {{
                boolean ready = (!channelRequireTap || channelTapped) && countdownRemaining <= 0;
                continueBtn.setEnabled(ready);
                if (channelRequireTap && !channelTapped) {{
                    continueBtn.setText("Tap Join Channel first");
                }} else if (countdownRemaining > 0) {{
                    continueBtn.setText("Please wait " + countdownRemaining + "s...");
                }} else {{
                    continueBtn.setText(channelContinueText);
                }}
                if (ready) {{
                    continueBtn.setTextColor(getPrimaryTextColor());
                    continueBtn.setBackground(roundedRect(getInputBgColor(), accentColor, 1, 12));
                    continueBtn.setAlpha(1.0f);
                }} else {{
                    continueBtn.setTextColor(getMutedTextColor());
                    continueBtn.setBackground(roundedRect(getInputBgColor(), getCardStrokeColor(), 1, 12));
                    continueBtn.setAlpha(0.75f);
                }}
            }}
        }};

        updateContinueState.run();

        joinBtn.setOnClickListener(new View.OnClickListener() {{
            @Override
            public void onClick(View v) {{
                channelTapped = true;
                openUrlSafe(channelUrl);
                if (channelCountdownSec > 0 && countdownRunnable == null) {{
                    countdownRemaining = channelCountdownSec;
                    countdownRunnable = new Runnable() {{
                        @Override
                        public void run() {{
                            if (countdownRemaining > 0) {{
                                updateContinueState.run();
                                countdownRemaining--;
                                handler.postDelayed(this, 1000L);
                            }} else {{
                                countdownRunnable = null;
                                updateContinueState.run();
                            }}
                        }}
                    }};
                    handler.post(countdownRunnable);
                }} else {{
                    updateContinueState.run();
                }}
            }}
        }});

        continueBtn.setOnClickListener(new View.OnClickListener() {{
            @Override
            public void onClick(View v) {{
                if ((channelRequireTap && !channelTapped) || countdownRemaining > 0) {{
                    return;
                }}
                getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putBoolean(PREF_CHANNEL_JOINED, true)
                    .apply();
                if ("both".equals(popupMode)) {{
                    renderKeyStep();
                }} else {{
                    openRealApp();
                }}
            }}
        }});
    }}

    private void stopCountdown() {{
        if (countdownRunnable != null) {{
            handler.removeCallbacks(countdownRunnable);
            countdownRunnable = null;
        }}
    }}

    private void renderKeyStep() {{
        stopCountdown();
        final LinearLayout card = buildCardContainer();
        addStepHeader(card, titleText, subtitleText);

        final EditText input = new EditText(this);
        input.setHint(inputPlaceholder);
        input.setHintTextColor(getMutedTextColor());
        input.setTextColor(getPrimaryTextColor());
        input.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setPadding(dp(16), dp(12), dp(16), dp(12));
        input.setBackground(roundedRect(getInputBgColor(), getCardStrokeColor(), 1, 12));
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(48)
        );
        ip.bottomMargin = dp(8);
        card.addView(input, ip);

        if (!TextUtils.isEmpty(formatHint)) {{
            TextView hint = new TextView(this);
            hint.setText(formatHint);
            hint.setTextColor(getMutedTextColor());
            hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            hint.setGravity(Gravity.START);
            LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            hp.bottomMargin = dp(10);
            card.addView(hint, hp);
        }}

        final TextView errorView = new TextView(this);
        errorView.setTextColor(Color.parseColor("#EF4444"));
        errorView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        errorView.setGravity(Gravity.CENTER);
        errorView.setVisibility(View.GONE);
        LinearLayout.LayoutParams ep = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        ep.bottomMargin = dp(12);
        card.addView(errorView, ep);

        final Button unlockBtn = new Button(this);
        unlockBtn.setText(unlockButtonText);
        unlockBtn.setAllCaps(false);
        unlockBtn.setTextColor(Color.WHITE);
        unlockBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        unlockBtn.setTypeface(Typeface.DEFAULT_BOLD);
        unlockBtn.setBackground(roundedRect(accentColor, accentColor, 0, 12));
        LinearLayout.LayoutParams up = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(48)
        );
        up.bottomMargin = dp(12);
        card.addView(unlockBtn, up);

        if (showSupportButton && !TextUtils.isEmpty(supportUrl)) {{
            TextView supportBtn = new TextView(this);
            supportBtn.setText(supportButtonText);
            supportBtn.setTextColor(accentColor);
            supportBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            supportBtn.setTypeface(Typeface.DEFAULT_BOLD);
            supportBtn.setGravity(Gravity.CENTER);
            supportBtn.setPadding(dp(8), dp(8), dp(8), dp(8));
            supportBtn.setOnClickListener(new View.OnClickListener() {{
                @Override
                public void onClick(View v) {{
                    openUrlSafe(supportUrl);
                }}
            }});
            LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            sp.bottomMargin = dp(8);
            card.addView(supportBtn, sp);
        }}

        if (!TextUtils.isEmpty(footerNote)) {{
            TextView footer = new TextView(this);
            footer.setText(footerNote);
            footer.setTextColor(getMutedTextColor());
            footer.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            footer.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            fp.topMargin = dp(4);
            card.addView(footer, fp);
        }}

        unlockBtn.setOnClickListener(new View.OnClickListener() {{
            @Override
            public void onClick(View v) {{
                if (isVerifying) return;
                final String raw = input.getText() == null ? "" : input.getText().toString().trim();
                if (TextUtils.isEmpty(raw)) {{
                    showKeyError(card, errorView, errorMessage);
                    return;
                }}
                errorView.setVisibility(View.GONE);

                if ("online".equals(verificationMode) && !TextUtils.isEmpty(apiBaseUrl)) {{
                    isVerifying = true;
                    unlockBtn.setEnabled(false);
                    unlockBtn.setText("Verifying...");
                    verifyOnline(raw, card, errorView, unlockBtn);
                }} else {{
                    String hash = sha256Hex(caseSensitive ? raw : raw.toUpperCase(Locale.US));
                    if (isHashValidOffline(hash)) {{
                        saveUnlockedAndOpen(hash);
                    }} else {{
                        showKeyError(card, errorView, errorMessage);
                    }}
                }}
            }}
        }});
    }}

    private void showKeyError(View shakeTarget, TextView errorView, String msg) {{
        errorView.setText(msg);
        errorView.setVisibility(View.VISIBLE);
        ObjectAnimator anim = ObjectAnimator.ofFloat(
            shakeTarget, "translationX", 0f, -14f, 14f, -10f, 10f, -6f, 6f, 0f
        );
        anim.setDuration(380);
        anim.start();
    }}

    private boolean isHashValidOffline(String hashHex) {{
        if (TextUtils.isEmpty(hashHex)) return false;
        String lower = hashHex.toLowerCase(Locale.US);
        if (!keyHashes.contains(lower)) return false;
        String expiry = keyExpiry.get(lower);
        if (!TextUtils.isEmpty(expiry)) {{
            try {{
                SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
                fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
                String today = fmt.format(new Date());
                if (today.compareTo(expiry) > 0) {{
                    return false;
                }}
            }} catch (Exception ignored) {{
            }}
        }}
        return true;
    }}

    private void verifyOnline(
        final String keyInput,
        final View shakeTarget,
        final TextView errorView,
        final Button unlockBtn
    ) {{
        new Thread(new Runnable() {{
            @Override
            public void run() {{
                boolean valid = false;
                String message = errorMessage;
                HttpURLConnection conn = null;
                try {{
                    URL url = new URL(apiBaseUrl + "/api/verify");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(10000);
                    conn.setReadTimeout(10000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json");

                    String deviceId = Settings.Secure.getString(
                        getContentResolver(), Settings.Secure.ANDROID_ID
                    );
                    if (TextUtils.isEmpty(deviceId)) deviceId = "android-device";

                    JSONObject payload = new JSONObject();
                    payload.put("key", keyInput);
                    payload.put("deviceId", deviceId);
                    payload.put("packageName", getPackageName());

                    OutputStream os = conn.getOutputStream();
                    os.write(payload.toString().getBytes(StandardCharsets.UTF_8));
                    os.flush();
                    os.close();

                    int code = conn.getResponseCode();
                    InputStream stream = code >= 200 && code < 400
                        ? conn.getInputStream() : conn.getErrorStream();
                    StringBuilder sb = new StringBuilder();
                    if (stream != null) {{
                        BufferedReader br = new BufferedReader(
                            new InputStreamReader(stream, StandardCharsets.UTF_8)
                        );
                        String line;
                        while ((line = br.readLine()) != null) {{
                            sb.append(line);
                        }}
                        br.close();
                    }}
                    JSONObject res = new JSONObject(sb.toString());
                    valid = res.optBoolean("valid", false);
                    String resMsg = res.optString("message", "");
                    if (!TextUtils.isEmpty(resMsg)) message = resMsg;
                }} catch (Exception e) {{
                    message = "Network error. Please check your internet connection.";
                }} finally {{
                    if (conn != null) conn.disconnect();
                }}

                final boolean ok = valid;
                final String finalMsg = message;
                handler.post(new Runnable() {{
                    @Override
                    public void run() {{
                        isVerifying = false;
                        unlockBtn.setEnabled(true);
                        unlockBtn.setText(unlockButtonText);
                        if (ok) {{
                            String hash = sha256Hex(
                                caseSensitive ? keyInput : keyInput.toUpperCase(Locale.US)
                            );
                            saveUnlockedAndOpen(hash);
                        }} else {{
                            showKeyError(shakeTarget, errorView, finalMsg);
                        }}
                    }}
                }});
            }}
        }}).start();
    }}

    private void saveUnlockedAndOpen(String keyHash) {{
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .edit()
            .putString(PREF_UNLOCKED_HASH, keyHash)
            .apply();
        openRealApp();
    }}

    private void openRealApp() {{
        try {{
            Intent intent = new Intent();
            intent.setClassName(getPackageName(), targetActivity);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(intent);
            finish();
        }} catch (Exception e) {{
            if (rootContainer != null) {{
                LinearLayout card = buildCardContainer();
                addStepHeader(
                    card,
                    "Unable to launch app",
                    "Target activity not found: " + targetActivity
                );
            }}
        }}
    }}

    private void openUrlSafe(String url) {{
        if (TextUtils.isEmpty(url)) return;
        try {{
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        }} catch (Exception ignored) {{
        }}
    }}

    private static String sha256Hex(String input) {{
        try {{
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] bytes = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) {{
                sb.append(String.format(Locale.US, "%02x", b));
            }}
            return sb.toString();
        }} catch (Exception e) {{
            return "";
        }}
    }}
}}
"""


def inject_dex_files(apk_path: Path, dex_dir: Path) -> None:
    if not apk_path.exists():
        raise FileNotFoundError(f"APK not found: {apk_path}")
    dex_files = sorted(dex_dir.glob("classes*.dex"))
    if not dex_files:
        raise FileNotFoundError(f"No classes*.dex files found in {dex_dir}")

    with zipfile.ZipFile(apk_path, "r") as zf:
        existing_indices = set()
        for name in zf.namelist():
            m = re.match(r"^classes(\d*)\.dex$", name)
            if m:
                existing_indices.add(1 if m.group(1) == "" else int(m.group(1)))

    next_index = (max(existing_indices) + 1) if existing_indices else 1
    with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
        for dex_file in dex_files:
            slot_name = "classes.dex" if next_index == 1 else f"classes{next_index}.dex"
            zf.write(dex_file, arcname=slot_name)
            print(f"Injected {dex_file.name} -> {slot_name}")
            next_index += 1


def load_template_or_store(template_path: Path, store_path: Path) -> Tuple[Dict, bool]:
    """Return (data, is_universal_template)."""
    if template_path.exists():
        print(f"Loaded universal template from {template_path}")
        return json.loads(template_path.read_text(encoding="utf-8")), True
    if store_path.exists():
        print(f"Loaded store config from {store_path}")
        return json.loads(store_path.read_text(encoding="utf-8")), False
    print(f"[warn] Neither {template_path} nor {store_path} found; using default config.")
    return {}, True


def run_prepare(args: argparse.Namespace) -> None:
    store, is_template = load_template_or_store(Path(args.template), Path(args.store))

    decoded_dir = Path(args.decoded_dir)
    manifest_path = decoded_dir / "AndroidManifest.xml"
    if not manifest_path.exists():
        raise FileNotFoundError(f"Decoded manifest not found: {manifest_path}")

    cfg = store.get("config") if isinstance(store.get("config"), dict) else store
    # Never inherit another app's targetActivity when using the universal template.
    configured_target = "" if is_template else str(cfg.get("targetActivity") or "")
    verification_mode = str(cfg.get("verificationMode") or "offline")

    package_name, gate_class, target_activity, min_sdk = detect_and_patch_manifest(
        manifest_path=manifest_path,
        configured_target=configured_target,
        verification_mode=verification_mode,
    )

    assets_dir = decoded_dir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    gate_config = build_gate_config_payload(store, package_name, target_activity)
    (assets_dir / "gate_config.json").write_text(
        json.dumps(gate_config, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    src_dir = Path(args.build_dir) / "src" / Path(*package_name.split(".")) / "gate"
    src_dir.mkdir(parents=True, exist_ok=True)
    java_path = src_dir / "GateActivity.java"
    java_path.write_text(
        generate_gate_activity_java(package_name, target_activity), encoding="utf-8"
    )

    apk_path_obj = Path(args.apk_path or "app.apk")
    apk_meta = store.get("apk") if isinstance(store.get("apk"), dict) else {}
    if apk_path_obj.name != "current.apk":
        raw_file_name = apk_path_obj.name
    else:
        raw_file_name = str(apk_meta.get("fileName") or "")
        if not raw_file_name and Path(args.store).exists():
            try:
                store_meta = json.loads(Path(args.store).read_text(encoding="utf-8")).get("apk") or {}
                raw_file_name = str(store_meta.get("fileName") or "")
            except Exception:
                pass
        if not raw_file_name:
            raw_file_name = apk_path_obj.name
    artifact_name = sanitize_artifact_name(raw_file_name)
    output_apk_name = f"{artifact_name}.apk"

    outputs = {
        "package_name": package_name,
        "gate_class": gate_class,
        "target_activity": target_activity,
        "min_sdk": str(max(21, min_sdk)),
        "artifact_name": artifact_name,
        "output_apk_name": output_apk_name,
        "java_file": str(java_path),
    }

    for k, v in outputs.items():
        print(f"{k}={v}")

    if args.github_output:
        with open(args.github_output, "a", encoding="utf-8") as gh_out:
            for k, v in outputs.items():
                gh_out.write(f"{k}={v}\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="GateAPK cloud build helper")
    parser.add_argument("--inject-dex", action="store_true", help="Append compiled DEX into APK")
    parser.add_argument("--apk", help="Path to unsigned APK (for --inject-dex)")
    parser.add_argument("--dex-dir", help="Directory containing compiled classes*.dex")

    parser.add_argument("--template", default="gate-template.json")
    parser.add_argument("--store", default=".data/gateapk-store.json")
    parser.add_argument("--decoded-dir", default="decoded_apk")
    parser.add_argument("--build-dir", default="build_gate")
    parser.add_argument("--apk-path", default=".data/uploads/current.apk")
    parser.add_argument("--github-output", default=os.environ.get("GITHUB_OUTPUT", ""))
    args = parser.parse_args()

    if args.inject_dex:
        if not args.apk or not args.dex_dir:
            parser.error("--inject-dex requires --apk and --dex-dir")
        inject_dex_files(Path(args.apk), Path(args.dex_dir))
    else:
        run_prepare(args)


if __name__ == "__main__":
    main()
