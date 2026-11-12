//! Message censorship for the PartsPeddle chat (Issue #9).
//!
//! All chat messages pass through this engine before being emitted to the
//! other party. Contact details and off-platform payment attempts are
//! redacted in English and Spanish so deals stay on-marketplace.
//!
//! The TS mirror in `packages/chat/src/censor.ts` holds the authoritative
//! behaviour tests; this crate is the high-throughput production path.

use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};

pub const REDACTED_PHONE: &str = "[PHONE REDACTED]";
pub const REDACTED_EMAIL: &str = "[EMAIL REDACTED]";
pub const REDACTED_INFO: &str = "[LINK/INFO REDACTED]";

/// Email addresses, including obfuscated spacing (`juan @ gmail . com`).
static EMAIL_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+\s*\.\s*[a-z]{2,}").unwrap()
});

/// US/CA/MX phone formats with separators, optional country code.
static PHONE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(concat!(
        r"(?:\+\s?\d{1,3}[\s.-]?)?",
        r"(?:\(\s?\d{2,4}\s?\)\s?|\d{2,4}[\s.-]?)",
        r"(?:1[\s.-]?)?",
        r"\d{3,4}[\s.-]?\d{4}",
    ))
    .unwrap()
});

/// A bare run of 10-15 digits is a phone number even without separators.
///
/// The alternation is explicit because `\b\+?\d` would never match a leading
/// `+` (there is no word boundary between a space and `+`), and the `regex`
/// crate has no look-behind to express it otherwise.
static BARE_PHONE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?:\+\d{10,15}|\b\d{10,15}\b)").unwrap());

/// Off-platform payment vocabulary (EN + ES).
///
/// Note: "celular" / "teléfono" are intentionally absent — the acceptance
/// criteria keeps "llama a mi celular" and only removes the number itself.
static BYPASS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(concat!(
        r"(?i)(?:",
        r"wh?a?t+s*\s?a+p{1,2}|wsp|wasap|",
        r"telegram|messenger|face\s?book|instagram|insta|",
        r"zelle|venmo|cash\s?app|pay\s?pal|mercado\s?pago|oxxo|bitcoin|crypto|usdt|",
        r"pago\s+por\s+fuera|paga\s+por\s+fuera|pagar\s+por\s+fuera|pago\s+afuera|",
        r"por\s+fuera\s+de\s+la\s+plataforma|fuera\s+de\s+la\s+app|",
        r"off\s*(?:the\s*)?platform|off[\s-]?site|pay\s+me\s+directly|",
        r"paga(?:me|rme)?\s+directo|transferencia\s+directa|deposito\s+directo|",
        r"sin\s+comision|evita\s+la\s+comision",
        r")",
    ))
    .unwrap()
});

/// Placeholders emitted by the passes above.
const PLACEHOLDERS: [&str; 3] = [REDACTED_PHONE, REDACTED_EMAIL, REDACTED_INFO];

/// Collapses repeated adjacent placeholders produced by successive passes.
///
/// Implemented by hand because the `regex` crate has no backreference support.
fn collapse_duplicate_placeholders(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;

    'outer: while !rest.is_empty() {
        for placeholder in PLACEHOLDERS {
            if let Some(after) = rest.strip_prefix(placeholder) {
                out.push_str(placeholder);
                // Skip any whitespace-separated repeats of the same placeholder.
                let mut tail = after;
                loop {
                    let trimmed = tail.trim_start();
                    if let Some(next) = trimmed.strip_prefix(placeholder) {
                        tail = next;
                    } else {
                        break;
                    }
                }
                rest = tail;
                continue 'outer;
            }
        }

        // Advance one character (respecting UTF-8 boundaries).
        let mut chars = rest.chars();
        if let Some(c) = chars.next() {
            out.push(c);
            rest = chars.as_str();
        }
    }

    out
}

