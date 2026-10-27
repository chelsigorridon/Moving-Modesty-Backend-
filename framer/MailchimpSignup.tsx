import * as React from "react"
import { addPropertyControls, ControlType } from "framer"

interface MailchimpSignupProps {
    buttonLabel: string
    privacyUrl: string
    style?: React.CSSProperties
}

const MAILCHIMP_ACTION =
    "https://gmail.us4.list-manage.com/subscribe/post?u=d4b7fe9994d26a5a202b69a38&id=fa50c9edf6&f_id=00da7beaf0"

// Submit directly to Mailchimp so its verification, validation and double-opt-in
// screens can run normally. JSONP cannot display an interactive CAPTCHA.
// Keep personal details in the POST body, not in a script URL or local storage.

const inputStyle: React.CSSProperties = {
    width: "100%",
    height: 48,
    boxSizing: "border-box",
    border: "1px solid rgba(234, 230, 227, 0.42)",
    borderRadius: 2,
    background: "rgba(234, 230, 227, 0.06)",
    color: "#EAE6E3",
    padding: "14px",
    fontFamily: "Jost, sans-serif",
    fontSize: 15,
    fontWeight: 400,
    lineHeight: 1.2,
    outline: "none",
}

const labelStyle: React.CSSProperties = {
    color: "#EAE6E3",
    fontFamily: "Montserrat, sans-serif",
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: "0.14em",
    lineHeight: 1.4,
}

/**
 * Mailchimp-connected community signup form for Moving Modesty.
 *
 * @framerIntrinsicWidth 460
 * @framerIntrinsicHeight 311
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 */
export default function MailchimpSignup(props: MailchimpSignupProps) {
    const {
        buttonLabel = "JOIN THE COMMUNITY",
        privacyUrl = "/privacy-policy",
        style,
    } = props
    const instructionsId = React.useId()

    return (
        <form
            aria-label="Join the Movement"
            aria-describedby={instructionsId}
            action={MAILCHIMP_ACTION}
            method="post"
            target="_blank"
            rel="noopener noreferrer"
            style={{
                ...style,
                position: "relative",
                width: "100%",
                height: "auto",
                boxSizing: "border-box",
                display: "flex",
                flexDirection: "column",
                gap: 18,
                overflow: "hidden",
                padding: 28,
                border: "1px solid rgba(234, 230, 227, 0.34)",
                borderRadius: 2,
                background: "rgba(234, 230, 227, 0.06)",
            }}
        >
            <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={labelStyle}>YOUR NAME</span>
                <input
                    name="FNAME"
                    type="text"
                    required
                    autoComplete="given-name"
                    placeholder="Amina"
                    style={inputStyle}
                    onFocus={(event) => {
                        event.currentTarget.style.borderColor = "#7D896D"
                    }}
                    onBlur={(event) => {
                        event.currentTarget.style.borderColor =
                            "rgba(234, 230, 227, 0.42)"
                    }}
                />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={labelStyle}>YOUR EMAIL ADDRESS</span>
                <input
                    name="EMAIL"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    style={inputStyle}
                    onFocus={(event) => {
                        event.currentTarget.style.borderColor = "#7D896D"
                    }}
                    onBlur={(event) => {
                        event.currentTarget.style.borderColor =
                            "rgba(234, 230, 227, 0.42)"
                    }}
                />
            </label>

            <input type="hidden" name="tags" value="8032927" />
            <div aria-hidden="true" style={{ position: "absolute", left: -5000 }}>
                <input
                    type="text"
                    name="b_d4b7fe9994d26a5a202b69a38_fa50c9edf6"
                    tabIndex={-1}
                    autoComplete="off"
                    defaultValue=""
                />
            </div>

            <div
                id={instructionsId}
                style={{
                    color: "rgba(234, 230, 227, 0.72)",
                    fontFamily: "Jost, sans-serif",
                    fontSize: 12,
                    fontWeight: 400,
                    lineHeight: 1.4,
                    textAlign: "center",
                }}
            >
                <span style={{ display: "block", marginBottom: 8, color: "#EAE6E3" }}>
                    Complete verification in the Mailchimp tab that opens, then confirm your email.
                </span>
                By joining, you agree to emails. Unsubscribe anytime. {" "}
                <a
                    href={privacyUrl}
                    style={{ color: "inherit", textDecoration: "underline" }}
                >
                    Privacy Policy
                </a>
                .
            </div>

            <button
                type="submit"
                aria-describedby={instructionsId}
                style={{
                    width: "100%",
                    minHeight: 42,
                    border: 0,
                    borderRadius: 0,
                    background: "#536047",
                    color: "#EAE6E3",
                    cursor: "pointer",
                    fontFamily: "Montserrat, sans-serif",
                    fontSize: 12,
                    fontWeight: 600,
                    letterSpacing: "0.02em",
                    transition: "background-color 180ms ease, opacity 180ms ease",
                }}
            >
                {buttonLabel}
            </button>
        </form>
    )
}

addPropertyControls(MailchimpSignup, {
    buttonLabel: {
        type: ControlType.String,
        title: "Button",
        defaultValue: "JOIN THE COMMUNITY",
    },
    privacyUrl: {
        type: ControlType.Link,
        title: "Privacy",
        defaultValue: "/privacy-policy",
    },
})
