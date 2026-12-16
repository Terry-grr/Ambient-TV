import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Check, Eye, EyeOff, Trash2, Wifi, X } from 'lucide-react';
import { WifiSecurityType } from '../types/launcher';
import {
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  isTextInputElement,
} from '../utils/tvTextInput';
import { QrCodeSvg } from './QrCodeSvg';

export interface WifiShareQrHandle {
  moveFocus: (dir: 'up' | 'down' | 'left' | 'right') => boolean;
  activateFocused: () => boolean;
}

interface WifiShareQrModalProps {
  detectedSsid: string;
  detectedSecurity: WifiSecurityType;
  connected: boolean;
  ipAddress?: string;
  savedPasswords: Record<string, string>;
  isNativeAndroid?: boolean;
  onSavePassword: (ssid: string, password: string) => void;
  onClearPassword: (ssid: string) => void;
  onClose: () => void;
}

function escapeWifiQrField(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

export const WifiShareQrModal = forwardRef<
  WifiShareQrHandle,
  WifiShareQrModalProps
>(
  (
    {
      detectedSsid,
      detectedSecurity,
      connected,
      ipAddress,
      savedPasswords,
      isNativeAndroid = false,
      onSavePassword,
      onClearPassword,
      onClose,
    },
    ref
  ) => {
    const [ssid, setSsid] = useState<string>(() => detectedSsid || '');
    const [security, setSecurity] = useState<WifiSecurityType>(detectedSecurity);
    const [password, setPassword] = useState<string>(
      () => (detectedSsid ? savedPasswords[detectedSsid] ?? '' : '')
    );
    const [showPassword, setShowPassword] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);

    const [focusedId, setFocusedId] = useState<string>(() =>
      detectedSsid && detectedSecurity !== 'nopass' && !(detectedSsid && savedPasswords[detectedSsid])
        ? 'wq-pass-input'
        : 'wq-close'
    );
    const focusedIdRef = useRef<string>(focusedId);
    focusedIdRef.current = focusedId;
    const lastScrolledFocusRef = useRef<string | null>(null);
    const setFocus = useCallback((nextId: string) => {
      focusedIdRef.current = nextId;
      setFocusedId(nextId);
    }, []);

    const controlRefs = useRef<Record<string, HTMLElement | null>>({});
    const setControlRef = useCallback(
      (id: string) => (el: HTMLElement | null) => {
        controlRefs.current[id] = el;
      },
      []
    );
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const backdropDownRef = useRef(false);

    // Sync saved password when SSID switches to another known SSID
    const prevSsidRef = useRef(ssid);
    useEffect(() => {
      const cleanNext = ssid.trim();
      if (cleanNext !== prevSsidRef.current) {
        prevSsidRef.current = cleanNext;
        if (cleanNext && savedPasswords[cleanNext] !== undefined) {
          setPassword(savedPasswords[cleanNext]);
        }
      }
    }, [ssid, savedPasswords]);

    const cleanSsid = ssid.trim();
    const hasSavedForSsid = Boolean(cleanSsid && savedPasswords[cleanSsid]);

    const wifiQrPayload = useMemo(() => {
      if (!cleanSsid) return '';
      const escapedSsid = escapeWifiQrField(cleanSsid);
      if (security === 'nopass') {
        return `WIFI:T:nopass;S:${escapedSsid};;`;
      }
      const escapedPass = escapeWifiQrField(password);
      return `WIFI:T:${security};S:${escapedSsid};P:${escapedPass};;`;
    }, [cleanSsid, security, password]);

    const navigationRows = useMemo<string[][]>(() => {
      const rows: string[][] = [
        ['wq-close'],
        ['wq-ssid-input'],
        ['wq-sec-WPA', 'wq-sec-WEP', 'wq-sec-nopass'],
      ];
      if (security !== 'nopass') {
        rows.push(['wq-pass-input', 'wq-pass-eye']);
        const actionRow = ['wq-pass-save'];
        if (hasSavedForSsid) {
          actionRow.push('wq-pass-clear');
        }
        rows.push(actionRow);
      }
      return rows;
    }, [security, hasSavedForSsid]);

    useEffect(() => {
      const allIds = navigationRows.flat();
      if (!allIds.includes(focusedId)) {
        setFocus(allIds[0] || 'wq-close');
        return;
      }
      const raf = window.requestAnimationFrame(() => {
        const el = controlRefs.current[focusedId];
        if (!el) return;
        if (
          isTextInputElement(el) &&
          el.dataset.tvTextEditing !== 'true'
        ) {
          armTextInputBorderOnly(el);
        }
        if (document.activeElement !== el) {
          el.focus({ preventScroll: true });
        }
        if (lastScrolledFocusRef.current === focusedId) {
          return;
        }
        lastScrolledFocusRef.current = focusedId;
        el.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      });
      return () => window.cancelAnimationFrame(raf);
    }, [focusedId, navigationRows, isNativeAndroid, setFocus]);

    useImperativeHandle(
      ref,
      () => ({
        moveFocus: (dir) => {
          const rows = navigationRows;
          const curId = focusedIdRef.current;
          let r = -1;
          let c = -1;
          for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
            const colIdx = rows[rowIdx].indexOf(curId);
            if (colIdx !== -1) {
              r = rowIdx;
              c = colIdx;
              break;
            }
          }
          if (r === -1) {
            setFocus(rows[0][0]);
            return true;
          }

          let nextId: string | null = null;
          if (dir === 'left' && c > 0) {
            nextId = rows[r][c - 1];
          } else if (dir === 'right' && c < rows[r].length - 1) {
            nextId = rows[r][c + 1];
          } else if (dir === 'down' && r < rows.length - 1) {
            const nextRow = rows[r + 1];
            nextId = nextRow[Math.min(c, nextRow.length - 1)] ?? null;
          } else if (dir === 'up' && r > 0) {
            const prevRow = rows[r - 1];
            nextId = prevRow[Math.min(c, prevRow.length - 1)] ?? null;
          }

          if (nextId && nextId !== curId) {
            setFocus(nextId);
          }
          return true;
        },
        activateFocused: () => {
          const el = controlRefs.current[focusedIdRef.current];
          if (!el) return false;
          if (el instanceof HTMLInputElement) {
            return false;
          }
          el.click();
          return true;
        },
      }),
      [navigationRows, setFocus]
    );

    const handleSavePassword = () => {
      if (!cleanSsid) {
        setNotice('Enter a network name (SSID) first.');
        return;
      }
      if (security !== 'nopass' && !password) {
        setNotice('Enter a password or switch security to Open.');
        return;
      }
      onSavePassword(cleanSsid, password);
      setNotice(`Saved Wi-Fi password locally for ${cleanSsid}`);
    };

    const handleClearPassword = () => {
      if (!cleanSsid) return;
      onClearPassword(cleanSsid);
      setPassword('');
      setNotice(`Cleared saved password for ${cleanSsid}`);
    };

    return (
      <div
        onPointerDown={(e) => {
          backdropDownRef.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (
            backdropDownRef.current &&
            e.target === e.currentTarget &&
            !document.querySelector('[data-tv-activating="true"]')
          ) {
            onClose();
          }
          backdropDownRef.current = false;
        }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
        role="dialog"
        aria-modal="true"
        aria-label="Share Local Wi-Fi Network QR Code"
        data-react-focus-managed="true"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="tv-surface flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0F121A]/95 shadow-2xl backdrop-blur-2xl"
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 px-5 py-4 sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/8 text-white">
                <Wifi size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display truncate text-base font-semibold text-white sm:text-lg">
                  Share Local Wi-Fi Network
                </h2>
                <p className="mt-0.5 truncate text-xs text-white/60">
                  {connected
                    ? `TV connected to ${detectedSsid || 'Wi-Fi'}${
                        ipAddress ? ` · ${ipAddress}` : ''
                      }`
                    : 'Scan with a phone camera to join this Wi-Fi network'}
                </p>
              </div>
            </div>
            <button
              ref={setControlRef('wq-close')}
              type="button"
              data-dialog-close="true"
              data-tv-focus={focusedId === 'wq-close' ? 'true' : undefined}
              onFocus={() => setFocus('wq-close')}
              onClick={() => {
                setFocus('wq-close');
                onClose();
              }}
              aria-label="Close Wi-Fi Share QR"
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>

          {/* Body */}
          <div
            ref={bodyRef}
            className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6"
          >
            <div className="grid grid-cols-1 items-start gap-6 sm:grid-cols-[auto_1fr]">
              {/* Left: Scannable QR Display */}
              <div className="flex flex-col items-center rounded-2xl border border-white/12 bg-white/[0.04] p-4">
                {wifiQrPayload ? (
                  <QrCodeSvg value={wifiQrPayload} size={184} />
                ) : (
                  <div className="flex h-[184px] w-[184px] items-center justify-center rounded-xl border border-dashed border-white/20 bg-black/30 p-4 text-center text-xs text-white/55">
                    Enter a network name to generate a Wi-Fi QR code
                  </div>
                )}
                <div className="mt-3 text-center">
                  <div className="max-w-[200px] truncate text-sm font-semibold text-white">
                    {cleanSsid || 'No Network Name'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/55">
                    {security === 'nopass'
                      ? 'Open Network'
                      : password
                      ? `${security} · Ready to scan`
                      : `${security} · Add password`}
                  </div>
                </div>
              </div>

              {/* Right: Network Name, Security & Optional Saved Passphrase */}
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="wq-ssid-input"
                    className="block text-xs font-medium text-white/70"
                  >
                    Network Name (SSID)
                  </label>
                  <input
                    id="wq-ssid-input"
                    ref={setControlRef('wq-ssid-input')}
                    type="text"
                    value={ssid}
                    data-tv-focus={focusedId === 'wq-ssid-input' ? 'true' : undefined}
                    onFocus={() => setFocus('wq-ssid-input')}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        isActivelyEditingTextElement(e.currentTarget)
                      ) {
                        e.preventDefault();
                        armTextInputBorderOnly(e.currentTarget);
                      }
                    }}
                    onChange={(e) => {
                      setSsid(e.target.value);
                      setNotice(null);
                    }}
                    placeholder="Enter Wi-Fi network name"
                    maxLength={64}
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-white/15 bg-black/45 px-3.5 text-sm text-white placeholder:text-white/35 focus:border-white/50 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="text-xs font-medium text-white/70">Security</div>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'WPA', label: 'WPA / WPA2' },
                        { id: 'WEP', label: 'WEP' },
                        { id: 'nopass', label: 'Open' },
                      ] as const
                    ).map((opt) => {
                      const controlId = `wq-sec-${opt.id}`;
                      const active = security === opt.id;
                      return (
                        <button
                          ref={setControlRef(controlId)}
                          key={opt.id}
                          type="button"
                          data-tv-focus={
                            focusedId === controlId ? 'true' : undefined
                          }
                          onFocus={() => setFocus(controlId)}
                          onClick={() => {
                            setFocus(controlId);
                            setSecurity(opt.id);
                            setNotice(null);
                          }}
                          className={`min-h-[40px] rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-white text-[#07080A]'
                              : 'border border-white/15 bg-white/6 text-white/80 hover:bg-white/12'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {security !== 'nopass' && (
                  <div className="space-y-2.5">
                    <div>
                      <label
                        htmlFor="wq-pass-input"
                        className="block text-xs font-medium text-white/70"
                      >
                        Wi-Fi Password (stored locally on this TV)
                      </label>
                      <div className="mt-1.5 flex items-center gap-2">
                        <input
                          id="wq-pass-input"
                          ref={setControlRef('wq-pass-input')}
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          data-tv-focus={
                            focusedId === 'wq-pass-input' ? 'true' : undefined
                          }
                          onFocus={() => setFocus('wq-pass-input')}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' &&
                              isActivelyEditingTextElement(e.currentTarget)
                            ) {
                              e.preventDefault();
                              armTextInputBorderOnly(e.currentTarget);
                            }
                          }}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            setNotice(null);
                          }}
                          placeholder="Press OK to enter Wi-Fi password"
                          maxLength={128}
                          className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-white/15 bg-black/45 px-3.5 text-sm text-white placeholder:text-white/35 focus:border-white/50 focus:outline-none"
                        />
                        <button
                          ref={setControlRef('wq-pass-eye')}
                          type="button"
                          data-tv-focus={
                            focusedId === 'wq-pass-eye' ? 'true' : undefined
                          }
                          onFocus={() => setFocus('wq-pass-eye')}
                          onClick={() => {
                            setFocus('wq-pass-eye');
                            setShowPassword((v) => !v);
                          }}
                          aria-label={
                            showPassword ? 'Hide Wi-Fi password' : 'Show Wi-Fi password'
                          }
                          className="flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/8 text-white/85 hover:bg-white/15"
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        ref={setControlRef('wq-pass-save')}
                        type="button"
                        data-tv-focus={
                          focusedId === 'wq-pass-save' ? 'true' : undefined
                        }
                        onFocus={() => setFocus('wq-pass-save')}
                        onClick={() => {
                          setFocus('wq-pass-save');
                          handleSavePassword();
                        }}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                      >
                        <Check size={14} />
                        <span>Save Password on TV</span>
                      </button>
                      {hasSavedForSsid && (
                        <button
                          ref={setControlRef('wq-pass-clear')}
                          type="button"
                          data-tv-focus={
                            focusedId === 'wq-pass-clear' ? 'true' : undefined
                          }
                          onFocus={() => setFocus('wq-pass-clear')}
                          onClick={() => {
                            setFocus('wq-pass-clear');
                            handleClearPassword();
                          }}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium text-white/85 hover:bg-white/15"
                        >
                          <Trash2 size={14} />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <p className="text-xs leading-relaxed text-white/55">
                  {notice
                    ? notice
                    : security === 'nopass'
                    ? 'Point your phone camera at the QR code to join this open network.'
                    : hasSavedForSsid
                    ? 'Password is saved on this TV. Guests can scan the QR code with their phone camera to connect automatically.'
                    : 'Android does not share saved Wi-Fi passwords with apps. Enter and save your passphrase once on the TV so guests can scan and join.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

WifiShareQrModal.displayName = 'WifiShareQrModal';
