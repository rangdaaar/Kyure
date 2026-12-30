import { useEffect, useState, type FormEvent } from 'react';
import {
  BatteryFull,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  Radio,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Unlock,
  Upload,
  Wifi,
} from 'lucide-react';
import type { ApkMetadata, GateConfig, VerificationResult } from '../types';
import { buildAndroidIntentUrl, formatBytes, sanitizeUrl } from '../utils/gateLogic';

interface PhoneSimulatorProps {
  apk: ApkMetadata | null;
  config: GateConfig;
  demoKeyHint: string;
  onRequestUpload: () => void;
  onAttemptUnlock: (inputKey: string, deviceId: string) => Promise<VerificationResult>;
}

type SimStep = 'channel' | 'key' | 'splash' | 'unlocked';

export function PhoneSimulator({
  apk,
  config,
  demoKeyHint,
  onRequestUpload,
  onAttemptUnlock,
}: PhoneSimulatorProps) {
  const initialStep: SimStep = config.popupMode === 'key' ? 'key' : 'channel';
  const [phase, setPhase] = useState<SimStep>(initialStep);
  const [inputKey, setInputKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [hasTappedJoin, setHasTappedJoin] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [unlockedInfo, setUnlockedInfo] = useState<{
    key?: string;
    viaChannelOnly?: boolean;
  } | null>(null);
  const [iconFailed, setIconFailed] = useState(false);

  // Keep current popup step synced when user switches popup mode
  useEffect(() => {
    setErrorMsg(null);
    setUnlockedInfo(null);
    setHasTappedJoin(false);
    setCountdown(0);
    setPhase(config.popupMode === 'key' ? 'key' : 'channel');
  }, [config.popupMode]);

  useEffect(() => {
    setIconFailed(false);
  }, [apk?.id, apk?.iconDataUrl]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const isLight = config.theme === 'light';
  const popupBg =
    config.theme === 'light'
      ? 'bg-white text-[#111827] border-[#E4E7EC]'
      : config.theme === 'dark'
        ? 'bg-[#111827] text-[#F9FAFB] border-white/10'
        : 'bg-[#09090B] text-[#F4F4F5] border-white/10';
  const subtitleColor = isLight ? 'text-[#4B5563]' : 'text-[#9CA3AF]';
  const inputStyles = isLight
    ? 'bg-[#F3F4F6] text-[#111827] placeholder:text-[#6B7280] border-[#D1D5DB] focus:border-[#2563EB]'
    : 'bg-[#1F2937] text-[#F9FAFB] placeholder:text-[#9CA3AF] border-white/15 focus:border-[#60A5FA]';
  const secondaryBtnStyles = isLight
    ? 'bg-[#F3F4F6] text-[#111827] hover:bg-[#E5E7EB]'
    : 'bg-[#1F2937] text-[#F9FAFB] hover:bg-[#374151]';

  const safeSupportUrl = sanitizeUrl(config.supportUrl);
  const safeChannelUrl = sanitizeUrl(config.channelUrl);
  const intentUrl = apk ? buildAndroidIntentUrl(apk.packageName, config.targetActivity) : '';
  const appInitial = (apk?.appName || 'A').charAt(0).toUpperCase();

  const triggerShake = () => {
    setShaking(false);
    window.requestAnimationFrame(() => {
      setShaking(true);
      window.setTimeout(() => setShaking(false), 380);
    });
  };

  const handleReplay = () => {
    setErrorMsg(null);
    setUnlockedInfo(null);
    setHasTappedJoin(false);
    setCountdown(0);
    setPhase('splash');
    window.setTimeout(() => {
      setPhase(config.popupMode === 'key' ? 'key' : 'channel');
    }, 450);
  };

  const handleJoinClick = () => {
    setHasTappedJoin(true);
    if (config.channelCountdownSec > 0) {
      setCountdown(Math.floor(config.channelCountdownSec));
    }
  };

  const handleChannelContinue = () => {
    if (config.channelRequireTap && !hasTappedJoin) return;
    if (countdown > 0) return;
    if (config.popupMode === 'both') {
      setPhase('key');
    } else {
      setUnlockedInfo({ viaChannelOnly: true });
      setPhase('unlocked');
    }
  };

  const handleSubmitKey = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await onAttemptUnlock(inputKey, 'simulator-android-01');
      if (result.valid) {
        setUnlockedInfo({ key: result.matchedKey?.key || inputKey.trim() });
        setPhase('unlocked');
      } else {
        setErrorMsg(result.message);
        triggerShake();
      }
    } catch {
      setErrorMsg('Verification error. Please try again.');
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  const renderAppIcon = (sizeClass = 'w-11 h-11') => {
    if (apk?.iconDataUrl && !iconFailed) {
      return (
        <img
          src={apk.iconDataUrl}
          alt={`${apk.appName} icon`}
          referrerPolicy="no-referrer"
          onError={() => setIconFailed(true)}
          className={`${sizeClass} rounded-xl object-cover border border-black/10 shrink-0`}
        />
      );
    }
    return (
      <div
        className={`${sizeClass} rounded-xl flex items-center justify-center text-white font-semibold text-base shrink-0`}
        style={{ backgroundColor: config.accentColor }}
      >
        {apk ? appInitial : <Upload className="w-5 h-5" aria-hidden="true" />}
      </div>
    );
  };

  const canContinueChannel = (!config.channelRequireTap || hasTappedJoin) && countdown === 0;
  const totalSteps = config.popupMode === 'both' ? 2 : 1;
  const stepLabel = phase === 'channel' ? `Step 1 of ${totalSteps}` : `Step ${totalSteps} of ${totalSteps}`;

  return (
    <div className="w-full max-w-[348px] flex flex-col items-center">
      {/* Compact control strip directly above device */}
      <div className="w-full flex items-center justify-between mb-3 px-1 text-xs text-[#4B5563]">
        <div className="flex items-center gap-1.5 font-medium">
          {phase === 'unlocked' ? (
            <>
              <Unlock className="w-3.5 h-3.5 text-[#059669]" aria-hidden="true" />
              <span className="text-[#059669]">Unlocked</span>
            </>
          ) : phase === 'splash' ? (
            <>
              <Smartphone className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
              <span>Launching</span>
            </>
          ) : (
            <>
              <Lock className="w-3.5 h-3.5 text-[#111827]" aria-hidden="true" />
              <span className="text-[#111827]">
                {phase === 'channel' ? 'Channel popup' : 'Key popup'}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {phase === 'key' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setInputKey(demoKeyHint);
                  setErrorMsg(null);
                }}
                className="text-[#2563EB] hover:text-[#1D4ED8] font-medium whitespace-nowrap shrink-0"
              >
                Fill key
              </button>
              <span aria-hidden="true" className="text-[#D1D5DB]">·</span>
            </>
          )}
          <button
            type="button"
            onClick={handleReplay}
            className="inline-flex items-center gap-1 text-[#374151] hover:text-[#111827] font-medium whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Replay
          </button>
        </div>
      </div>

      {/* Android Phone Frame */}
      <div
        className="w-full rounded-[40px] bg-[#18181B] p-[11px] shadow-[0_24px_60px_-20px_rgba(17,24,39,0.38)] ring-1 ring-black/15"
        data-testid="phone-simulator"
        data-phase={phase}
      >
        <div className="relative h-[624px] w-full overflow-hidden rounded-[30px] bg-[#0F172A] flex flex-col">
          {/* Status bar */}
          <div className="relative z-30 flex items-center justify-between px-6 pt-3 pb-2 text-[11px] font-medium text-white/90 select-none">
            <span className="tabular-nums">9:41</span>
            <div className="w-16 h-4 rounded-full bg-black/80" aria-hidden="true" />
            <div className="flex items-center gap-1.5">
              <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
              <BatteryFull className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>

          <div className="relative flex-1 flex flex-col overflow-hidden">
            {/* Underlying REAL APK Screen */}
            <div
              className={`absolute inset-0 bg-[#F8FAFC] text-[#0F172A] flex flex-col transition-all duration-200 ${
                (phase === 'channel' || phase === 'key') && config.backdropBlur
                  ? 'blur-[2px] scale-[1.01]'
                  : ''
              }`}
            >
              {apk ? (
                <>
                  <div className="px-5 pt-4 pb-3 bg-white border-b border-[#E2E8F0] flex items-center gap-3">
                    {renderAppIcon('w-10 h-10')}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0F172A] truncate">{apk.appName}</div>
                      <div className="text-[11px] font-mono text-[#64748B] truncate">{apk.packageName}</div>
                    </div>
                  </div>

                  <div className="flex-1 p-5 flex flex-col gap-3.5">
                    <div className="rounded-xl bg-white border border-[#E2E8F0] p-4">
                      <div className="flex items-center gap-1.5 text-[#059669] text-xs font-semibold">
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        Ready to open your real APK
                      </div>
                      <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
                        Browsers cannot execute Android <span className="font-mono">.dex</span> bytecode natively.
                        Use the actions below to open or download your exact uploaded file.
                      </p>
                    </div>

                    <div className="rounded-xl bg-white border border-[#E2E8F0] p-4 space-y-2 text-[11px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#64748B]">File</span>
                        <span className="font-mono text-[#0F172A] truncate">{apk.fileName}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#64748B]">Size</span>
                        <span className="font-mono tabular-nums text-[#0F172A]">{formatBytes(apk.sizeBytes)}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#64748B]">Activity</span>
                        <span className="font-mono text-[#0F172A] truncate">
                          {(config.targetActivity || `${apk.packageName}.MainActivity`).split('.').pop()}
                        </span>
                      </div>
                      {unlockedInfo?.key && (
                        <div className="flex justify-between gap-2">
                          <span className="text-[#64748B]">Key</span>
                          <span className="font-mono text-[#0F172A] truncate">{unlockedInfo.key}</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-auto space-y-2">
                      {intentUrl && (
                        <a
                          href={intentUrl}
                          className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 hover:opacity-95"
                          style={{ backgroundColor: config.accentColor }}
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          Open Installed App (Android)
                        </a>
                      )}
                      {apk.downloadUrl && (
                        <a
                          href={apk.downloadUrl}
                          download={apk.fileName}
                          className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-[#111827] bg-white border border-[#D1D5DB] flex items-center justify-center gap-1.5 hover:bg-[#F3F4F6]"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          Download Real APK
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={handleReplay}
                        className="w-full py-2 px-4 rounded-xl text-xs font-medium text-[#4B5563] hover:text-[#111827]"
                      >
                        Lock &amp; Replay Popup
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex-1 p-6 flex flex-col items-center justify-center text-center gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-[#E2E8F0] flex items-center justify-center text-[#475569]">
                    <Upload className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">No APK uploaded yet</div>
                    <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                      Upload your real <span className="font-mono">.apk</span> file to show your app
                      icon, package name, and real launch target here.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onRequestUpload}
                    className="mt-1 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#111827] hover:bg-[#1F2937]"
                  >
                    Upload Real APK
                  </button>
                </div>
              )}
            </div>

            {/* Splash */}
            {phase === 'splash' && (
              <div className="absolute inset-0 z-20 bg-[#0F172A] flex flex-col items-center justify-center gap-3 text-white p-6 text-center">
                {renderAppIcon('w-16 h-16')}
                <div className="text-base font-semibold tracking-tight">
                  {apk?.appName || 'Upload your APK'}
                </div>
                <div className="text-[11px] text-white/60 font-mono truncate max-w-full">
                  {apk?.packageName || 'Waiting for real .apk file'}
                </div>
              </div>
            )}

            {/* Join Channel Popup */}
            {phase === 'channel' && (
              <div
                className={`absolute inset-0 z-20 flex ${
                  config.layout === 'bottom-sheet'
                    ? 'items-end p-0'
                    : config.layout === 'fullscreen'
                      ? 'items-stretch p-0'
                      : 'items-center justify-center p-4'
                } ${config.backdropBlur ? 'bg-[#090D16]/65 backdrop-blur-sm' : 'bg-[#090D16]/75'}`}
              >
                <div
                  className={`gate-panel-enter w-full border shadow-2xl ${popupBg} ${
                    config.layout === 'fullscreen'
                      ? 'h-full flex flex-col justify-center px-6 py-8 border-0'
                      : config.layout === 'bottom-sheet'
                        ? 'px-5 pt-4 pb-6 border-x-0 border-b-0'
                        : 'p-5'
                  }`}
                  style={{
                    borderRadius:
                      config.layout === 'fullscreen'
                        ? 0
                        : config.layout === 'bottom-sheet'
                          ? `${config.borderRadius}px ${config.borderRadius}px 0 0`
                          : `${config.borderRadius}px`,
                  }}
                >
                  {config.layout === 'bottom-sheet' && (
                    <div className="w-10 h-1 rounded-full bg-current opacity-20 mx-auto mb-4" aria-hidden="true" />
                  )}

                  {config.showAppIcon && apk && (
                    <div className="flex items-center gap-3 mb-4">
                      {renderAppIcon('w-10 h-10')}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{apk.appName}</div>
                        <div className={`text-[11px] font-mono truncate ${subtitleColor}`}>{apk.packageName}</div>
                      </div>
                    </div>
                  )}

                  {config.popupMode === 'both' && (
                    <div className={`text-[11px] font-medium mb-1.5 ${subtitleColor}`}>{stepLabel}</div>
                  )}

                  <div className="flex items-center gap-2">
                    <Radio className="w-5 h-5 shrink-0" style={{ color: config.accentColor }} aria-hidden="true" />
                    <h3 className="text-[19px] font-bold leading-snug tracking-tight">
                      {config.channelTitle || 'Join our channel'}
                    </h3>
                  </div>

                  {config.channelName && (
                    <div className="mt-1 text-xs font-mono font-medium" style={{ color: config.accentColor }}>
                      {config.channelName}
                    </div>
                  )}

                  <p className={`mt-2 text-[13px] leading-relaxed ${subtitleColor}`}>
                    {config.channelSubtitle}
                  </p>

                  <a
                    href={safeChannelUrl || '#'}
                    target={safeChannelUrl ? '_blank' : undefined}
                    rel={safeChannelUrl ? 'noopener noreferrer' : undefined}
                    onClick={(e) => {
                      if (!safeChannelUrl) e.preventDefault();
                      handleJoinClick();
                    }}
                    className="mt-4 w-full py-2.5 px-4 text-[13px] font-semibold text-white flex items-center justify-center gap-1.5 hover:opacity-95"
                    style={{
                      backgroundColor: config.accentColor,
                      borderRadius: `${Math.max(6, Math.round(config.borderRadius * 0.55))}px`,
                    }}
                  >
                    {config.channelJoinButtonText || 'Join Channel'}
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>

                  <button
                    type="button"
                    disabled={!canContinueChannel}
                    onClick={handleChannelContinue}
                    className={`mt-2.5 w-full py-2.5 px-4 text-[13px] font-semibold transition-opacity disabled:opacity-45 disabled:cursor-not-allowed ${secondaryBtnStyles}`}
                    style={{
                      borderRadius: `${Math.max(6, Math.round(config.borderRadius * 0.55))}px`,
                    }}
                  >
                    {countdown > 0
                      ? `Please wait ${countdown}s...`
                      : config.channelContinueText || 'I Joined — Continue'}
                  </button>

                  {config.channelRequireTap && !hasTappedJoin && (
                    <p className={`mt-2.5 text-center text-[11px] ${subtitleColor}`}>
                      Tap “{config.channelJoinButtonText || 'Join Channel'}” first to unlock continue.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Welcome Key Popup */}
            {phase === 'key' && (
              <div
                className={`absolute inset-0 z-20 flex ${
                  config.layout === 'bottom-sheet'
                    ? 'items-end p-0'
                    : config.layout === 'fullscreen'
                      ? 'items-stretch p-0'
                      : 'items-center justify-center p-4'
                } ${config.backdropBlur ? 'bg-[#090D16]/65 backdrop-blur-sm' : 'bg-[#090D16]/75'}`}
              >
                <form
                  onSubmit={handleSubmitKey}
                  className={`gate-panel-enter w-full border shadow-2xl ${popupBg} ${
                    shaking ? 'animate-gate-shake' : ''
                  } ${
                    config.layout === 'fullscreen'
                      ? 'h-full flex flex-col justify-center px-6 py-8 border-0'
                      : config.layout === 'bottom-sheet'
                        ? 'px-5 pt-4 pb-6 border-x-0 border-b-0'
                        : 'p-5'
                  }`}
                  style={{
                    borderRadius:
                      config.layout === 'fullscreen'
                        ? 0
                        : config.layout === 'bottom-sheet'
                          ? `${config.borderRadius}px ${config.borderRadius}px 0 0`
                          : `${config.borderRadius}px`,
                  }}
                >
                  {config.layout === 'bottom-sheet' && (
                    <div className="w-10 h-1 rounded-full bg-current opacity-20 mx-auto mb-4" aria-hidden="true" />
                  )}

                  {config.showAppIcon && apk && (
                    <div className="flex items-center gap-3 mb-4">
                      {renderAppIcon('w-10 h-10')}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{apk.appName}</div>
                        <div className={`text-[11px] font-mono truncate ${subtitleColor}`}>{apk.packageName}</div>
                      </div>
                    </div>
                  )}

                  {config.popupMode === 'both' && (
                    <div className={`text-[11px] font-medium mb-1.5 ${subtitleColor}`}>{stepLabel}</div>
                  )}

                  <h3 className="text-[19px] font-bold leading-snug tracking-tight">
                    {config.title || 'Welcome to our app'}
                  </h3>
                  <p className={`mt-1.5 text-[13px] leading-relaxed ${subtitleColor}`}>
                    {config.subtitle || 'Enter your access key to open this app.'}
                  </p>

                  <div className="mt-4">
                    <label htmlFor="sim-key-input" className="sr-only">
                      Access key
                    </label>
                    <div className="relative">
                      <KeyRound
                        className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${subtitleColor}`}
                        aria-hidden="true"
                      />
                      <input
                        id="sim-key-input"
                        type="text"
                        value={inputKey}
                        onChange={(e) => {
                          setInputKey(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder={config.inputPlaceholder}
                        autoComplete="off"
                        spellCheck={false}
                        className={`w-full pl-9 pr-3 py-2.5 text-[13px] font-mono border outline-none transition-colors focus-visible:ring-2 ${inputStyles}`}
                        style={{
                          borderRadius: `${Math.max(6, Math.round(config.borderRadius * 0.55))}px`,
                        }}
                      />
                    </div>
                    {config.formatHint && !errorMsg && (
                      <p className={`mt-1.5 text-[11px] ${subtitleColor}`}>{config.formatHint}</p>
                    )}
                    {errorMsg && (
                      <div
                        role="alert"
                        className="mt-2 flex items-start gap-1.5 text-[12px] font-medium text-[#DC2626]"
                      >
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{errorMsg}</span>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-4 w-full py-2.5 px-4 text-[13px] font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60"
                    style={{
                      backgroundColor: config.accentColor,
                      borderRadius: `${Math.max(6, Math.round(config.borderRadius * 0.55))}px`,
                    }}
                  >
                    {submitting ? 'Verifying...' : config.unlockButtonText || 'Unlock App'}
                  </button>

                  {config.showSupportButton && safeSupportUrl && (
                    <a
                      href={safeSupportUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 flex items-center justify-center gap-1.5 text-[12px] font-medium hover:underline"
                      style={{ color: config.accentColor }}
                    >
                      {config.supportButtonText || 'Get an access key'}
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}

                  {config.footerNote && (
                    <p
                      className={`mt-4 pt-3 border-t text-center text-[11px] ${
                        isLight ? 'border-[#F3F4F6]' : 'border-white/10'
                      } ${subtitleColor}`}
                    >
                      {config.footerNote}
                    </p>
                  )}
                </form>
              </div>
            )}
          </div>

          <div className="bg-[#0F172A] py-2 flex items-center justify-center">
            <div className="w-24 h-1 rounded-full bg-white/35" />
          </div>
        </div>
      </div>

      {phase === 'key' && (
        <p className="mt-3 text-xs text-[#6B7280] text-center">
          Test key:{' '}
          <button
            type="button"
            onClick={() => {
              setInputKey(demoKeyHint);
              setErrorMsg(null);
            }}
            className="font-mono font-medium text-[#111827] hover:text-[#2563EB] underline underline-offset-2"
          >
            {demoKeyHint}
          </button>
        </p>
      )}
    </div>
  );
}
