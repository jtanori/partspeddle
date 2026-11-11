use axum::{Json, routing::post, Router};
use serde::{Deserialize, Serialize};
use regex::Regex;
use lazy_static::lazy_static;

lazy_static! {
    // Patterns for Emails, Phone Numbers (US/MX), and Obfuscation
    static ref EMAIL_RE: Regex = Regex::new(r"(?i)[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}").unwrap();
    static ref PHONE_RE: Regex = Regex::new(r"(?x)
        (\+?\d{1,3}[-.\s]?)? # Country code
        \(?\d{3}\)?          # Area code
        [-.\s]?\d{3}         # Exchange
        [-.\s]?\d{4}         # Number
    ").unwrap();
    static ref KEYWORD_RE: Regex = Regex::new(r"(?i)(whatsapp|pay\s?pal|zelle|venmo|efectivo|pago\s?por\s?fuera|celular|teléfono)").unwrap();
}

#[derive(Deserialize)]
struct CensorRequest {
    text: String,
}

#[derive(Serialize)]
struct CensorResponse {
    sanitized_text: String,
    is_censored: bool,
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/check", post(check_message));

    let listener = tokio::net::TcpListener::bind("0.0.0.0:5003").await.unwrap();
    println!("🛡️ Censor Engine (Rust) running on port 5003");
    axum::serve(listener, app).await.unwrap();
}

async fn check_message(Json(payload): Json<CensorRequest>) -> Json<CensorResponse> {
    let mut text = payload.text;
    let mut censored = false;

    if EMAIL_RE.is_match(&text) {
        text = EMAIL_RE.replace_all(&text, "[EMAIL REDACTED]").to_string();
        censored = true;
    }

    if PHONE_RE.is_match(&text) {
        text = PHONE_RE.replace_all(&text, "[PHONE REDACTED]").to_string();
        censored = true;
    }

    if KEYWORD_RE.is_match(&text) {
        text = KEYWORD_RE.replace_all(&text, "[LINK/INFO REDACTED]").to_string();
        censored = true;
    }

    Json(CensorResponse {
        sanitized_text: text,
        is_censored: censored,
    })
}