#[derive(Debug, Deserialize)]
pub struct CensorRequest {
    pub text: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct CensorMatch {
    /// "phone" | "email" | "bypass"
    pub category: String,
    /// The exact substring removed — retained for admin audit only.
    pub matched: String,
}

#[derive(Debug, Serialize)]
pub struct CensorResponse {
    pub sanitized_text: String,
    pub is_censored: bool,
    pub matches: Vec<CensorMatch>,
}

/// Screens a message, returning deliverable text plus an audit trail.
///
/// Redaction order is email -> phone -> bypass so a number inside an email
/// address is not double-redacted.
pub fn censor_message(raw: &str) -> CensorResponse {
    let mut text = raw.to_string();
    let mut matches: Vec<CensorMatch> = Vec::new();

    text = EMAIL_RE
        .replace_all(&text, |caps: &regex::Captures| {
            matches.push(CensorMatch {
                category: "email".into(),
                matched: caps[0].to_string(),
            });
            REDACTED_EMAIL
        })
        .into_owned();

    text = PHONE_RE
        .replace_all(&text, |caps: &regex::Captures| {
            matches.push(CensorMatch {
                category: "phone".into(),
                matched: caps[0].to_string(),
            });
            REDACTED_PHONE
        })
        .into_owned();

    text = BARE_PHONE_RE
        .replace_all(&text, |caps: &regex::Captures| {
            matches.push(CensorMatch {
                category: "phone".into(),
                matched: caps[0].to_string(),
            });
            REDACTED_PHONE
        })
        .into_owned();

    text = BYPASS_RE
        .replace_all(&text, |caps: &regex::Captures| {
            matches.push(CensorMatch {
                category: "bypass".into(),
                matched: caps[0].to_string(),
            });
            REDACTED_INFO
        })
        .into_owned();

    text = collapse_duplicate_placeholders(&text);

    CensorResponse {
        sanitized_text: text,
        is_censored: !matches.is_empty(),
        matches,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Acceptance criteria for Issue #9.
    #[test]
    fn acceptance_criteria() {
        let result = censor_message("llama a mi celular 664-123-4567 o paga por Zelle");
        assert_eq!(
            result.sanitized_text,
            "llama a mi celular [PHONE REDACTED] o paga por [LINK/INFO REDACTED]"
        );
        assert!(result.is_censored);
        let categories: Vec<&str> = result.matches.iter().map(|m| m.category.as_str()).collect();
        assert!(categories.contains(&"phone"));
        assert!(categories.contains(&"bypass"));
    }

    #[test]
    fn keeps_celular_intact() {
        let result = censor_message("llama a mi celular 664-123-4567");
        assert!(result.sanitized_text.contains("celular"));
        assert!(!result.sanitized_text.contains("664"));
    }

    #[test]
    fn redacts_emails() {
        let result = censor_message("escribeme a juan.perez@gmail.com");
        assert_eq!(result.sanitized_text, "escribeme a [EMAIL REDACTED]");
        assert!(result.is_censored);
    }

    #[test]
    fn redacts_phone_formats() {
        for phone in [
            "664-123-4567",
            "664.123.4567",
            "(664) 123-4567",
            "+52 664 123 4567",
            "6641234567",
        ] {
            let result = censor_message(&format!("mi numero es {} gracias", phone));
            assert!(
                result.sanitized_text.contains("[PHONE REDACTED]"),
                "failed for {phone}: {}",
                result.sanitized_text
            );
        }
    }

    #[test]
    fn does_not_flag_clean_messages() {
        for message in [
            "¿Tienes el bumper delantero para RAV4 2017?",
            "The price is 250 dollars",
            "part number 52119-0R050",
            "son 250",
        ] {
            let result = censor_message(message);
            assert_eq!(result.sanitized_text, message, "false positive on {message}");
            assert!(!result.is_censored);
        }
    }

    #[test]
    fn is_idempotent() {
        let once = censor_message("llama al 664-123-4567");
        let twice = censor_message(&once.sanitized_text);
        assert_eq!(once.sanitized_text, twice.sanitized_text);
        assert!(!twice.sanitized_text.contains("REDACTED] REDACTED]"));
    }

    #[test]
    fn records_matches_for_audit() {
        let result = censor_message("llama al 664-123-4567 y paga por Zelle");
        assert_eq!(result.matches.len(), 2);
        assert!(result.matches.iter().any(|m| m.matched == "664-123-4567"));
        assert!(result.matches.iter().any(|m| m.matched == "Zelle"));
    }
}
