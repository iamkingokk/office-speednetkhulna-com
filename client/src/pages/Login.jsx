import React, { useState, useEffect } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { loginUser } from "../services/authService";
import BrandLogo from "../components/BrandLogo";
import { t, getLocale, setLocale } from "../i18n";
import "../styles/Login.css";

const UserIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
        <circle cx="12" cy="7" r="4"></circle>
    </svg>
);

const LockIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
        <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
    </svg>
);

const EyeIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
        <circle cx="12" cy="12" r="3"></circle>
    </svg>
);

const EyeOffIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
        <line x1="1" y1="1" x2="23" y2="23"></line>
    </svg>
);

const AlertCircleIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
    </svg>
);

const Login = () => {
    const [phone, setPhone] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [capsLockOn, setCapsLockOn] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const [keepSignedIn, setKeepSignedIn] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [locale, setCurrentLocale] = useState(() => getLocale());
    // 429 lockout countdown — prevents hammering (which would extend the window)
    const [lockSeconds, setLockSeconds] = useState(0);
    const [lockScope, setLockScope] = useState(""); // 'account' | 'ip' | ''
    const navigate = useNavigate();
    const location = useLocation();
    const queryClient = useQueryClient();

    const ROLES = { ADMIN: "admin", SUPER_ADMIN: "super admin" };
    const PATHS = { ADMIN_DASHBOARD: "/admin-dashboard", DASHBOARD: "/dashboard" };

    useEffect(() => {
        const savedPhone = localStorage.getItem("rememberedPhone");
        if (savedPhone) {
            setPhone(savedPhone);
            setRememberMe(true);
        }
    }, []);

    // Countdown timer for 429 lockout
    const isLockActive = lockSeconds > 0;
    useEffect(() => {
        if (!isLockActive) return;
        const tId = setInterval(() => setLockSeconds((s) => (s > 0 ? s - 1 : 0)), 1000);
        return () => clearInterval(tId);
    }, [isLockActive]);

    const fmtLock = (s) => {
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${m}:${String(r).padStart(2, "0")}`;
    };

    const handleLocaleChange = (nextLocale) => {
        const updated = setLocale(nextLocale);
        setCurrentLocale(updated);
    };

    const handleKeyEvent = (e) => {
        if (typeof e.getModifierState === "function") {
            setCapsLockOn(e.getModifierState("CapsLock"));
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (lockSeconds > 0) return; // still locked — don't extend the window
        setError("");
        setLockScope("");
        setLoading(true);

        try {
            const data = await loginUser(phone.trim(), password, { keepSignedIn });
            const user = data.user;

            queryClient.clear();

            if (rememberMe) {
                localStorage.setItem("rememberedPhone", phone.trim());
            } else {
                localStorage.removeItem("rememberedPhone");
            }

            const perms = user?.permissions || {};
            const hasPower =
                user?.is_super_admin ||
                user?.all_access ||
                perms.all_access ||
                perms["system.all_access"] ||
                user?.["system.all_access"];
            const params = new URLSearchParams(location.search);
            const redirectTo = params.get("redirect");
            if (redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")) {
                navigate(redirectTo, { replace: true });
                return;
            }
            const role = user?.role?.toLowerCase() ?? "";
            if (hasPower || role === ROLES.ADMIN || role === ROLES.SUPER_ADMIN) {
                navigate(PATHS.ADMIN_DASHBOARD);
            } else {
                navigate(PATHS.DASHBOARD);
            }
        } catch (err) {
            if (err?.status === 429) {
                const secs =
                    Number(err.retryAfter) > 0 ? Number(err.retryAfter) : 15 * 60;
                setLockSeconds(secs);
                setLockScope(err.scope || "");
                const who =
                    err.scope === "ip"
                        ? t("login.tooManyIp")
                        : t("login.tooManyAccount");
                setError(`${err.message || t("login.invalidCreds")} ${who}`);
            } else {
                setError(err.message || t("login.invalidCreds"));
            }
        } finally {
            // Never keep plaintext password in component memory
            setPassword("");
            setLoading(false);
        }
    };

    return (
        <div className="sl-page">
            <main className="sl-layout">
                <section className="sl-brand-panel" aria-label="Speed Net Khulna staff portal">
                    <div className="sl-brand-glow sl-brand-glow-one" aria-hidden="true" />
                    <div className="sl-brand-glow sl-brand-glow-two" aria-hidden="true" />
                    <div className="sl-brand-top">
                        <div className="sl-brand-logo-surface">
                            <BrandLogo variant="mark" className="logo" alt="Speed Net Khulna" />
                        </div>
                        <span className="sl-brand-kicker">SPEED NET KHULNA · STAFF PORTAL</span>
                        <h2 className="sl-brand-headline">
                            {locale === "bn" ? "আপনার কাজ, এক জায়গায় — আরও সহজভাবে।" : "Your work, all in one place."}
                        </h2>
                        <p className="sl-brand-description">
                            {locale === "bn"
                                ? "দৈনন্দিন অফিসের কাজ, তথ্য ও টিমের সঙ্গে সংযোগ—সবকিছু গুছিয়ে রাখুন একটি নিরাপদ পোর্টালে।"
                                : "A calm, connected workspace for everyday tasks, office information and your team."}
                        </p>
                    </div>

                    <div className="sl-brand-highlights">
                        <div className="sl-highlight">
                            <span className="sl-highlight-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24"><path d="M12 3 19 6v5c0 5-3.5 8.2-7 10-3.5-1.8-7-5-7-10V6l7-3Z" /><path d="m9 12 2 2 4-4" /></svg>
                            </span>
                            <span><strong>{locale === "bn" ? "নিরাপদ প্রবেশ" : "Secure access"}</strong><small>{locale === "bn" ? "অনুমোদিত কর্মীদের জন্য" : "For authorized team members"}</small></span>
                        </div>
                        <div className="sl-highlight">
                            <span className="sl-highlight-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M20 8v6m3-3h-6" /></svg>
                            </span>
                            <span><strong>{locale === "bn" ? "টিমের সঙ্গে সংযুক্ত" : "Stay connected"}</strong><small>{locale === "bn" ? "প্রয়োজনীয় কাজ ও তথ্য একসাথে" : "Work and information together"}</small></span>
                        </div>
                        <div className="sl-highlight">
                            <span className="sl-highlight-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M7 9h10M7 13h6M7 17h3" /></svg>
                            </span>
                            <span><strong>{locale === "bn" ? "সহজ কর্মপ্রবাহ" : "A simpler workflow"}</strong><small>{locale === "bn" ? "কম ধাপে প্রয়োজনীয় কাজ" : "Less friction, clearer tasks"}</small></span>
                        </div>
                    </div>
                    <div className="sl-brand-footer">
                        <span>Speed Net Khulna</span>
                        <span>{locale === "bn" ? "একসাথে আরও ভালো কাজ" : "Better work, together"}</span>
                    </div>
                </section>

                <section className="sl-card" aria-labelledby="staff-login-title">
                    <div className="sl-card-content">
                    <div className="sl-card-top">
                        <span className="sl-portal-label">{locale === "bn" ? "কর্মী অ্যাক্সেস" : "STAFF ACCESS"}</span>
                        <div className="login-lang-switch" role="group" aria-label="Language selector">
                            <button
                                type="button"
                                className={`login-lang-btn ${locale === "en" ? "active" : ""}`}
                                onClick={() => handleLocaleChange("en")}
                                aria-pressed={locale === "en"}
                            >EN</button>
                            <button
                                type="button"
                                className={`login-lang-btn ${locale === "bn" ? "active" : ""}`}
                                onClick={() => handleLocaleChange("bn")}
                                aria-pressed={locale === "bn"}
                            >বাংলা</button>
                        </div>
                    </div>

                    <div className="sl-welcome-mark" aria-hidden="true">
                        <svg viewBox="0 0 24 24"><path d="M12 3 20 7v5c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V7l8-4Z" /><path d="m9 12 2 2 4-4" /></svg>
                    </div>
                    <h1 className="sl-title" id="staff-login-title">{t("login.welcomeBack")}</h1>
                    <p className="sl-subtitle">{t("login.subtitle")}</p>

                    {error && (
                        <div className="sl-alert" role="alert" aria-live="polite">
                            <AlertCircleIcon className="sl-alert-icon" />
                            <div>
                                <div>{error}</div>
                                {lockSeconds > 0 && (
                                    <div className="sl-lock">
                                        {lockScope === "ip" ? t("login.networkLock") : t("login.accountLock")} · {t("login.retryIn", { time: fmtLock(lockSeconds) })}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} noValidate>
                        <div className="sl-field">
                            <label htmlFor="phone" className="sl-label">{t("login.phoneLabel")}</label>
                            <div className="sl-input-wrap">
                                <UserIcon className="sl-input-icon" />
                                <input
                                    type="text"
                                    id="phone"
                                    name="identifier"
                                    autoComplete="username"
                                    className="sl-input"
                                    placeholder={locale === "bn" ? "ফোন নম্বর, ইমেইল বা আইডি" : "Phone, email or ID"}
                                    value={phone}
                                    onChange={(e) => {
                                        setPhone(e.target.value);
                                        if (error && lockSeconds === 0) setError("");
                                    }}
                                    disabled={loading}
                                    required
                                />
                            </div>
                        </div>

                        <div className="sl-field">
                            <label htmlFor="password" className="sl-label">{t("login.passwordLabel")}</label>
                            <div className="sl-input-wrap">
                                <LockIcon className="sl-input-icon" />
                                <input
                                    type={showPassword ? "text" : "password"}
                                    id="password"
                                    name="password"
                                    autoComplete="current-password"
                                    className="sl-input sl-input-pw"
                                    placeholder={t("login.passwordPlaceholder")}
                                    value={password}
                                    onChange={(e) => {
                                        setPassword(e.target.value);
                                        if (error && lockSeconds === 0) setError("");
                                    }}
                                    onKeyUp={handleKeyEvent}
                                    onKeyDown={handleKeyEvent}
                                    disabled={loading}
                                    required
                                />
                                <button
                                    type="button"
                                    className="sl-toggle"
                                    onClick={() => setShowPassword((prev) => !prev)}
                                    aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                                    title={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                                >
                                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                                </button>
                            </div>
                            {capsLockOn && <div className="sl-caps" role="status">{t("login.capsLockOn")}</div>}
                        </div>

                        <div className="sl-options">
                            <div className="sl-login-preferences">
                                <label className="sl-remember" htmlFor="rememberMe">
                                    <input
                                        type="checkbox"
                                        id="rememberMe"
                                        checked={rememberMe}
                                        onChange={(e) => setRememberMe(e.target.checked)}
                                    />
                                    <span>{locale === "bn" ? "লগইন আইডি মনে রাখুন" : "Remember my login ID"}</span>
                                </label>
                                <label className="sl-remember" htmlFor="keepSignedIn">
                                    <input
                                        type="checkbox"
                                        id="keepSignedIn"
                                        checked={keepSignedIn}
                                        onChange={(e) => setKeepSignedIn(e.target.checked)}
                                    />
                                    <span>
                                        {locale === "bn" ? "এই ব্রাউজারে লগইন চালু রাখুন (সর্বোচ্চ ৭ দিন)" : "Keep me signed in on this browser (up to 7 days)"}
                                    </span>
                                </label>
                            </div>
                            <Link to="/forgot-password" className="sl-link">{t("login.forgotPassword")}</Link>
                        </div>

                        <button
                            type="submit"
                            className="sl-submit"
                            disabled={loading || lockSeconds > 0 || !phone.trim() || !password}
                        >
                            {loading && <span className="sl-spinner" aria-hidden="true" />}
                            <span>
                                {loading
                                    ? t("login.loggingIn")
                                    : lockSeconds > 0
                                      ? t("login.tryAgainIn", { time: fmtLock(lockSeconds) })
                                      : t("login.loginNow")}
                            </span>
                            {!loading && lockSeconds === 0 && <span className="sl-submit-arrow" aria-hidden="true">→</span>}
                        </button>
                    </form>

                    <div className="sl-card-footer">
                        <span className="sl-footer-lock" aria-hidden="true">⌑</span>
                        <p>{locale === "bn"
                            ? "শুধুমাত্র অনুমোদিত কর্মীদের জন্য · সাপোর্ট: আইটি ডিপার্টমেন্ট"
                            : "Authorized personnel only · Support: IT Department"}</p>
                    </div>
                    </div>
                </section>
            </main>
            <p className="sl-copy">© 2026 Speed Net Khulna</p>
        </div>
    );
};

export default Login;
